import "server-only";

import { and, asc, desc, eq, inArray, isNull, lte } from "drizzle-orm";
import { randomUUID } from "node:crypto";

import { LOW_CONFIDENCE_THRESHOLD, type Section } from "@/lib/constants";
import { getDb } from "@/lib/db/client";
import { shouldUseSupabaseDataApi, toDate, toIsoString } from "@/lib/db/runtime";
import {
  approvedMemories,
  embeddingJobs,
  memoryCandidates,
  type ApprovedMemoryRow,
  type EmbeddingJobRow,
  type MemoryCandidateRow,
} from "@/lib/db/schema";
import {
  EMBEDDING_BATCH_SIZE,
  EMBEDDING_MAX_JOBS_PER_RUN,
  EMBEDDING_MAX_RETRIES,
  EMBEDDING_RECORD_TYPE_OPTIONS,
  MERGE_SUGGESTION_SIMILARITY_THRESHOLD,
  NEAR_DUPLICATE_SIMILARITY_THRESHOLD,
  type EmbeddingRecordType,
  type SimilaritySuggestion,
} from "@/lib/embeddings/types";
import {
  buildNormalizedTextForEmbedding,
  buildNormalizedTextHash,
  cosineSimilarity,
  generateEmbeddingsForTexts,
  getEmbeddingModel,
} from "@/lib/embeddings/service";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";

// Supabase REST stays intentionally untyped here because this repo does not
// generate database API types; we recover strong types at the mapper boundary.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function getSupabaseDataClient(): any {
  return getSupabaseAdminClient();
}

function ensureStringArray(value: unknown) {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.filter((item): item is string => typeof item === "string");
}

function ensureNumberArray(value: unknown) {
  if (Array.isArray(value)) {
    return value.flatMap((item) => {
      const parsed = Number(item);
      return Number.isFinite(parsed) ? [parsed] : [];
    });
  }

  if (typeof value !== "string" || value.trim().length === 0) {
    return [];
  }

  const trimmed = value.trim();
  const normalized = trimmed.startsWith("[") ? trimmed : `[${trimmed}]`;

  try {
    const parsed = JSON.parse(normalized);
    return ensureNumberArray(parsed);
  } catch {
    return [];
  }
}

function toVectorLiteral(values: number[] | null) {
  if (!values || values.length === 0) {
    return null;
  }

  return `[${values.join(",")}]`;
}

function getRetryDelayMs(retryCount: number) {
  return Math.min(15 * 60_000, 30_000 * 2 ** Math.max(0, retryCount));
}

function buildSharedSourceRecordIds(left: string[], right: string[]) {
  const rightSet = new Set(right);
  return left.filter((value) => rightSet.has(value));
}

function buildCandidateEmbeddingInput(
  candidate: Pick<MemoryCandidateRow, "section" | "kind" | "label" | "value">,
) {
  const normalizedText = buildNormalizedTextForEmbedding({
    section: candidate.section,
    kind: candidate.kind,
    label: candidate.label,
    value: candidate.value,
    recordType: "memory_candidate",
  });

  return {
    normalizedText,
    normalizedTextHash: buildNormalizedTextHash(normalizedText),
  };
}

function buildApprovedMemoryEmbeddingInput(
  memory: Pick<ApprovedMemoryRow, "section" | "kind" | "label" | "value">,
) {
  const normalizedText = buildNormalizedTextForEmbedding({
    section: memory.section,
    kind: memory.kind,
    label: memory.label,
    value: memory.value,
    recordType: "approved_memory",
  });

  return {
    normalizedText,
    normalizedTextHash: buildNormalizedTextHash(normalizedText),
  };
}

function mapSupabaseCandidateRow(row: Record<string, unknown>): MemoryCandidateRow {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    extractionJobId: String(row.extraction_job_id),
    section: row.section as MemoryCandidateRow["section"],
    status: row.status as MemoryCandidateRow["status"],
    kind: row.kind as MemoryCandidateRow["kind"],
    label: String(row.label),
    value: String(row.value),
    summary: String(row.summary ?? row.value ?? ""),
    facts: ensureStringArray(row.facts),
    evidence: Array.isArray(row.evidence)
      ? (row.evidence as Array<Record<string, string>>)
      : [],
    confidence: Number(row.confidence),
    confidenceRationale: String(row.confidence_rationale ?? ""),
    sourceEntryId: String(row.source_entry_id),
    sourceExcerpt: String(row.source_excerpt),
    signal: String(row.signal ?? "confirmed"),
    reviewFlag: String(row.review_flag ?? "standard"),
    deduplicationKey: String(row.deduplication_key ?? ""),
    idempotencyKey: String(row.idempotency_key ?? ""),
    mergeTargetMemoryId: row.merge_target_memory_id ? String(row.merge_target_memory_id) : null,
    contradictionMemoryIds: ensureStringArray(row.contradiction_memory_ids),
    needsUserConfirmation: Boolean(row.needs_user_confirmation),
    sourceRecordIds: ensureStringArray(row.source_record_ids),
    normalizedText: String(row.normalized_text ?? ""),
    normalizedTextHash: String(row.normalized_text_hash ?? ""),
    normalizedTextEmbedding: ensureNumberArray(row.normalized_text_embedding),
    embeddingStatus: String(row.embedding_status ?? "not_requested") as MemoryCandidateRow["embeddingStatus"],
    embeddingErrorMessage:
      row.embedding_error_message && typeof row.embedding_error_message === "string"
        ? row.embedding_error_message
        : null,
    embeddingUpdatedAt: toDate(
      row.embedding_updated_at && typeof row.embedding_updated_at === "string"
        ? row.embedding_updated_at
        : null,
    ),
    similaritySuggestions: Array.isArray(row.similarity_suggestions)
      ? (row.similarity_suggestions as SimilaritySuggestion[])
      : [],
    reviewedAt: toDate(
      row.reviewed_at && typeof row.reviewed_at === "string" ? row.reviewed_at : null,
    ),
    createdAt: toDate(String(row.created_at)) ?? new Date(),
    updatedAt: toDate(String(row.updated_at)) ?? new Date(),
  };
}

function mapSupabaseApprovedMemoryRow(row: Record<string, unknown>): ApprovedMemoryRow {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    memoryCandidateId: row.memory_candidate_id ? String(row.memory_candidate_id) : null,
    section: row.section as ApprovedMemoryRow["section"],
    kind: row.kind as ApprovedMemoryRow["kind"],
    label: String(row.label),
    value: String(row.value),
    summary: String(row.summary ?? row.value ?? ""),
    facts: ensureStringArray(row.facts),
    evidence: Array.isArray(row.evidence)
      ? (row.evidence as Array<Record<string, string>>)
      : [],
    confidence: Number(row.confidence),
    confidenceRationale: String(row.confidence_rationale ?? ""),
    sourceEntryId: String(row.source_entry_id),
    sourceExcerpt: String(row.source_excerpt),
    needsUserConfirmation: Boolean(row.needs_user_confirmation),
    sourceRecordIds: ensureStringArray(row.source_record_ids),
    normalizedText: String(row.normalized_text ?? ""),
    normalizedTextHash: String(row.normalized_text_hash ?? ""),
    normalizedTextEmbedding: ensureNumberArray(row.normalized_text_embedding),
    embeddingStatus: String(row.embedding_status ?? "not_requested") as ApprovedMemoryRow["embeddingStatus"],
    embeddingErrorMessage:
      row.embedding_error_message && typeof row.embedding_error_message === "string"
        ? row.embedding_error_message
        : null,
    embeddingUpdatedAt: toDate(
      row.embedding_updated_at && typeof row.embedding_updated_at === "string"
        ? row.embedding_updated_at
        : null,
    ),
    deletedAt: toDate(row.deleted_at && typeof row.deleted_at === "string" ? row.deleted_at : null),
    createdAt: toDate(String(row.created_at)) ?? new Date(),
    updatedAt: toDate(String(row.updated_at)) ?? new Date(),
  };
}

function mapSupabaseEmbeddingJobRow(row: Record<string, unknown>): EmbeddingJobRow {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    recordType: row.record_type as EmbeddingJobRow["recordType"],
    recordId: String(row.record_id),
    section: row.section as EmbeddingJobRow["section"],
    status: row.status as EmbeddingJobRow["status"],
    model: String(row.model),
    normalizedText: String(row.normalized_text ?? ""),
    normalizedTextHash: String(row.normalized_text_hash ?? ""),
    retryCount: Number(row.retry_count ?? 0),
    availableAt: toDate(String(row.available_at)) ?? new Date(),
    lastAttemptedAt: toDate(
      row.last_attempted_at && typeof row.last_attempted_at === "string"
        ? row.last_attempted_at
        : null,
    ),
    completedAt: toDate(
      row.completed_at && typeof row.completed_at === "string" ? row.completed_at : null,
    ),
    errorMessage:
      row.error_message && typeof row.error_message === "string" ? row.error_message : null,
    createdAt: toDate(String(row.created_at)) ?? new Date(),
    updatedAt: toDate(String(row.updated_at)) ?? new Date(),
  };
}

async function loadCandidateForQueue(userId: string, candidateId: string) {
  if (shouldUseSupabaseDataApi()) {
    const supabase = getSupabaseDataClient();
    const { data, error } = await supabase
      .from("memory_candidates")
      .select("*")
      .eq("id", candidateId)
      .eq("user_id", userId)
      .maybeSingle();

    if (error || !data) {
      return null;
    }

    return mapSupabaseCandidateRow(data);
  }

  const db = await getDb();
  return (
    (await db.query.memoryCandidates.findFirst({
      where: and(eq(memoryCandidates.id, candidateId), eq(memoryCandidates.userId, userId)),
    })) ?? null
  );
}

async function loadApprovedMemoryForQueue(userId: string, memoryId: string) {
  if (shouldUseSupabaseDataApi()) {
    const supabase = getSupabaseDataClient();
    const { data, error } = await supabase
      .from("approved_memories")
      .select("*")
      .eq("id", memoryId)
      .eq("user_id", userId)
      .is("deleted_at", null)
      .maybeSingle();

    if (error || !data) {
      return null;
    }

    return mapSupabaseApprovedMemoryRow(data);
  }

  const db = await getDb();
  return (
    (await db.query.approvedMemories.findFirst({
      where: and(
        eq(approvedMemories.id, memoryId),
        eq(approvedMemories.userId, userId),
        isNull(approvedMemories.deletedAt),
      ),
    })) ?? null
  );
}

async function upsertEmbeddingJob(input: {
  userId: string;
  recordType: EmbeddingRecordType;
  recordId: string;
  section: Section;
  normalizedText: string;
  normalizedTextHash: string;
}) {
  const now = new Date();
  const model = getEmbeddingModel();

  if (shouldUseSupabaseDataApi()) {
    const supabase = getSupabaseDataClient();
    await supabase.from("embedding_jobs").upsert(
      {
        id: randomUUID(),
        user_id: input.userId,
        record_type: input.recordType,
        record_id: input.recordId,
        section: input.section,
        status: "pending",
        model,
        normalized_text: input.normalizedText,
        normalized_text_hash: input.normalizedTextHash,
        retry_count: 0,
        available_at: toIsoString(now),
        last_attempted_at: null,
        completed_at: null,
        error_message: null,
        updated_at: toIsoString(now),
      },
      {
        onConflict: "record_type,record_id",
      },
    );
    return;
  }

  const db = await getDb();
  await db
    .insert(embeddingJobs)
    .values({
      id: randomUUID(),
      userId: input.userId,
      recordType: input.recordType,
      recordId: input.recordId,
      section: input.section,
      status: "pending",
      model,
      normalizedText: input.normalizedText,
      normalizedTextHash: input.normalizedTextHash,
      retryCount: 0,
      availableAt: now,
      lastAttemptedAt: null,
      completedAt: null,
      errorMessage: null,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [embeddingJobs.recordType, embeddingJobs.recordId],
      set: {
        section: input.section,
        status: "pending",
        model,
        normalizedText: input.normalizedText,
        normalizedTextHash: input.normalizedTextHash,
        retryCount: 0,
        availableAt: now,
        lastAttemptedAt: null,
        completedAt: null,
        errorMessage: null,
        updatedAt: now,
      },
    });
}

async function updateCandidateEmbeddingState(input: {
  userId: string;
  candidateId: string;
  normalizedText: string;
  normalizedTextHash: string;
  embeddingStatus: MemoryCandidateRow["embeddingStatus"];
  embeddingErrorMessage: string | null;
  embedding: number[] | null;
  similaritySuggestions?: SimilaritySuggestion[];
}) {
  const now = new Date();

  if (shouldUseSupabaseDataApi()) {
    const supabase = getSupabaseDataClient();
    await supabase
      .from("memory_candidates")
      .update({
        normalized_text: input.normalizedText,
        normalized_text_hash: input.normalizedTextHash,
        normalized_text_embedding: toVectorLiteral(input.embedding),
        embedding_status: input.embeddingStatus,
        embedding_error_message: input.embeddingErrorMessage,
        embedding_updated_at:
          input.embeddingStatus === "completed" ? toIsoString(now) : null,
        similarity_suggestions: input.similaritySuggestions,
        updated_at: toIsoString(now),
      })
      .eq("id", input.candidateId)
      .eq("user_id", input.userId);
    return;
  }

  const db = await getDb();
  await db
    .update(memoryCandidates)
    .set({
      normalizedText: input.normalizedText,
      normalizedTextHash: input.normalizedTextHash,
      normalizedTextEmbedding: input.embedding,
      embeddingStatus: input.embeddingStatus,
      embeddingErrorMessage: input.embeddingErrorMessage,
      embeddingUpdatedAt: input.embeddingStatus === "completed" ? now : null,
      similaritySuggestions: input.similaritySuggestions,
      updatedAt: now,
    })
    .where(and(eq(memoryCandidates.id, input.candidateId), eq(memoryCandidates.userId, input.userId)));
}

async function updateApprovedMemoryEmbeddingState(input: {
  userId: string;
  memoryId: string;
  normalizedText: string;
  normalizedTextHash: string;
  embeddingStatus: ApprovedMemoryRow["embeddingStatus"];
  embeddingErrorMessage: string | null;
  embedding: number[] | null;
}) {
  const now = new Date();

  if (shouldUseSupabaseDataApi()) {
    const supabase = getSupabaseDataClient();
    await supabase
      .from("approved_memories")
      .update({
        normalized_text: input.normalizedText,
        normalized_text_hash: input.normalizedTextHash,
        normalized_text_embedding: toVectorLiteral(input.embedding),
        embedding_status: input.embeddingStatus,
        embedding_error_message: input.embeddingErrorMessage,
        embedding_updated_at:
          input.embeddingStatus === "completed" ? toIsoString(now) : null,
        updated_at: toIsoString(now),
      })
      .eq("id", input.memoryId)
      .eq("user_id", input.userId);
    return;
  }

  const db = await getDb();
  await db
    .update(approvedMemories)
    .set({
      normalizedText: input.normalizedText,
      normalizedTextHash: input.normalizedTextHash,
      normalizedTextEmbedding: input.embedding,
      embeddingStatus: input.embeddingStatus,
      embeddingErrorMessage: input.embeddingErrorMessage,
      embeddingUpdatedAt: input.embeddingStatus === "completed" ? now : null,
      updatedAt: now,
    })
    .where(and(eq(approvedMemories.id, input.memoryId), eq(approvedMemories.userId, input.userId)));
}

async function markJobsProcessing(jobIds: string[]) {
  if (jobIds.length === 0) {
    return;
  }

  const now = new Date();

  if (shouldUseSupabaseDataApi()) {
    const supabase = getSupabaseDataClient();
    await supabase
      .from("embedding_jobs")
      .update({
        status: "processing",
        last_attempted_at: toIsoString(now),
        updated_at: toIsoString(now),
      })
      .in("id", jobIds);
    return;
  }

  const db = await getDb();
  await db
    .update(embeddingJobs)
    .set({
      status: "processing",
      lastAttemptedAt: now,
      updatedAt: now,
    })
    .where(inArray(embeddingJobs.id, jobIds));
}

async function completeJob(jobId: string) {
  const now = new Date();

  if (shouldUseSupabaseDataApi()) {
    const supabase = getSupabaseDataClient();
    await supabase
      .from("embedding_jobs")
      .update({
        status: "completed",
        completed_at: toIsoString(now),
        error_message: null,
        updated_at: toIsoString(now),
      })
      .eq("id", jobId);
    return;
  }

  const db = await getDb();
  await db
    .update(embeddingJobs)
    .set({
      status: "completed",
      completedAt: now,
      errorMessage: null,
      updatedAt: now,
    })
    .where(eq(embeddingJobs.id, jobId));
}

async function rescheduleJob(job: EmbeddingJobRow, message: string) {
  const retryCount = job.retryCount + 1;
  const now = new Date();
  const availableAt = new Date(now.getTime() + getRetryDelayMs(job.retryCount));
  const status = retryCount >= EMBEDDING_MAX_RETRIES ? "failed" : "pending";

  if (shouldUseSupabaseDataApi()) {
    const supabase = getSupabaseDataClient();
    await supabase
      .from("embedding_jobs")
      .update({
        status,
        retry_count: retryCount,
        available_at: toIsoString(availableAt),
        error_message: message,
        updated_at: toIsoString(now),
      })
      .eq("id", job.id);
    return;
  }

  const db = await getDb();
  await db
    .update(embeddingJobs)
    .set({
      status,
      retryCount,
      availableAt,
      errorMessage: message,
      updatedAt: now,
    })
    .where(eq(embeddingJobs.id, job.id));
}

async function listRunnableEmbeddingJobs(input: {
  userId?: string;
  section?: Section;
  limit: number;
}): Promise<EmbeddingJobRow[]> {
  const now = new Date();

  if (shouldUseSupabaseDataApi()) {
    const supabase = getSupabaseDataClient();
    let query = supabase
      .from("embedding_jobs")
      .select("*")
      .eq("status", "pending")
      .lte("available_at", toIsoString(now))
      .order("available_at", { ascending: true })
      .limit(input.limit);

    if (input.userId) {
      query = query.eq("user_id", input.userId);
    }

    if (input.section) {
      query = query.eq("section", input.section);
    }

    const { data, error } = await query;
    if (error || !data) {
      return [];
    }

    return data.map((row: Record<string, unknown>) => mapSupabaseEmbeddingJobRow(row));
  }

  const db = await getDb();
  const clauses = [eq(embeddingJobs.status, "pending"), lte(embeddingJobs.availableAt, now)];

  if (input.userId) {
    clauses.push(eq(embeddingJobs.userId, input.userId));
  }

  if (input.section) {
    clauses.push(eq(embeddingJobs.section, input.section));
  }

  return db.query.embeddingJobs.findMany({
    where: and(...clauses),
    orderBy: [asc(embeddingJobs.availableAt)],
    limit: input.limit,
  });
}

async function loadPendingCandidatesForSimilarity(userId: string, section: Section) {
  if (shouldUseSupabaseDataApi()) {
    const supabase = getSupabaseDataClient();
    const { data, error } = await supabase
      .from("memory_candidates")
      .select("*")
      .eq("user_id", userId)
      .eq("section", section)
      .eq("status", "pending")
      .order("created_at", { ascending: false });

    if (error || !data) {
      return [];
    }

    return data.map((row: Record<string, unknown>) => mapSupabaseCandidateRow(row));
  }

  const db = await getDb();
  return db.query.memoryCandidates.findMany({
    where: and(
      eq(memoryCandidates.userId, userId),
      eq(memoryCandidates.section, section),
      eq(memoryCandidates.status, "pending"),
    ),
    orderBy: [desc(memoryCandidates.createdAt)],
  });
}

async function loadApprovedMemoriesForSimilarity(userId: string, section: Section) {
  if (shouldUseSupabaseDataApi()) {
    const supabase = getSupabaseDataClient();
    const { data, error } = await supabase
      .from("approved_memories")
      .select("*")
      .eq("user_id", userId)
      .eq("section", section)
      .is("deleted_at", null)
      .order("created_at", { ascending: false });

    if (error || !data) {
      return [];
    }

    return data.map((row: Record<string, unknown>) => mapSupabaseApprovedMemoryRow(row));
  }

  const db = await getDb();
  return db.query.approvedMemories.findMany({
    where: and(
      eq(approvedMemories.userId, userId),
      eq(approvedMemories.section, section),
      isNull(approvedMemories.deletedAt),
    ),
    orderBy: [desc(approvedMemories.createdAt)],
  });
}

async function updateCandidateSimilaritySuggestions(input: {
  userId: string;
  candidateId: string;
  mergeTargetMemoryId: string | null;
  reviewFlag: MemoryCandidateRow["reviewFlag"];
  similaritySuggestions: SimilaritySuggestion[];
}) {
  const now = new Date();

  if (shouldUseSupabaseDataApi()) {
    const supabase = getSupabaseDataClient();
    await supabase
      .from("memory_candidates")
      .update({
        merge_target_memory_id: input.mergeTargetMemoryId,
        review_flag: input.reviewFlag,
        similarity_suggestions: input.similaritySuggestions,
        updated_at: toIsoString(now),
      })
      .eq("id", input.candidateId)
      .eq("user_id", input.userId);
    return;
  }

  const db = await getDb();
  await db
    .update(memoryCandidates)
    .set({
      mergeTargetMemoryId: input.mergeTargetMemoryId,
      reviewFlag: input.reviewFlag,
      similaritySuggestions: input.similaritySuggestions,
      updatedAt: now,
    })
    .where(and(eq(memoryCandidates.id, input.candidateId), eq(memoryCandidates.userId, input.userId)));
}

export async function refreshCandidateSimilaritySuggestions(input: {
  userId: string;
  section: Section;
}) {
  const [candidates, approved] = await Promise.all([
    loadPendingCandidatesForSimilarity(input.userId, input.section),
    loadApprovedMemoriesForSimilarity(input.userId, input.section),
  ]);

  for (const candidate of candidates) {
    const suggestions: SimilaritySuggestion[] = [];
    const candidateEmbedding = candidate.normalizedTextEmbedding ?? [];

    if (candidate.embeddingStatus === "completed" && candidateEmbedding.length > 0) {
      for (const memory of approved) {
        if (
          memory.embeddingStatus !== "completed" ||
          !memory.normalizedTextEmbedding ||
          memory.normalizedTextEmbedding.length === 0
        ) {
          continue;
        }

        suggestions.push({
          targetId: memory.id,
          targetType: "approved_memory",
          section: memory.section,
          similarityScore: cosineSimilarity(
            candidateEmbedding,
            memory.normalizedTextEmbedding,
          ),
          sharedSourceRecordIds: buildSharedSourceRecordIds(
            candidate.sourceRecordIds,
            memory.sourceRecordIds,
          ),
        });
      }

      for (const otherCandidate of candidates) {
        if (
          otherCandidate.id === candidate.id ||
          otherCandidate.embeddingStatus !== "completed" ||
          !otherCandidate.normalizedTextEmbedding ||
          otherCandidate.normalizedTextEmbedding.length === 0
        ) {
          continue;
        }

        suggestions.push({
          targetId: otherCandidate.id,
          targetType: "memory_candidate",
          section: otherCandidate.section,
          similarityScore: cosineSimilarity(
            candidateEmbedding,
            otherCandidate.normalizedTextEmbedding,
          ),
          sharedSourceRecordIds: buildSharedSourceRecordIds(
            candidate.sourceRecordIds,
            otherCandidate.sourceRecordIds,
          ),
        });
      }
    }

    const sortedSuggestions = suggestions
      .filter((suggestion) => suggestion.similarityScore >= MERGE_SUGGESTION_SIMILARITY_THRESHOLD)
      .sort((left, right) => right.similarityScore - left.similarityScore)
      .slice(0, 5);

    const bestApprovedMatch = sortedSuggestions.find(
      (suggestion) =>
        suggestion.targetType === "approved_memory" &&
        suggestion.similarityScore >= MERGE_SUGGESTION_SIMILARITY_THRESHOLD,
    );

    const hasNearDuplicate = sortedSuggestions.some(
      (suggestion) => suggestion.similarityScore >= NEAR_DUPLICATE_SIMILARITY_THRESHOLD,
    );

    const reviewFlag =
      candidate.contradictionMemoryIds.length > 0
        ? "contradiction"
        : bestApprovedMatch || hasNearDuplicate
          ? "duplicate"
          : candidate.signal !== "confirmed" || candidate.confidence < LOW_CONFIDENCE_THRESHOLD
            ? "uncertain"
            : "standard";

    await updateCandidateSimilaritySuggestions({
      userId: input.userId,
      candidateId: candidate.id,
      mergeTargetMemoryId: bestApprovedMatch?.targetId ?? null,
      reviewFlag,
      similaritySuggestions: sortedSuggestions,
    });
  }
}

export async function enqueueCandidateEmbeddingJob(input: {
  userId: string;
  candidateId: string;
}) {
  const candidate = await loadCandidateForQueue(input.userId, input.candidateId);

  if (!candidate) {
    return;
  }

  const { normalizedText, normalizedTextHash } = buildCandidateEmbeddingInput(candidate);

  if (
    candidate.normalizedTextHash === normalizedTextHash &&
    candidate.embeddingStatus === "completed" &&
    candidate.normalizedTextEmbedding &&
    candidate.normalizedTextEmbedding.length > 0
  ) {
    return;
  }

  await updateCandidateEmbeddingState({
    userId: input.userId,
    candidateId: candidate.id,
    normalizedText,
    normalizedTextHash,
    embeddingStatus: "pending",
    embeddingErrorMessage: null,
    embedding:
      candidate.normalizedTextHash === normalizedTextHash
        ? candidate.normalizedTextEmbedding
        : null,
  });

  await upsertEmbeddingJob({
    userId: input.userId,
    recordType: "memory_candidate",
    recordId: candidate.id,
    section: candidate.section,
    normalizedText,
    normalizedTextHash,
  });
}

export async function enqueueApprovedMemoryEmbeddingJob(input: {
  userId: string;
  memoryId: string;
}) {
  const memory = await loadApprovedMemoryForQueue(input.userId, input.memoryId);

  if (!memory) {
    return;
  }

  const { normalizedText, normalizedTextHash } = buildApprovedMemoryEmbeddingInput(memory);

  if (
    memory.normalizedTextHash === normalizedTextHash &&
    memory.embeddingStatus === "completed" &&
    memory.normalizedTextEmbedding &&
    memory.normalizedTextEmbedding.length > 0
  ) {
    return;
  }

  await updateApprovedMemoryEmbeddingState({
    userId: input.userId,
    memoryId: memory.id,
    normalizedText,
    normalizedTextHash,
    embeddingStatus: "pending",
    embeddingErrorMessage: null,
    embedding:
      memory.normalizedTextHash === normalizedTextHash
        ? memory.normalizedTextEmbedding
        : null,
  });

  await upsertEmbeddingJob({
    userId: input.userId,
    recordType: "approved_memory",
    recordId: memory.id,
    section: memory.section,
    normalizedText,
    normalizedTextHash,
  });
}

async function loadTargetForJob(job: EmbeddingJobRow) {
  if (job.recordType === "memory_candidate") {
    return loadCandidateForQueue(job.userId, job.recordId);
  }

  if (job.recordType === "approved_memory") {
    return loadApprovedMemoryForQueue(job.userId, job.recordId);
  }

  return null;
}

async function processEmbeddingBatch(jobs: EmbeddingJobRow[]) {
  const runnable: Array<
    | {
        job: EmbeddingJobRow;
        recordType: "memory_candidate";
        target: MemoryCandidateRow;
        normalizedText: string;
        normalizedTextHash: string;
      }
    | {
        job: EmbeddingJobRow;
        recordType: "approved_memory";
        target: ApprovedMemoryRow;
        normalizedText: string;
        normalizedTextHash: string;
      }
  > = [];

  for (const job of jobs) {
    const target = await loadTargetForJob(job);

    if (!target) {
      await completeJob(job.id);
      continue;
    }

    if (
      !EMBEDDING_RECORD_TYPE_OPTIONS.includes(job.recordType) ||
      target.section !== job.section
    ) {
      await rescheduleJob(job, "Embedding job metadata no longer matches the target record.");
      continue;
    }

    const input =
      job.recordType === "memory_candidate"
        ? buildCandidateEmbeddingInput(target)
        : buildApprovedMemoryEmbeddingInput(target);

    if (input.normalizedTextHash !== job.normalizedTextHash) {
      if (job.recordType === "memory_candidate") {
        const candidateTarget = target as MemoryCandidateRow;
        await updateCandidateEmbeddingState({
          userId: job.userId,
          candidateId: candidateTarget.id,
          normalizedText: input.normalizedText,
          normalizedTextHash: input.normalizedTextHash,
          embeddingStatus: "pending",
          embeddingErrorMessage: null,
          embedding: null,
          similaritySuggestions: candidateTarget.similaritySuggestions,
        });
      } else {
        await updateApprovedMemoryEmbeddingState({
          userId: job.userId,
          memoryId: target.id,
          normalizedText: input.normalizedText,
          normalizedTextHash: input.normalizedTextHash,
          embeddingStatus: "pending",
          embeddingErrorMessage: null,
          embedding: null,
        });
      }

      await upsertEmbeddingJob({
        userId: job.userId,
        recordType: job.recordType,
        recordId: job.recordId,
        section: target.section,
        normalizedText: input.normalizedText,
        normalizedTextHash: input.normalizedTextHash,
      });
      continue;
    }

    runnable.push({
      job,
      recordType: job.recordType,
      target,
      normalizedText: input.normalizedText,
      normalizedTextHash: input.normalizedTextHash,
    } as
      | {
          job: EmbeddingJobRow;
          recordType: "memory_candidate";
          target: MemoryCandidateRow;
          normalizedText: string;
          normalizedTextHash: string;
        }
      | {
          job: EmbeddingJobRow;
          recordType: "approved_memory";
          target: ApprovedMemoryRow;
          normalizedText: string;
          normalizedTextHash: string;
        });
  }

  if (runnable.length === 0) {
    return new Set<string>();
  }

  try {
    const embeddings = await generateEmbeddingsForTexts(
      runnable.map((item) => item.normalizedText),
    );
    const touchedScopes = new Set<string>();

    for (const [index, item] of runnable.entries()) {
      const embedding = embeddings[index] ?? null;

      if (item.recordType === "memory_candidate") {
        await updateCandidateEmbeddingState({
          userId: item.job.userId,
          candidateId: item.target.id,
          normalizedText: item.normalizedText,
          normalizedTextHash: item.normalizedTextHash,
          embeddingStatus: "completed",
          embeddingErrorMessage: null,
          embedding,
          similaritySuggestions: item.target.similaritySuggestions,
        });
      } else {
        await updateApprovedMemoryEmbeddingState({
          userId: item.job.userId,
          memoryId: item.target.id,
          normalizedText: item.normalizedText,
          normalizedTextHash: item.normalizedTextHash,
          embeddingStatus: "completed",
          embeddingErrorMessage: null,
          embedding,
        });
      }

      await completeJob(item.job.id);
      touchedScopes.add(`${item.job.userId}:${item.target.section}`);
    }

    return touchedScopes;
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Embedding generation couldn't finish right now.";

    for (const item of runnable) {
      if (item.recordType === "memory_candidate") {
        await updateCandidateEmbeddingState({
          userId: item.job.userId,
          candidateId: item.target.id,
          normalizedText: item.normalizedText,
          normalizedTextHash: item.normalizedTextHash,
          embeddingStatus: "failed",
          embeddingErrorMessage: message,
          embedding: item.target.normalizedTextEmbedding ?? null,
          similaritySuggestions: item.target.similaritySuggestions,
        });
      } else {
        await updateApprovedMemoryEmbeddingState({
          userId: item.job.userId,
          memoryId: item.target.id,
          normalizedText: item.normalizedText,
          normalizedTextHash: item.normalizedTextHash,
          embeddingStatus: "failed",
          embeddingErrorMessage: message,
          embedding: item.target.normalizedTextEmbedding ?? null,
        });
      }

      await rescheduleJob(item.job, message);
    }

    return new Set<string>();
  }
}

export async function processPendingEmbeddingJobs(input: {
  userId?: string;
  section?: Section;
  limit?: number;
} = {}) {
  const jobs = await listRunnableEmbeddingJobs({
    userId: input.userId,
    section: input.section,
    limit: Math.min(input.limit ?? EMBEDDING_MAX_JOBS_PER_RUN, EMBEDDING_MAX_JOBS_PER_RUN),
  });

  if (jobs.length === 0) {
    return {
      processedJobs: 0,
    };
  }

  await markJobsProcessing(jobs.map((job) => job.id));

  const touchedScopes = new Set<string>();
  for (let index = 0; index < jobs.length; index += EMBEDDING_BATCH_SIZE) {
    const batch = jobs.slice(index, index + EMBEDDING_BATCH_SIZE);
    const batchScopes = await processEmbeddingBatch(batch);
    batchScopes.forEach((scope) => touchedScopes.add(scope));
  }

  for (const scope of touchedScopes) {
    const [userId, section] = scope.split(":");
    if (userId && section) {
      await refreshCandidateSimilaritySuggestions({
        userId,
        section: section as Section,
      });
    }
  }

  return {
    processedJobs: jobs.length,
  };
}
