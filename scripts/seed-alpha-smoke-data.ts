import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";

import {
  createClient,
  type SupabaseClient as SupabaseClientType,
} from "@supabase/supabase-js";

const LOCAL_ENV = path.join(process.cwd(), ".env.local");
const REQUIRED_BUCKET = "uclone-raw-uploads";

type LooseTable = {
  Row: Record<string, unknown>;
  Insert: Record<string, unknown>;
  Update: Record<string, unknown>;
  Relationships: [];
};

type LooseDatabase = {
  public: {
    Tables: Record<string, LooseTable>;
    Views: Record<string, never>;
    Functions: Record<
      string,
      {
        Args: Record<string, unknown>;
        Returns: unknown;
      }
    >;
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};

type SupabaseClient = SupabaseClientType<LooseDatabase, "public", "public">;

function loadDotEnv(source: string) {
  const env: Record<string, string> = {};

  for (const line of source.split(/\r?\n/)) {
    if (!line || /^\s*#/.test(line) || !line.includes("=")) {
      continue;
    }

    const separatorIndex = line.indexOf("=");
    env[line.slice(0, separatorIndex).trim()] = line.slice(separatorIndex + 1).trim();
  }

  return env;
}

async function getEnvValue(name: string) {
  if (process.env[name]) {
    return process.env[name];
  }

  const envSource = await readFile(LOCAL_ENV, "utf8").catch(() => "");
  return loadDotEnv(envSource)[name];
}

async function getRequiredEnv(name: string) {
  const value = await getEnvValue(name);

  if (!value) {
    throw new Error(`${name} is required.`);
  }

  return value;
}

async function insertRawEntry(input: {
  admin: SupabaseClient;
  userId: string;
  section: string;
  title: string;
  content: string;
  now: string;
}) {
  const id = randomUUID();
  const { error } = await input.admin.from("raw_entries").insert({
    id,
    user_id: input.userId,
    section: input.section,
    input_method: "write",
    title: input.title,
    content_text: input.content,
    content_hash: `alpha-smoke-${randomUUID()}`,
    metadata: {},
    last_extracted_at: input.now,
    created_at: input.now,
    updated_at: input.now,
  });

  if (error) {
    throw new Error(`Could not seed raw entry ${input.title}. ${error.message}`);
  }

  return id;
}

async function main() {
  const email = process.env.SMOKE_EMAIL;
  const password = process.env.SMOKE_PASSWORD;
  const runId = process.env.SMOKE_RUN_ID ?? String(Date.now());

  if (!email) {
    throw new Error("SMOKE_EMAIL is required.");
  }

  if (!password) {
    throw new Error("SMOKE_PASSWORD is required.");
  }

  const url = await getRequiredEnv("NEXT_PUBLIC_SUPABASE_URL");
  const anonKey = await getRequiredEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY");
  const serviceRoleKey = await getRequiredEnv("SUPABASE_SERVICE_ROLE_KEY");
  const admin: SupabaseClient = createClient<LooseDatabase>(url, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });

  if (process.env.SMOKE_PROVISION_USER === "1") {
    const { error: createUserError } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: {
        name: "Alpha Smoke Tester",
        alpha_smoke_user: true,
      },
    });

    if (
      createUserError &&
      !createUserError.message.toLowerCase().includes("already")
    ) {
      throw new Error(`Could not provision smoke user. ${createUserError.message}`);
    }
  }

  const anon = createClient(url, anonKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
  const { data: signInData, error: signInError } = await anon.auth.signInWithPassword({
    email,
    password,
  });

  if (signInError || !signInData.user) {
    throw new Error(signInError?.message ?? `Could not sign in smoke user ${email}.`);
  }

  if (process.env.SMOKE_PROVISION_ONLY === "1") {
    console.log(
      JSON.stringify({
        ok: true,
        userId: signInData.user.id,
        provisioned: process.env.SMOKE_PROVISION_USER === "1",
      }),
    );
    return;
  }

  const userId = signInData.user.id;
  const now = new Date().toISOString();
  const alphaPrefix = `Alpha smoke ${runId}`;

  const { error: userError } = await admin.from("users").upsert(
    {
      id: userId,
      email,
      name: "Alpha Smoke Tester",
      created_at: now,
      updated_at: now,
    },
    { onConflict: "id" },
  );

  if (userError) {
    throw new Error(`Could not upsert public user row. ${userError.message}`);
  }

  const approveEntryId = await insertRawEntry({
    admin,
    userId,
    section: "values",
    title: `${alphaPrefix} approve source`,
    content: "Alpha approved source says the tester values evidence-backed decisions.",
    now,
  });
  const editEntryId = await insertRawEntry({
    admin,
    userId,
    section: "values",
    title: `${alphaPrefix} edit source`,
    content: "Alpha edit source says the tester wants exact wording before approval.",
    now,
  });
  const rejectEntryId = await insertRawEntry({
    admin,
    userId,
    section: "values",
    title: `${alphaPrefix} reject source`,
    content: "Alpha reject source contains a candidate that should not become durable memory.",
    now,
  });
  const mergeEntryId = await insertRawEntry({
    admin,
    userId,
    section: "values",
    title: `${alphaPrefix} merge source`,
    content: "Alpha merge source adds provenance details to an existing values memory.",
    now,
  });
  const pendingEntryId = await insertRawEntry({
    admin,
    userId,
    section: "values",
    title: `${alphaPrefix} pending source`,
    content: "ALPHA_PENDING_SHOULD_NOT_APPEAR_IN_PROFILE",
    now,
  });

  const extractionJobId = randomUUID();
  const { error: jobError } = await admin.from("extraction_jobs").insert({
    id: extractionJobId,
    user_id: userId,
    section: "values",
    status: "completed",
    model: "alpha-smoke-fixture",
    source_signature: `alpha-smoke-${runId}-${randomUUID()}`,
    raw_entry_ids: [
      approveEntryId,
      editEntryId,
      rejectEntryId,
      mergeEntryId,
      pendingEntryId,
    ],
    candidate_count: 5,
    retry_count: 0,
    failure_details: {},
    result_summary: {},
    completed_at: now,
    created_at: now,
    updated_at: now,
  });

  if (jobError) {
    throw new Error(`Could not seed extraction job. ${jobError.message}`);
  }

  const mergeTargetMemoryId = randomUUID();
  const { error: memoryError } = await admin.from("approved_memories").insert({
    id: mergeTargetMemoryId,
    user_id: userId,
    memory_candidate_id: null,
    section: "values",
    kind: "value",
    label: `${alphaPrefix} merge target`,
    value: "Alpha merge target starts as an approved memory about evidence.",
    summary: "Alpha merge target starts as an approved memory about evidence.",
    facts: ["Alpha merge target starts as an approved memory about evidence."],
    evidence: [
      {
        rawEntryId: mergeEntryId,
        snippet: "Alpha merge source adds provenance details to an existing values memory.",
        rationale: "Seeded alpha smoke fixture.",
      },
    ],
    confidence: 0.9,
    confidence_rationale: "Seeded alpha smoke fixture.",
    source_entry_id: mergeEntryId,
    source_excerpt: "Alpha merge source adds provenance details to an existing values memory.",
    needs_user_confirmation: false,
    source_record_ids: [mergeEntryId],
    normalized_text: "Alpha merge target starts as an approved memory about evidence.",
    normalized_text_hash: `alpha-smoke-${mergeTargetMemoryId}`,
    embedding_status: "not_requested",
    deleted_at: null,
    created_at: now,
    updated_at: now,
  });

  if (memoryError) {
    throw new Error(`Could not seed approved memory. ${memoryError.message}`);
  }

  const candidateFixtures = [
    {
      id: randomUUID(),
      sourceEntryId: approveEntryId,
      label: `${alphaPrefix} approve candidate`,
      value: "Alpha approved marker should appear in profile after approval.",
      confidence: 0.91,
      reviewFlag: "standard",
      mergeTargetMemoryId: null,
    },
    {
      id: randomUUID(),
      sourceEntryId: editEntryId,
      label: `${alphaPrefix} edit candidate`,
      value: "Alpha edit candidate before browser changes.",
      confidence: 0.74,
      reviewFlag: "standard",
      mergeTargetMemoryId: null,
    },
    {
      id: randomUUID(),
      sourceEntryId: rejectEntryId,
      label: `${alphaPrefix} reject candidate`,
      value: "Alpha rejected marker should not appear in profile.",
      confidence: 0.8,
      reviewFlag: "standard",
      mergeTargetMemoryId: null,
    },
    {
      id: randomUUID(),
      sourceEntryId: mergeEntryId,
      label: `${alphaPrefix} merge candidate`,
      value: "Alpha merged marker should appear after merge.",
      confidence: 0.86,
      reviewFlag: "duplicate",
      mergeTargetMemoryId,
    },
    {
      id: randomUUID(),
      sourceEntryId: pendingEntryId,
      label: `${alphaPrefix} pending-only candidate`,
      value: "ALPHA_PENDING_SHOULD_NOT_APPEAR_IN_PROFILE",
      confidence: 0.89,
      reviewFlag: "standard",
      mergeTargetMemoryId: null,
    },
  ];

  const { error: candidateError } = await admin.from("memory_candidates").insert(
    candidateFixtures.map((candidate) => ({
      id: candidate.id,
      user_id: userId,
      extraction_job_id: extractionJobId,
      section: "values",
      status: "pending",
      kind: "value",
      label: candidate.label,
      value: candidate.value,
      summary: candidate.value,
      facts: [candidate.value],
      evidence: [
        {
          rawEntryId: candidate.sourceEntryId,
          snippet: candidate.value,
          rationale: "Seeded alpha smoke fixture.",
        },
      ],
      confidence: candidate.confidence,
      confidence_rationale: "Seeded alpha smoke fixture.",
      source_entry_id: candidate.sourceEntryId,
      source_excerpt: candidate.value,
      signal: "confirmed",
      review_flag: candidate.reviewFlag,
      deduplication_key: `alpha-smoke-${candidate.id}`,
      idempotency_key: `alpha-smoke-${candidate.id}`,
      merge_target_memory_id: candidate.mergeTargetMemoryId,
      contradiction_memory_ids: [],
      needs_user_confirmation: false,
      source_record_ids: [candidate.sourceEntryId],
      normalized_text: candidate.value,
      normalized_text_hash: `alpha-smoke-${candidate.id}`,
      embedding_status: "not_requested",
      similarity_suggestions: [],
      reviewed_at: null,
      created_at: now,
      updated_at: now,
    })),
  );

  if (candidateError) {
    throw new Error(`Could not seed memory candidates. ${candidateError.message}`);
  }

  console.log(
    JSON.stringify({
      ok: true,
      userId,
      runId,
      mergeTargetMemoryId,
      bucket: REQUIRED_BUCKET,
    }),
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
