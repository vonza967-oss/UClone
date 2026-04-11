import { createHash } from "node:crypto";

import { createClient } from "@supabase/supabase-js";
import { Pool } from "pg";

import { OPENAI_DEFAULT_MODEL } from "../src/lib/constants";
import { DEMO_REVIEW_LABELS, DEMO_USER } from "../src/lib/demo";

process.loadEnvFile(".env.local");
process.env.EXTRACTION_PROVIDER = "mock";
process.env.OPENAI_MODEL ??= OPENAI_DEFAULT_MODEL;
delete process.env.OPENAI_API_KEY;

const DEMO_SEED_KEY = "local-supabase-demo-v2";

const DEMO_ROW_IDS = {
  uploadedFiles: {
    workStudy: "6e2f66b0-8eb3-4d2c-8f4f-4d2f1d1aa001",
  },
  rawEntries: {
    identity: "7a8d58a6-f9d7-4732-95a5-a720c5f4c001",
    values: "7a8d58a6-f9d7-4732-95a5-a720c5f4c002",
    communication: "7a8d58a6-f9d7-4732-95a5-a720c5f4c003",
    workStudyNote: "7a8d58a6-f9d7-4732-95a5-a720c5f4c004",
    workStudyUpload: "7a8d58a6-f9d7-4732-95a5-a720c5f4c005",
    goals: "7a8d58a6-f9d7-4732-95a5-a720c5f4c006",
    timeline: "7a8d58a6-f9d7-4732-95a5-a720c5f4c007",
  },
  extractionJobs: {
    identity: "8be1e683-388f-45fb-bcd1-3cff4d1dd101",
    values: "8be1e683-388f-45fb-bcd1-3cff4d1dd102",
    communication: "8be1e683-388f-45fb-bcd1-3cff4d1dd103",
    workStudy: "8be1e683-388f-45fb-bcd1-3cff4d1dd104",
    goals: "8be1e683-388f-45fb-bcd1-3cff4d1dd105",
    timeline: "8be1e683-388f-45fb-bcd1-3cff4d1dd106",
  },
  memoryCandidates: {
    identity: "f2a20d7e-3746-4ce3-9230-b3544d1aa201",
    values: "f2a20d7e-3746-4ce3-9230-b3544d1aa202",
    communication: "f2a20d7e-3746-4ce3-9230-b3544d1aa203",
    workStudyApproved: "f2a20d7e-3746-4ce3-9230-b3544d1aa204",
    workStudyMerge: "f2a20d7e-3746-4ce3-9230-b3544d1aa205",
    goalsPending: "f2a20d7e-3746-4ce3-9230-b3544d1aa206",
    timeline: "f2a20d7e-3746-4ce3-9230-b3544d1aa207",
  },
  approvedMemories: {
    identity: "3f2b6217-46e3-43d8-8b7b-17ee18fea301",
    values: "3f2b6217-46e3-43d8-8b7b-17ee18fea302",
    communication: "3f2b6217-46e3-43d8-8b7b-17ee18fea303",
    workStudy: "3f2b6217-46e3-43d8-8b7b-17ee18fea304",
    timeline: "3f2b6217-46e3-43d8-8b7b-17ee18fea305",
  },
  profileSnapshot: "af6c5f62-a3dd-4ae5-b58b-63b8879f9401",
} as const;

const DEMO_TIMESTAMPS = {
  created: new Date("2026-04-10T09:00:00.000Z"),
  reviewed: new Date("2026-04-10T09:20:00.000Z"),
  snapshot: new Date("2026-04-10T09:30:00.000Z"),
} as const;

function buildContentHash(input: {
  section: string;
  inputMethod: string;
  title: string;
  contentText: string;
}) {
  return createHash("sha1")
    .update(
      JSON.stringify({
        section: input.section,
        inputMethod: input.inputMethod,
        title: input.title.trim(),
        contentText: input.contentText.trim(),
      }),
    )
    .digest("hex");
}

function buildProfileSourceSignature(
  memories: Array<{ id: string; updatedAt: Date }>,
) {
  return createHash("sha1")
    .update(
      memories
        .map((memory) => `${memory.id}:${memory.updatedAt.toISOString()}`)
        .join("|"),
    )
    .digest("hex");
}

function buildSeededProfileSnapshot(
  memories: Array<{
    id: string;
    section: string;
    kind: string;
    label: string;
    value: string;
    confidence: number;
    updatedAt: Date;
  }>,
) {
  const sourceSignature = buildProfileSourceSignature(memories);
  const sectionOrder = [
    "identity",
    "values",
    "communication",
    "preferences",
    "goals",
    "people",
    "work-study",
    "timeline",
    "vault",
  ] as const;
  const groupedSections = sectionOrder.flatMap((section) => {
    const sectionMemories = memories.filter((memory) => memory.section === section);

    if (sectionMemories.length === 0) {
      return [];
    }

    return [
      {
        section,
        narrative: sectionMemories
          .slice(0, 3)
          .map((memory) => `${memory.label}: ${memory.value}`)
          .join(" "),
        highlights: sectionMemories
          .slice(0, 5)
          .map((memory) => `${memory.label}: ${memory.value}`),
      },
    ];
  });

  const confirmedKnowledge = memories
    .filter((memory) => memory.confidence >= 0.65)
    .map((memory) => `${memory.label}: ${memory.value}`)
    .slice(0, 8);

  const unresolvedGaps = memories
    .filter((memory) => memory.confidence < 0.65 || memory.kind === "uncertainty")
    .map((memory) => `${memory.label}: ${memory.value}`)
    .slice(0, 8);

  return {
    headline: `Profile built from ${memories.length} approved memories across ${groupedSections.length} sections.`,
    totalApprovedMemories: memories.length,
    confirmedCount: confirmedKnowledge.length,
    unresolvedCount: unresolvedGaps.length,
    sectionSummaries: groupedSections,
    spotlight: memories
      .map((memory) => `${memory.label}: ${memory.value}`)
      .slice(0, 6),
    confirmedKnowledge,
    unresolvedGaps,
    sourceSignature,
  };
}

async function ensureDemoAuthUser() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !serviceRoleKey) {
    throw new Error(
      "Missing Supabase connection values. Run npm run supabase:env before npm run db:seed.",
    );
  }

  const admin = createClient(url, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });

  const { data: listData, error: listError } = await admin.auth.admin.listUsers({
    page: 1,
    perPage: 200,
  });

  if (listError) {
    throw new Error(`Could not list local Supabase users. ${listError.message}`);
  }

  const existing = listData.users.find((user) => user.email === DEMO_USER.email);

  if (existing) {
    const { data, error } = await admin.auth.admin.updateUserById(existing.id, {
      password: DEMO_USER.password,
      email_confirm: true,
      user_metadata: {
        name: DEMO_USER.name,
        demo_seed: DEMO_SEED_KEY,
      },
    });

    if (error || !data.user) {
      throw new Error(
        `Could not update the local demo auth user. ${error?.message ?? "Unknown error."}`,
      );
    }

    return data.user.id;
  }

  const { data, error } = await admin.auth.admin.createUser({
    email: DEMO_USER.email,
    password: DEMO_USER.password,
    email_confirm: true,
    user_metadata: {
      name: DEMO_USER.name,
      demo_seed: DEMO_SEED_KEY,
    },
  });

  if (error || !data.user) {
    throw new Error(
      `Could not create the local demo auth user. ${error?.message ?? "Unknown error."}`,
    );
  }

  return data.user.id;
}

async function main() {
  const databaseUrl = process.env.DATABASE_URL;

  if (!databaseUrl) {
    throw new Error(
      "DATABASE_URL is required in .env.local before running npm run db:seed.",
    );
  }

  const demoUserId = await ensureDemoAuthUser();

  const uploadedFiles = [
    {
      id: DEMO_ROW_IDS.uploadedFiles.workStudy,
      section: "work-study",
      originalName: "founder-brief.md",
      storedName: "founder-brief.md",
      mimeType: "text/markdown",
      byteSize: 428,
      storagePath: `${demoUserId}/work-study/founder-brief.md`,
      extractedText:
        "# Founder brief\n\nI lead product direction, technical architecture, and demo preparation for UClone Core. I keep the review flow simple so a first-time tester can understand it quickly.",
    },
  ] as const;

  const rawEntries = [
    {
      id: DEMO_ROW_IDS.rawEntries.identity,
      section: "identity",
      inputMethod: "write",
      title: "Personal basics",
      contentText:
        "I live in Budapest and I am building UClone Core. I want the product to feel careful and trustworthy.",
    },
    {
      id: DEMO_ROW_IDS.rawEntries.values,
      section: "values",
      inputMethod: "write",
      title: "Working principles",
      contentText:
        "I value privacy, transparent evidence, and explicit user control over what becomes durable memory.",
    },
    {
      id: DEMO_ROW_IDS.rawEntries.communication,
      section: "communication",
      inputMethod: "paste",
      title: "Communication preferences",
      contentText:
        "I prefer direct, respectful feedback and calm, structured writing over vague discussion.",
    },
    {
      id: DEMO_ROW_IDS.rawEntries.workStudyNote,
      section: "work-study",
      inputMethod: "write",
      title: "Current role note",
      contentText:
        "I lead product and engineering work on UClone Core, and I care a lot about making the review flow inspectable.",
    },
    {
      id: DEMO_ROW_IDS.rawEntries.workStudyUpload,
      section: "work-study",
      inputMethod: "upload",
      title: "Founder brief upload",
      contentText: uploadedFiles[0].extractedText,
    },
    {
      id: DEMO_ROW_IDS.rawEntries.goals,
      section: "goals",
      inputMethod: "write",
      title: "Current launch plan",
      contentText:
        "I might launch a private demo soon, but I still want one more pass on provenance and review UX before I commit.",
    },
    {
      id: DEMO_ROW_IDS.rawEntries.timeline,
      section: "timeline",
      inputMethod: "write",
      title: "Recent milestone",
      contentText:
        "In April 2026 I started preparing UClone Core for a private walkthrough focused on evidence-backed memory.",
    },
  ] as const;

  const candidateEvidence = {
    identity: [
      {
        rawEntryId: DEMO_ROW_IDS.rawEntries.identity,
        snippet: "I live in Budapest and I am building UClone Core.",
        rationale: "Explicit identity and project context from the source entry.",
      },
    ],
    values: [
      {
        rawEntryId: DEMO_ROW_IDS.rawEntries.values,
        snippet:
          "I value privacy, transparent evidence, and explicit user control over what becomes durable memory.",
        rationale: "Directly stated product and personal values.",
      },
    ],
    communication: [
      {
        rawEntryId: DEMO_ROW_IDS.rawEntries.communication,
        snippet:
          "I prefer direct, respectful feedback and calm, structured writing over vague discussion.",
        rationale: "Direct communication preference from the source entry.",
      },
    ],
    workStudyNote: [
      {
        rawEntryId: DEMO_ROW_IDS.rawEntries.workStudyNote,
        snippet:
          "I lead product and engineering work on UClone Core, and I care a lot about making the review flow inspectable.",
        rationale: "Direct statement of the current role and working scope.",
      },
    ],
    workStudyUpload: [
      {
        rawEntryId: DEMO_ROW_IDS.rawEntries.workStudyUpload,
        snippet:
          "I lead product direction, technical architecture, and demo preparation for UClone Core.",
        rationale: "Uploaded brief expands the existing work-study memory with concrete responsibilities.",
      },
    ],
    goals: [
      {
        rawEntryId: DEMO_ROW_IDS.rawEntries.goals,
        snippet:
          "I might launch a private demo soon, but I still want one more pass on provenance and review UX before I commit.",
        rationale: "Tentative goal with explicit uncertainty.",
      },
    ],
    timeline: [
      {
        rawEntryId: DEMO_ROW_IDS.rawEntries.timeline,
        snippet:
          "In April 2026 I started preparing UClone Core for a private walkthrough focused on evidence-backed memory.",
        rationale: "Explicit dated milestone from the source entry.",
      },
    ],
  } as const;

  const memoryCandidates = [
    {
      id: DEMO_ROW_IDS.memoryCandidates.identity,
      extractionJobId: DEMO_ROW_IDS.extractionJobs.identity,
      section: "identity",
      status: "approved",
      kind: "fact",
      label: "Home base",
      value: "Lives in Budapest while building UClone Core.",
      confidence: 0.91,
      sourceEntryId: DEMO_ROW_IDS.rawEntries.identity,
      sourceExcerpt: candidateEvidence.identity[0].snippet,
      signal: "confirmed",
      reviewFlag: "standard",
      mergeTargetMemoryId: null,
      needsUserConfirmation: false,
      reviewedAt: DEMO_TIMESTAMPS.reviewed,
      evidence: candidateEvidence.identity,
    },
    {
      id: DEMO_ROW_IDS.memoryCandidates.values,
      extractionJobId: DEMO_ROW_IDS.extractionJobs.values,
      section: "values",
      status: "approved",
      kind: "value",
      label: "Memory principles",
      value: "Values privacy, transparent evidence, and explicit user control over durable memory.",
      confidence: 0.96,
      sourceEntryId: DEMO_ROW_IDS.rawEntries.values,
      sourceExcerpt: candidateEvidence.values[0].snippet,
      signal: "confirmed",
      reviewFlag: "standard",
      mergeTargetMemoryId: null,
      needsUserConfirmation: false,
      reviewedAt: DEMO_TIMESTAMPS.reviewed,
      evidence: candidateEvidence.values,
    },
    {
      id: DEMO_ROW_IDS.memoryCandidates.communication,
      extractionJobId: DEMO_ROW_IDS.extractionJobs.communication,
      section: "communication",
      status: "approved",
      kind: "tone_pattern",
      label: "Feedback style",
      value: "Prefers direct, respectful feedback and calm, structured writing.",
      confidence: 0.88,
      sourceEntryId: DEMO_ROW_IDS.rawEntries.communication,
      sourceExcerpt: candidateEvidence.communication[0].snippet,
      signal: "confirmed",
      reviewFlag: "standard",
      mergeTargetMemoryId: null,
      needsUserConfirmation: false,
      reviewedAt: DEMO_TIMESTAMPS.reviewed,
      evidence: candidateEvidence.communication,
    },
    {
      id: DEMO_ROW_IDS.memoryCandidates.workStudyApproved,
      extractionJobId: DEMO_ROW_IDS.extractionJobs.workStudy,
      section: "work-study",
      status: "approved",
      kind: "project",
      label: "Current role",
      value: "Leads product and engineering work on UClone Core.",
      confidence: 0.9,
      sourceEntryId: DEMO_ROW_IDS.rawEntries.workStudyNote,
      sourceExcerpt: candidateEvidence.workStudyNote[0].snippet,
      signal: "confirmed",
      reviewFlag: "standard",
      mergeTargetMemoryId: null,
      needsUserConfirmation: false,
      reviewedAt: DEMO_TIMESTAMPS.reviewed,
      evidence: candidateEvidence.workStudyNote,
    },
    {
      id: DEMO_ROW_IDS.memoryCandidates.workStudyMerge,
      extractionJobId: DEMO_ROW_IDS.extractionJobs.workStudy,
      section: "work-study",
      status: "pending",
      kind: "project",
      label: DEMO_REVIEW_LABELS.mergeCandidate,
      value: "Owns product direction, technical architecture, and demo preparation for UClone Core.",
      confidence: 0.82,
      sourceEntryId: DEMO_ROW_IDS.rawEntries.workStudyUpload,
      sourceExcerpt: candidateEvidence.workStudyUpload[0].snippet,
      signal: "confirmed",
      reviewFlag: "duplicate",
      mergeTargetMemoryId: DEMO_ROW_IDS.approvedMemories.workStudy,
      needsUserConfirmation: false,
      reviewedAt: null,
      evidence: candidateEvidence.workStudyUpload,
    },
    {
      id: DEMO_ROW_IDS.memoryCandidates.goalsPending,
      extractionJobId: DEMO_ROW_IDS.extractionJobs.goals,
      section: "goals",
      status: "pending",
      kind: "goal",
      label: DEMO_REVIEW_LABELS.openQuestionCandidate,
      value: "May launch a private demo soon after one more provenance and review UX pass.",
      confidence: 0.54,
      sourceEntryId: DEMO_ROW_IDS.rawEntries.goals,
      sourceExcerpt: candidateEvidence.goals[0].snippet,
      signal: "tentative",
      reviewFlag: "uncertain",
      mergeTargetMemoryId: null,
      needsUserConfirmation: true,
      reviewedAt: null,
      evidence: candidateEvidence.goals,
    },
    {
      id: DEMO_ROW_IDS.memoryCandidates.timeline,
      extractionJobId: DEMO_ROW_IDS.extractionJobs.timeline,
      section: "timeline",
      status: "approved",
      kind: "event",
      label: "April 2026 milestone",
      value: "Started preparing UClone Core for a private walkthrough in April 2026.",
      confidence: 0.86,
      sourceEntryId: DEMO_ROW_IDS.rawEntries.timeline,
      sourceExcerpt: candidateEvidence.timeline[0].snippet,
      signal: "confirmed",
      reviewFlag: "standard",
      mergeTargetMemoryId: null,
      needsUserConfirmation: false,
      reviewedAt: DEMO_TIMESTAMPS.reviewed,
      evidence: candidateEvidence.timeline,
    },
  ] as const;

  const approvedMemories = [
    {
      id: DEMO_ROW_IDS.approvedMemories.identity,
      memoryCandidateId: DEMO_ROW_IDS.memoryCandidates.identity,
      section: "identity",
      kind: "fact",
      label: "Home base",
      value: "Lives in Budapest while building UClone Core.",
      confidence: 0.91,
      sourceEntryId: DEMO_ROW_IDS.rawEntries.identity,
      sourceExcerpt: candidateEvidence.identity[0].snippet,
      evidence: candidateEvidence.identity,
    },
    {
      id: DEMO_ROW_IDS.approvedMemories.values,
      memoryCandidateId: DEMO_ROW_IDS.memoryCandidates.values,
      section: "values",
      kind: "value",
      label: "Memory principles",
      value: "Values privacy, transparent evidence, and explicit user control over durable memory.",
      confidence: 0.96,
      sourceEntryId: DEMO_ROW_IDS.rawEntries.values,
      sourceExcerpt: candidateEvidence.values[0].snippet,
      evidence: candidateEvidence.values,
    },
    {
      id: DEMO_ROW_IDS.approvedMemories.communication,
      memoryCandidateId: DEMO_ROW_IDS.memoryCandidates.communication,
      section: "communication",
      kind: "tone_pattern",
      label: "Feedback style",
      value: "Prefers direct, respectful feedback and calm, structured writing.",
      confidence: 0.88,
      sourceEntryId: DEMO_ROW_IDS.rawEntries.communication,
      sourceExcerpt: candidateEvidence.communication[0].snippet,
      evidence: candidateEvidence.communication,
    },
    {
      id: DEMO_ROW_IDS.approvedMemories.workStudy,
      memoryCandidateId: DEMO_ROW_IDS.memoryCandidates.workStudyApproved,
      section: "work-study",
      kind: "project",
      label: "Current role",
      value: "Leads product and engineering work on UClone Core.",
      confidence: 0.9,
      sourceEntryId: DEMO_ROW_IDS.rawEntries.workStudyNote,
      sourceExcerpt: candidateEvidence.workStudyNote[0].snippet,
      evidence: candidateEvidence.workStudyNote,
    },
    {
      id: DEMO_ROW_IDS.approvedMemories.timeline,
      memoryCandidateId: DEMO_ROW_IDS.memoryCandidates.timeline,
      section: "timeline",
      kind: "event",
      label: "April 2026 milestone",
      value: "Started preparing UClone Core for a private walkthrough in April 2026.",
      confidence: 0.86,
      sourceEntryId: DEMO_ROW_IDS.rawEntries.timeline,
      sourceExcerpt: candidateEvidence.timeline[0].snippet,
      evidence: candidateEvidence.timeline,
    },
  ] as const;

  const extractionJobs = [
    {
      id: DEMO_ROW_IDS.extractionJobs.identity,
      section: "identity",
      rawEntryIds: [DEMO_ROW_IDS.rawEntries.identity],
      candidateCount: 1,
      resultSummary: { candidatesCreated: 1, uncertainCandidates: 0 },
    },
    {
      id: DEMO_ROW_IDS.extractionJobs.values,
      section: "values",
      rawEntryIds: [DEMO_ROW_IDS.rawEntries.values],
      candidateCount: 1,
      resultSummary: { candidatesCreated: 1, uncertainCandidates: 0 },
    },
    {
      id: DEMO_ROW_IDS.extractionJobs.communication,
      section: "communication",
      rawEntryIds: [DEMO_ROW_IDS.rawEntries.communication],
      candidateCount: 1,
      resultSummary: { candidatesCreated: 1, uncertainCandidates: 0 },
    },
    {
      id: DEMO_ROW_IDS.extractionJobs.workStudy,
      section: "work-study",
      rawEntryIds: [
        DEMO_ROW_IDS.rawEntries.workStudyNote,
        DEMO_ROW_IDS.rawEntries.workStudyUpload,
      ],
      candidateCount: 2,
      resultSummary: {
        candidatesCreated: 2,
        duplicateSuggestions: 1,
        uncertainCandidates: 0,
      },
    },
    {
      id: DEMO_ROW_IDS.extractionJobs.goals,
      section: "goals",
      rawEntryIds: [DEMO_ROW_IDS.rawEntries.goals],
      candidateCount: 1,
      resultSummary: { candidatesCreated: 1, uncertainCandidates: 1 },
    },
    {
      id: DEMO_ROW_IDS.extractionJobs.timeline,
      section: "timeline",
      rawEntryIds: [DEMO_ROW_IDS.rawEntries.timeline],
      candidateCount: 1,
      resultSummary: { candidatesCreated: 1, uncertainCandidates: 0 },
    },
  ] as const;

  const profileSnapshot = buildSeededProfileSnapshot(
    approvedMemories.map((memory) => ({
      id: memory.id,
      section: memory.section,
      kind: memory.kind,
      label: memory.label,
      value: memory.value,
      confidence: memory.confidence,
      updatedAt: DEMO_TIMESTAMPS.reviewed,
    })),
  );

  const pool = new Pool({
    connectionString: databaseUrl,
  });

  const client = await pool.connect();

  try {
    await client.query("begin");

    await client.query(
      `
        insert into public.users (id, name, email, created_at, updated_at)
        values ($1, $2, $3, $4, $5)
        on conflict (id) do update
          set name = excluded.name,
              email = excluded.email,
              updated_at = excluded.updated_at
      `,
      [
        demoUserId,
        DEMO_USER.name,
        DEMO_USER.email,
        DEMO_TIMESTAMPS.created,
        DEMO_TIMESTAMPS.reviewed,
      ],
    );

    await client.query(
      `
        delete from public.profile_snapshots
        where id = $1
      `,
      [DEMO_ROW_IDS.profileSnapshot],
    );

    await client.query(
      `
        delete from public.approved_memories
        where id = any($1::uuid[])
      `,
      [Object.values(DEMO_ROW_IDS.approvedMemories)],
    );

    await client.query(
      `
        delete from public.memory_candidates
        where id = any($1::uuid[])
      `,
      [Object.values(DEMO_ROW_IDS.memoryCandidates)],
    );

    await client.query(
      `
        delete from public.extraction_jobs
        where id = any($1::uuid[])
      `,
      [Object.values(DEMO_ROW_IDS.extractionJobs)],
    );

    await client.query(
      `
        delete from public.raw_entries
        where id = any($1::uuid[])
      `,
      [Object.values(DEMO_ROW_IDS.rawEntries)],
    );

    await client.query(
      `
        delete from public.uploaded_files
        where id = any($1::uuid[])
      `,
      [Object.values(DEMO_ROW_IDS.uploadedFiles)],
    );

    for (const file of uploadedFiles) {
      await client.query(
        `
          insert into public.uploaded_files (
            id,
            user_id,
            section,
            bucket_name,
            original_name,
            stored_name,
            mime_type,
            byte_size,
            storage_path,
            extracted_text,
            created_at
          )
          values ($1, $2, $3, 'uclone-raw-uploads', $4, $5, $6, $7, $8, $9, $10)
        `,
        [
          file.id,
          demoUserId,
          file.section,
          file.originalName,
          file.storedName,
          file.mimeType,
          file.byteSize,
          file.storagePath,
          file.extractedText,
          DEMO_TIMESTAMPS.created,
        ],
      );
    }

    for (const entry of rawEntries) {
      await client.query(
        `
          insert into public.raw_entries (
            id,
            user_id,
            section,
            input_method,
            title,
            content_text,
            content_hash,
            uploaded_file_id,
            metadata,
            last_extracted_at,
            created_at,
            updated_at
          )
          values ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $11, $12)
        `,
        [
          entry.id,
          demoUserId,
          entry.section,
          entry.inputMethod,
          entry.title,
          entry.contentText,
          buildContentHash(entry),
          entry.id === DEMO_ROW_IDS.rawEntries.workStudyUpload
            ? DEMO_ROW_IDS.uploadedFiles.workStudy
            : null,
          JSON.stringify({
            demoSeed: true,
            seedKey: DEMO_SEED_KEY,
            ...(entry.id === DEMO_ROW_IDS.rawEntries.workStudyUpload
              ? {
                  originalName: uploadedFiles[0].originalName,
                  mimeType: uploadedFiles[0].mimeType,
                  storagePath: uploadedFiles[0].storagePath,
                }
              : {}),
          }),
          DEMO_TIMESTAMPS.reviewed,
          DEMO_TIMESTAMPS.created,
          DEMO_TIMESTAMPS.reviewed,
        ],
      );
    }

    for (const job of extractionJobs) {
      await client.query(
        `
          insert into public.extraction_jobs (
            id,
            user_id,
            section,
            status,
            model,
            source_signature,
            raw_entry_ids,
            candidate_count,
            retry_count,
            failure_details,
            result_summary,
            started_at,
            completed_at,
            created_at,
            updated_at
          )
          values ($1, $2, $3, 'completed', $4, $5, $6::jsonb, $7, 0, '{}'::jsonb, $8::jsonb, $9, $10, $11, $12)
        `,
        [
          job.id,
          demoUserId,
          job.section,
          "mock-extractor",
          `${DEMO_SEED_KEY}:${job.section}`,
          JSON.stringify(job.rawEntryIds),
          job.candidateCount,
          JSON.stringify(job.resultSummary),
          DEMO_TIMESTAMPS.created,
          DEMO_TIMESTAMPS.reviewed,
          DEMO_TIMESTAMPS.created,
          DEMO_TIMESTAMPS.reviewed,
        ],
      );
    }

    for (const candidate of memoryCandidates) {
      await client.query(
        `
          insert into public.memory_candidates (
            id,
            user_id,
            extraction_job_id,
            section,
            status,
            kind,
            label,
            value,
            summary,
            facts,
            evidence,
            confidence,
            source_entry_id,
            source_excerpt,
            signal,
            review_flag,
            deduplication_key,
            idempotency_key,
            merge_target_memory_id,
            contradiction_memory_ids,
            needs_user_confirmation,
            source_record_ids,
            reviewed_at,
            created_at,
            updated_at
          )
          values (
            $1,
            $2,
            $3,
            $4,
            $5,
            $6,
            $7,
            $8,
            $8,
            $9::jsonb,
            $10::jsonb,
            $11,
            $12,
            $13,
            $14,
            $15,
            $16,
            $17,
            $18,
            '[]'::jsonb,
            $19,
            $20::jsonb,
            $21,
            $22,
            $23
          )
        `,
        [
          candidate.id,
          demoUserId,
          candidate.extractionJobId,
          candidate.section,
          candidate.status,
          candidate.kind,
          candidate.label,
          candidate.value,
          JSON.stringify([candidate.value]),
          JSON.stringify(candidate.evidence),
          candidate.confidence,
          candidate.sourceEntryId,
          candidate.sourceExcerpt,
          candidate.signal,
          candidate.reviewFlag,
          createHash("sha1")
            .update(`${candidate.section}|${candidate.kind}|${candidate.label}|${candidate.value}`)
            .digest("hex"),
          createHash("sha1")
            .update(`${DEMO_SEED_KEY}|${candidate.section}|${candidate.label}|${candidate.value}`)
            .digest("hex"),
          candidate.mergeTargetMemoryId,
          candidate.needsUserConfirmation,
          JSON.stringify([candidate.sourceEntryId]),
          candidate.reviewedAt,
          DEMO_TIMESTAMPS.created,
          DEMO_TIMESTAMPS.reviewed,
        ],
      );
    }

    for (const memory of approvedMemories) {
      await client.query(
        `
          insert into public.approved_memories (
            id,
            user_id,
            memory_candidate_id,
            section,
            kind,
            label,
            value,
            summary,
            facts,
            evidence,
            confidence,
            source_entry_id,
            source_excerpt,
            needs_user_confirmation,
            source_record_ids,
            deleted_at,
            created_at,
            updated_at
          )
          values (
            $1,
            $2,
            $3,
            $4,
            $5,
            $6,
            $7,
            $7,
            $8::jsonb,
            $9::jsonb,
            $10,
            $11,
            $12,
            false,
            $13::jsonb,
            null,
            $14,
            $15
          )
        `,
        [
          memory.id,
          demoUserId,
          memory.memoryCandidateId,
          memory.section,
          memory.kind,
          memory.label,
          memory.value,
          JSON.stringify([memory.value]),
          JSON.stringify(memory.evidence),
          memory.confidence,
          memory.sourceEntryId,
          memory.sourceExcerpt,
          JSON.stringify([memory.sourceEntryId]),
          DEMO_TIMESTAMPS.reviewed,
          DEMO_TIMESTAMPS.reviewed,
        ],
      );
    }

    await client.query(
      `
        update public.profile_snapshots
        set is_latest = false
        where user_id = $1
      `,
      [demoUserId],
    );

    await client.query(
      `
        insert into public.profile_snapshots (
          id,
          user_id,
          version,
          source_signature,
          snapshot,
          generated_from_memory_ids,
          is_latest,
          created_at
        )
        values ($1, $2, 1, $3, $4::jsonb, $5::jsonb, true, $6)
      `,
      [
        DEMO_ROW_IDS.profileSnapshot,
        demoUserId,
        profileSnapshot.sourceSignature,
        JSON.stringify(profileSnapshot),
        JSON.stringify(approvedMemories.map((memory) => memory.id)),
        DEMO_TIMESTAMPS.snapshot,
      ],
    );

    await client.query("commit");
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
    await pool.end();
  }

  console.log("Seeded local Supabase demo data.");
  console.log(`Demo email: ${DEMO_USER.email}`);
  console.log(`Demo password: ${DEMO_USER.password}`);
  console.log(`Raw entries: ${rawEntries.length}`);
  console.log(`Memory candidates: ${memoryCandidates.length}`);
  console.log(`Approved memories: ${approvedMemories.length}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
