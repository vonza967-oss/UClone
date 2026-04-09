import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { randomUUID } from "node:crypto";

import type { InputMethod, Section } from "@/lib/constants";
import { getDb } from "@/lib/db/client";
import {
  approvedMemories,
  extractionJobs,
  memoryCandidates,
  profileSnapshots,
  rawEntries,
  uploadedFiles,
} from "@/lib/db/schema";
import {
  extractMemoryCandidates,
  getExtractionPipelineModel,
} from "@/lib/extraction/service";
import { buildProfileSnapshot } from "@/lib/profile";
import type { StructuredMemoryCandidate } from "@/lib/schemas";
import { toFactsFromTextarea, unique } from "@/lib/utils";

export async function createRawEntry(input: {
  userId: string;
  section: Section;
  inputMethod: InputMethod;
  title: string;
  contentText: string;
  uploadedFileId?: string | null;
  metadata?: Record<string, unknown>;
}) {
  const db = await getDb();
  const now = new Date();

  const entry = {
    id: randomUUID(),
    userId: input.userId,
    section: input.section,
    inputMethod: input.inputMethod,
    title: input.title,
    contentText: input.contentText,
    uploadedFileId: input.uploadedFileId ?? null,
    metadata: input.metadata ?? {},
    lastExtractedAt: null,
    createdAt: now,
    updatedAt: now,
  };

  await db.insert(rawEntries).values(entry);
  return entry;
}

export async function saveUploadedFile(input: {
  userId: string;
  section: Section;
  originalName: string;
  storedName: string;
  mimeType: string;
  byteSize: number;
  storagePath: string;
  extractedText: string;
}) {
  const db = await getDb();

  const fileRecord = {
    id: randomUUID(),
    userId: input.userId,
    section: input.section,
    originalName: input.originalName,
    storedName: input.storedName,
    mimeType: input.mimeType,
    byteSize: input.byteSize,
    storagePath: input.storagePath,
    extractedText: input.extractedText,
    createdAt: new Date(),
  };

  await db.insert(uploadedFiles).values(fileRecord);
  return fileRecord;
}

export async function listEntriesBySection(userId: string) {
  const db = await getDb();
  const entries = await db.query.rawEntries.findMany({
    where: eq(rawEntries.userId, userId),
    orderBy: [desc(rawEntries.createdAt)],
  });

  return entries;
}

export async function listPendingCandidates(userId: string) {
  const db = await getDb();
  return db.query.memoryCandidates.findMany({
    where: and(
      eq(memoryCandidates.userId, userId),
      eq(memoryCandidates.status, "pending"),
    ),
    orderBy: [desc(memoryCandidates.createdAt)],
  });
}

export async function listApprovedMemories(userId: string) {
  const db = await getDb();
  return db.query.approvedMemories.findMany({
    where: and(
      eq(approvedMemories.userId, userId),
      isNull(approvedMemories.deletedAt),
    ),
    orderBy: [desc(approvedMemories.createdAt)],
  });
}

export async function listRecentExtractionJobs(userId: string) {
  const db = await getDb();
  return db.query.extractionJobs.findMany({
    where: eq(extractionJobs.userId, userId),
    orderBy: [desc(extractionJobs.createdAt)],
    limit: 6,
  });
}

function toCandidateValues(
  userId: string,
  extractionJobId: string,
  section: Section,
  candidate: StructuredMemoryCandidate,
) {
  const now = new Date();
  return {
    id: randomUUID(),
    userId,
    extractionJobId,
    section,
    status: "pending" as const,
    kind: candidate.kind,
    label: candidate.label,
    value: candidate.value,
    summary: candidate.value,
    facts: [candidate.value],
    evidence: [
      {
        rawEntryId: candidate.source_entry_id,
        snippet: candidate.source_excerpt,
        rationale: `Extracted as ${candidate.kind}.`,
      },
    ],
    confidence: candidate.confidence,
    sourceEntryId: candidate.source_entry_id,
    sourceExcerpt: candidate.source_excerpt,
    needsUserConfirmation: candidate.needs_user_confirmation,
    sourceRecordIds: [candidate.source_entry_id],
    reviewedAt: null,
    createdAt: now,
    updatedAt: now,
  };
}

export async function createExtractionJobForSection(userId: string, section: Section) {
  const db = await getDb();
  const entries = await db.query.rawEntries.findMany({
    where: and(eq(rawEntries.userId, userId), eq(rawEntries.section, section)),
    orderBy: [desc(rawEntries.createdAt)],
  });

  const pendingEntries = entries.filter(
    (entry) => !entry.lastExtractedAt || entry.updatedAt > entry.lastExtractedAt,
  );

  const jobId = randomUUID();
  const now = new Date();

  await db.insert(extractionJobs).values({
    id: jobId,
    userId,
    section,
    status: "processing",
    model: getExtractionPipelineModel(),
    rawEntryIds: pendingEntries.map((entry) => entry.id),
    candidateCount: 0,
    errorMessage: null,
    resultSummary: {},
    startedAt: now,
    completedAt: null,
    createdAt: now,
    updatedAt: now,
  });

  if (pendingEntries.length === 0) {
    await db
      .update(extractionJobs)
      .set({
        status: "completed",
        candidateCount: 0,
        resultSummary: { message: "No new raw entries to extract." },
        completedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(extractionJobs.id, jobId));

    return {
      jobId,
      candidatesCreated: 0,
    };
  }

  try {
    const extraction = await extractMemoryCandidates({
      section,
      entries: pendingEntries.map((entry) => ({
        id: entry.id,
        title: entry.title,
        contentText: entry.contentText,
        inputMethod: entry.inputMethod,
      })),
    });

    if (extraction.candidates.length > 0) {
      await db.insert(memoryCandidates).values(
        extraction.candidates.map((candidate) =>
          toCandidateValues(userId, jobId, section, candidate),
        ),
      );
    }

    if (pendingEntries.length > 0) {
      await db
        .update(rawEntries)
        .set({
          lastExtractedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(inArray(rawEntries.id, pendingEntries.map((entry) => entry.id)));
    }

    await db
      .update(extractionJobs)
      .set({
        status: "completed",
        candidateCount: extraction.candidates.length,
        resultSummary: {
          candidatesCreated: extraction.candidates.length,
        },
        completedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(extractionJobs.id, jobId));

    return {
      jobId,
      candidatesCreated: extraction.candidates.length,
    };
  } catch (error) {
    await db
      .update(extractionJobs)
      .set({
        status: "failed",
        errorMessage:
          error instanceof Error ? error.message : "Unknown extraction failure.",
        completedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(extractionJobs.id, jobId));

    throw error;
  }
}

export async function approveCandidate(input: {
  userId: string;
  candidateId: string;
  kind: StructuredMemoryCandidate["kind"];
  label: string;
  value: string;
  confidence: number;
}) {
  const db = await getDb();
  const candidate = await db.query.memoryCandidates.findFirst({
    where: and(
      eq(memoryCandidates.id, input.candidateId),
      eq(memoryCandidates.userId, input.userId),
    ),
  });

  if (!candidate) {
    throw new Error("Candidate not found.");
  }

  const now = new Date();

  await db
    .update(memoryCandidates)
    .set({
      status: "approved",
      kind: input.kind,
      label: input.label,
      value: input.value,
      summary: input.value,
      facts: toFactsFromTextarea(input.value),
      confidence: input.confidence,
      needsUserConfirmation: false,
      reviewedAt: now,
      updatedAt: now,
    })
    .where(eq(memoryCandidates.id, candidate.id));

  const existingApprovedMemory = await db.query.approvedMemories.findFirst({
    where: and(
      eq(approvedMemories.userId, input.userId),
      eq(approvedMemories.memoryCandidateId, candidate.id),
    ),
  });

  if (existingApprovedMemory) {
    await db
      .update(approvedMemories)
      .set({
        kind: input.kind,
        label: input.label,
        value: input.value,
        summary: input.value,
        facts: toFactsFromTextarea(input.value),
        confidence: input.confidence,
        needsUserConfirmation: false,
        deletedAt: null,
        updatedAt: now,
      })
      .where(eq(approvedMemories.id, existingApprovedMemory.id));
  } else {
    await db.insert(approvedMemories).values({
      id: randomUUID(),
      userId: input.userId,
      memoryCandidateId: candidate.id,
      section: candidate.section,
      kind: input.kind,
      label: input.label,
      value: input.value,
      summary: input.value,
      facts: toFactsFromTextarea(input.value),
      evidence: candidate.evidence,
      confidence: input.confidence,
      sourceEntryId: candidate.sourceEntryId,
      sourceExcerpt: candidate.sourceExcerpt,
      needsUserConfirmation: false,
      sourceRecordIds: candidate.sourceRecordIds,
      deletedAt: null,
      createdAt: now,
      updatedAt: now,
    });
  }
}

export async function updatePendingCandidate(input: {
  userId: string;
  candidateId: string;
  kind: StructuredMemoryCandidate["kind"];
  label: string;
  value: string;
  confidence: number;
}) {
  const db = await getDb();
  const now = new Date();

  await db
    .update(memoryCandidates)
    .set({
      kind: input.kind,
      label: input.label,
      value: input.value,
      summary: input.value,
      facts: toFactsFromTextarea(input.value),
      confidence: input.confidence,
      updatedAt: now,
    })
    .where(
      and(
        eq(memoryCandidates.id, input.candidateId),
        eq(memoryCandidates.userId, input.userId),
        eq(memoryCandidates.status, "pending"),
      ),
    );
}

function uniqueEvidence(evidence: Array<Record<string, string>>) {
  const seen = new Set<string>();

  return evidence.filter((item) => {
    const signature = JSON.stringify(item);

    if (seen.has(signature)) {
      return false;
    }

    seen.add(signature);
    return true;
  });
}

export async function mergeCandidateIntoApprovedMemory(input: {
  userId: string;
  candidateId: string;
  targetMemoryId: string;
  kind: StructuredMemoryCandidate["kind"];
  label: string;
  value: string;
  confidence: number;
}) {
  const db = await getDb();
  const [candidate, targetMemory] = await Promise.all([
    db.query.memoryCandidates.findFirst({
      where: and(
        eq(memoryCandidates.id, input.candidateId),
        eq(memoryCandidates.userId, input.userId),
        eq(memoryCandidates.status, "pending"),
      ),
    }),
    db.query.approvedMemories.findFirst({
      where: and(
        eq(approvedMemories.id, input.targetMemoryId),
        eq(approvedMemories.userId, input.userId),
        isNull(approvedMemories.deletedAt),
      ),
    }),
  ]);

  if (!candidate) {
    throw new Error("Candidate not found.");
  }

  if (!targetMemory) {
    throw new Error("Merge target not found.");
  }

  if (candidate.section !== targetMemory.section) {
    throw new Error("Candidates can only merge into approved memory from the same section.");
  }

  const now = new Date();

  await db
    .update(memoryCandidates)
    .set({
      status: "approved",
      kind: input.kind,
      label: input.label,
      value: input.value,
      summary: input.value,
      facts: toFactsFromTextarea(input.value),
      confidence: input.confidence,
      needsUserConfirmation: false,
      reviewedAt: now,
      updatedAt: now,
    })
    .where(eq(memoryCandidates.id, candidate.id));

  await db
    .update(approvedMemories)
    .set({
      kind: input.kind,
      label: input.label,
      value: input.value,
      summary: input.value,
      facts: unique([
        ...targetMemory.facts,
        ...candidate.facts,
        ...toFactsFromTextarea(input.value),
      ]),
      evidence: uniqueEvidence([...targetMemory.evidence, ...candidate.evidence]),
      confidence: input.confidence,
      sourceExcerpt: targetMemory.sourceExcerpt,
      sourceRecordIds: unique([
        ...targetMemory.sourceRecordIds,
        ...candidate.sourceRecordIds,
      ]),
      updatedAt: now,
    })
    .where(eq(approvedMemories.id, targetMemory.id));
}

export async function rejectCandidate(input: { userId: string; candidateId: string }) {
  const db = await getDb();
  await db
    .update(memoryCandidates)
    .set({
      status: "rejected",
      reviewedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(memoryCandidates.id, input.candidateId),
        eq(memoryCandidates.userId, input.userId),
      ),
    );
}

export async function updateApprovedMemory(input: {
  userId: string;
  memoryId: string;
  kind: StructuredMemoryCandidate["kind"];
  label: string;
  value: string;
  confidence: number;
}) {
  const db = await getDb();
  await db
    .update(approvedMemories)
    .set({
      kind: input.kind,
      label: input.label,
      value: input.value,
      summary: input.value,
      facts: toFactsFromTextarea(input.value),
      confidence: input.confidence,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(approvedMemories.id, input.memoryId),
        eq(approvedMemories.userId, input.userId),
      ),
    );
}

export async function softDeleteApprovedMemory(input: { userId: string; memoryId: string }) {
  const db = await getDb();
  await db
    .update(approvedMemories)
    .set({
      deletedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(approvedMemories.id, input.memoryId),
        eq(approvedMemories.userId, input.userId),
      ),
    );
}

export async function getOrCreateLatestProfileSnapshot(userId: string) {
  const db = await getDb();
  const memories = await listApprovedMemories(userId);
  const profile = await buildProfileSnapshot(
    memories.map((memory) => ({
      id: memory.id,
      section: memory.section,
      kind: memory.kind,
      label: memory.label,
      value: memory.value,
      confidence: memory.confidence,
      updatedAt: memory.updatedAt,
    })),
  );

  const latestSnapshot = await db.query.profileSnapshots.findFirst({
    where: and(
      eq(profileSnapshots.userId, userId),
      eq(profileSnapshots.isLatest, true),
    ),
    orderBy: [desc(profileSnapshots.createdAt)],
  });

  if (latestSnapshot?.sourceSignature === profile.sourceSignature) {
    return latestSnapshot;
  }

  if (latestSnapshot) {
    await db
      .update(profileSnapshots)
      .set({
        isLatest: false,
      })
      .where(eq(profileSnapshots.id, latestSnapshot.id));
  }

  const snapshot = {
    id: randomUUID(),
    userId,
    version: latestSnapshot ? latestSnapshot.version + 1 : 1,
    sourceSignature: profile.sourceSignature,
    snapshot: profile,
    generatedFromMemoryIds: memories.map((memory) => memory.id),
    isLatest: true,
    createdAt: new Date(),
  };

  await db.insert(profileSnapshots).values(snapshot);
  return snapshot;
}
