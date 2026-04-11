import "server-only";

import { randomUUID } from "node:crypto";

import {
  LOW_CONFIDENCE_THRESHOLD,
  SUPABASE_UPLOAD_BUCKET,
  type InputMethod,
  type Section,
} from "@/lib/constants";
import { toDate, toIsoString } from "@/lib/db/runtime";
import {
  enqueueApprovedMemoryEmbeddingJob,
  enqueueCandidateEmbeddingJob,
  refreshCandidateSimilaritySuggestions,
} from "@/lib/embeddings/jobs";
import type {
  ApprovedMemoryRow,
  ExtractionJobRow,
  MemoryCandidateRow,
  ProfileSnapshotRow,
  RawEntryRow,
  UploadedFileRow,
  UserRow,
} from "@/lib/db/schema";
import { getExtractionPipelineModel } from "@/lib/extraction/service";
import {
  logExtractionJobStatus,
  type ExtractionJobSubmissionResult,
} from "@/lib/extraction/jobs-shared";
import {
  AppError,
  getErrorCode,
} from "@/lib/errors";
import {
  buildCandidateDeduplicationKey,
  buildCandidateIdempotencyKey,
  buildSourceSignature,
  getCandidateSignal,
  hashValue,
  type CandidateReviewFlag,
} from "@/lib/memory-analysis";
import {
  logProductEvent,
  logServerError,
  logServerInfo,
} from "@/lib/observability";
import { buildProfileSnapshot } from "@/lib/profile";
import { buildProfileSignature } from "@/lib/profile-deterministic";
import type { ProfileSnapshot, StructuredMemoryCandidate } from "@/lib/schemas";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { getSupabaseUserClientForUser } from "@/lib/supabase/user";
import { toFactsFromTextarea, unique } from "@/lib/utils";
import type { SimilaritySuggestion } from "@/lib/embeddings/types";

function assertOwnedStoragePath(userId: string, storagePath: string) {
  if (!storagePath.startsWith(`${userId}/`)) {
    throw new AppError("db_write_failed", "Uploaded files must stay inside the current user's storage path.");
  }
}

// Supabase REST stays intentionally untyped here because this repo does not
// generate database API types; we recover strong types at the mapper boundary.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function getSupabaseDataClientForUser(userId: string): Promise<any> {
  return getSupabaseUserClientForUser(userId);
}

export async function enqueueCandidateEmbeddingJobSafely(input: {
  userId: string;
  candidateId: string;
}) {
  try {
    await enqueueCandidateEmbeddingJob(input);
  } catch (error) {
    logServerError("embedding.enqueue_candidate.failed", {
      user_id: input.userId,
      candidate_id: input.candidateId,
      error_code: getErrorCode(error),
    });
  }
}

async function enqueueApprovedMemoryEmbeddingJobSafely(input: {
  userId: string;
  memoryId: string;
}) {
  try {
    await enqueueApprovedMemoryEmbeddingJob(input);
  } catch (error) {
    logServerError("embedding.enqueue_approved_memory.failed", {
      user_id: input.userId,
      memory_id: input.memoryId,
      error_code: getErrorCode(error),
    });
  }
}

async function refreshCandidateSimilaritySuggestionsSafely(input: {
  userId: string;
  section: Section;
}) {
  try {
    await refreshCandidateSimilaritySuggestions(input);
  } catch (error) {
    logServerError("embedding.refresh_similarity.failed", {
      user_id: input.userId,
      section: input.section,
      error_code: getErrorCode(error),
    });
  }
}

function ensureStringArray(value: unknown) {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.filter((item): item is string => typeof item === "string");
}

function ensureEvidenceArray(value: unknown) {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.flatMap((item) => {
    if (!item || typeof item !== "object") {
      return [];
    }

    return [
      Object.fromEntries(
        Object.entries(item).filter((entry): entry is [string, string] => {
          return typeof entry[1] === "string";
        }),
      ),
    ];
  });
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

  const normalized = value.trim().startsWith("[") ? value.trim() : `[${value.trim()}]`;

  try {
    return ensureNumberArray(JSON.parse(normalized));
  } catch {
    return [];
  }
}

function ensureProfileSnapshot(value: unknown): ProfileSnapshot {
  if (!value || typeof value !== "object") {
    throw new Error("Supabase returned an invalid profile snapshot payload.");
  }

  return value as ProfileSnapshot;
}

function buildEntryContentHash(input: {
  section: Section;
  inputMethod: InputMethod;
  title: string;
  contentText: string;
}) {
  return hashValue(
    JSON.stringify({
      section: input.section,
      inputMethod: input.inputMethod,
      title: input.title.trim(),
      contentText: input.contentText.trim(),
    }),
  );
}

function formatSupabaseError(error: { message: string } | null, fallback: string) {
  if (!error) {
    return fallback;
  }

  return `${fallback} ${error.message}`.trim();
}

function mapUserRow(row: Record<string, unknown>): UserRow {
  return {
    id: String(row.id),
    name: String(row.name),
    email: String(row.email),
    createdAt: toDate(String(row.created_at)) ?? new Date(),
    updatedAt: toDate(String(row.updated_at)) ?? new Date(),
  };
}

function mapUploadedFileRow(row: Record<string, unknown>): UploadedFileRow {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    section: row.section as UploadedFileRow["section"],
    bucketName: String(row.bucket_name),
    originalName: String(row.original_name),
    storedName: String(row.stored_name),
    mimeType: String(row.mime_type),
    byteSize: Number(row.byte_size),
    storagePath: String(row.storage_path),
    extractedText: row.extracted_text ? String(row.extracted_text) : null,
    createdAt: toDate(String(row.created_at)) ?? new Date(),
  };
}

export function mapRawEntryRow(row: Record<string, unknown>): RawEntryRow {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    section: row.section as RawEntryRow["section"],
    inputMethod: row.input_method as RawEntryRow["inputMethod"],
    title: String(row.title),
    contentText: String(row.content_text),
    contentHash: String(row.content_hash ?? ""),
    uploadedFileId: row.uploaded_file_id ? String(row.uploaded_file_id) : null,
    metadata:
      row.metadata && typeof row.metadata === "object"
        ? (row.metadata as Record<string, unknown>)
        : {},
    lastExtractedAt:
      toDate(row.last_extracted_at ? String(row.last_extracted_at) : null),
    createdAt: toDate(String(row.created_at)) ?? new Date(),
    updatedAt: toDate(String(row.updated_at)) ?? new Date(),
  };
}

export function mapExtractionJobRow(row: Record<string, unknown>): ExtractionJobRow {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    section: row.section as ExtractionJobRow["section"],
    status: row.status as ExtractionJobRow["status"],
    model: String(row.model),
    sourceSignature: String(row.source_signature ?? ""),
    rawEntryIds: ensureStringArray(row.raw_entry_ids),
    candidateCount: Number(row.candidate_count),
    retryCount: Number(row.retry_count ?? 0),
    errorMessage: row.error_message ? String(row.error_message) : null,
    failureDetails:
      row.failure_details && typeof row.failure_details === "object"
        ? (row.failure_details as Record<string, unknown>)
        : {},
    resultSummary:
      row.result_summary && typeof row.result_summary === "object"
        ? (row.result_summary as Record<string, unknown>)
        : {},
    startedAt: toDate(row.started_at ? String(row.started_at) : null),
    completedAt: toDate(row.completed_at ? String(row.completed_at) : null),
    createdAt: toDate(String(row.created_at)) ?? new Date(),
    updatedAt: toDate(String(row.updated_at)) ?? new Date(),
  };
}

export function mapMemoryCandidateRow(row: Record<string, unknown>): MemoryCandidateRow {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    extractionJobId: String(row.extraction_job_id),
    section: row.section as MemoryCandidateRow["section"],
    status: row.status as MemoryCandidateRow["status"],
    kind: row.kind as MemoryCandidateRow["kind"],
    label: String(row.label),
    value: String(row.value),
    summary: String(row.summary),
    facts: ensureStringArray(row.facts),
    evidence: ensureEvidenceArray(row.evidence),
    confidence: Number(row.confidence),
    confidenceRationale: String(row.confidence_rationale ?? ""),
    sourceEntryId: String(row.source_entry_id),
    sourceExcerpt: String(row.source_excerpt),
    signal: String(row.signal ?? "confirmed"),
    reviewFlag: String(row.review_flag ?? "standard"),
    deduplicationKey: String(row.deduplication_key ?? ""),
    idempotencyKey: String(row.idempotency_key ?? ""),
    mergeTargetMemoryId: row.merge_target_memory_id
      ? String(row.merge_target_memory_id)
      : null,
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
      row.embedding_updated_at ? String(row.embedding_updated_at) : null,
    ),
    similaritySuggestions: Array.isArray(row.similarity_suggestions)
      ? (row.similarity_suggestions as SimilaritySuggestion[])
      : [],
    reviewedAt: toDate(row.reviewed_at ? String(row.reviewed_at) : null),
    createdAt: toDate(String(row.created_at)) ?? new Date(),
    updatedAt: toDate(String(row.updated_at)) ?? new Date(),
  };
}

export function mapApprovedMemoryRow(row: Record<string, unknown>): ApprovedMemoryRow {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    memoryCandidateId: row.memory_candidate_id
      ? String(row.memory_candidate_id)
      : null,
    section: row.section as ApprovedMemoryRow["section"],
    kind: row.kind as ApprovedMemoryRow["kind"],
    label: String(row.label),
    value: String(row.value),
    summary: String(row.summary),
    facts: ensureStringArray(row.facts),
    evidence: ensureEvidenceArray(row.evidence),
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
      row.embedding_updated_at ? String(row.embedding_updated_at) : null,
    ),
    deletedAt: toDate(row.deleted_at ? String(row.deleted_at) : null),
    createdAt: toDate(String(row.created_at)) ?? new Date(),
    updatedAt: toDate(String(row.updated_at)) ?? new Date(),
  };
}

function mapProfileSnapshotRow(row: Record<string, unknown>): ProfileSnapshotRow {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    version: Number(row.version),
    sourceSignature: String(row.source_signature),
    snapshot: ensureProfileSnapshot(row.snapshot),
    generatedFromMemoryIds: ensureStringArray(row.generated_from_memory_ids),
    isLatest: Boolean(row.is_latest),
    createdAt: toDate(String(row.created_at)) ?? new Date(),
  };
}

export function toCandidateValues(
  userId: string,
  extractionJobId: string,
  section: Section,
  sourceSignature: string,
  candidate: StructuredMemoryCandidate,
  options: {
    mergeTargetMemoryId?: string | null;
    contradictionMemoryIds?: string[];
    reviewFlag?: CandidateReviewFlag;
  } = {},
) {
  const now = new Date();
  const signal = getCandidateSignal(candidate);
  const contradictionMemoryIds = options.contradictionMemoryIds ?? [];
  return {
    id: randomUUID(),
    user_id: userId,
    extraction_job_id: extractionJobId,
    section,
    status: "pending",
    kind: candidate.kind,
    label: candidate.label,
    value: candidate.value,
    summary: candidate.value,
    facts: [candidate.value],
    evidence: candidate.evidence.map((item) => ({
      rawEntryId: item.raw_entry_id,
      snippet: item.source_excerpt,
      rationale: item.confidence_rationale,
    })),
    confidence: candidate.confidence,
    confidence_rationale: candidate.confidence_rationale,
    source_entry_id: candidate.source_entry_id,
    source_excerpt: candidate.source_excerpt,
    signal,
    review_flag:
      options.reviewFlag ??
      candidate.review_flag_hint ??
      (contradictionMemoryIds.length > 0
        ? "contradiction"
        : signal === "confirmed"
          ? "standard"
          : "uncertain"),
    deduplication_key: buildCandidateDeduplicationKey(section, candidate),
    idempotency_key: buildCandidateIdempotencyKey(
      sourceSignature,
      section,
      candidate,
    ),
    merge_target_memory_id: options.mergeTargetMemoryId ?? null,
    contradiction_memory_ids: contradictionMemoryIds,
    needs_user_confirmation:
      candidate.needs_user_confirmation || signal !== "confirmed",
    source_record_ids: unique(candidate.evidence.map((item) => item.raw_entry_id)),
    reviewed_at: null,
    created_at: toIsoString(now),
    updated_at: toIsoString(now),
  };
}

function toProfileSnapshotInput(memories: ApprovedMemoryRow[]) {
  return memories.map((memory) => ({
    id: memory.id,
    section: memory.section,
    kind: memory.kind,
    label: memory.label,
    value: memory.value,
    confidence: memory.confidence,
    confidenceRationale: memory.confidenceRationale,
    updatedAt: memory.updatedAt,
  }));
}

export async function findUserById(userId: string): Promise<UserRow | null> {
  const supabase = await getSupabaseDataClientForUser(userId);
  const { data, error } = await supabase
    .from("users")
    .select("*")
    .eq("id", userId)
    .maybeSingle();

  if (error) {
    throw new Error(formatSupabaseError(error, "Could not load the user profile."));
  }

  return data ? mapUserRow(data) : null;
}

export async function upsertUserRecord(input: {
  id: string;
  email: string;
  name: string;
  createdAt: Date;
  updatedAt: Date;
}): Promise<UserRow> {
  const supabase = await getSupabaseDataClientForUser(input.id);
  const { data, error } = await supabase
    .from("users")
    .upsert(
      {
        id: input.id,
        email: input.email,
        name: input.name,
        created_at: toIsoString(input.createdAt),
        updated_at: toIsoString(input.updatedAt),
      },
      { onConflict: "id" },
    )
    .select("*")
    .single();

  if (error || !data) {
    throw new Error(
      formatSupabaseError(error, "The signed-in user profile could not be synchronized."),
    );
  }

  return mapUserRow(data);
}

export async function createRawEntry(input: {
  userId: string;
  section: Section;
  inputMethod: InputMethod;
  title: string;
  contentText: string;
  uploadedFileId?: string | null;
  metadata?: Record<string, unknown>;
}): Promise<RawEntryRow> {
  const supabase = await getSupabaseDataClientForUser(input.userId);
  const now = new Date();

  if (input.uploadedFileId) {
    const { data: uploadedFile, error: uploadedFileError } = await supabase
      .from("uploaded_files")
      .select("id")
      .eq("id", input.uploadedFileId)
      .eq("user_id", input.userId)
      .maybeSingle();

    if (uploadedFileError) {
      throw new AppError("db_query_failed", undefined, {
        cause: uploadedFileError,
        metadata: {
          area: "raw_entries.verify_uploaded_file",
        },
      });
    }

    if (!uploadedFile) {
      throw new AppError("db_write_failed", "The uploaded file could not be linked to this account.");
    }
  }

  const { data, error } = await supabase
    .from("raw_entries")
    .insert({
      id: randomUUID(),
      user_id: input.userId,
      section: input.section,
      input_method: input.inputMethod,
      title: input.title,
      content_text: input.contentText,
      content_hash: buildEntryContentHash(input),
      uploaded_file_id: input.uploadedFileId ?? null,
      metadata: input.metadata ?? {},
      last_extracted_at: null,
      created_at: toIsoString(now),
      updated_at: toIsoString(now),
    })
    .select("*")
    .single();

  if (error || !data) {
    throw new AppError("db_write_failed", undefined, {
      cause: error ?? undefined,
      metadata: {
        area: "raw_entries.insert",
      },
    });
  }

  const entry = mapRawEntryRow(data);

  logServerInfo("raw_entry.created", {
    entry_id: entry.id,
    user_id: input.userId,
    section: input.section,
    input_method: input.inputMethod,
    uploaded_file_id: input.uploadedFileId ?? null,
    content_length: input.contentText.length,
  });

  return entry;
}

export async function saveUploadedFile(input: {
  userId: string;
  section: Section;
  bucketName: string;
  originalName: string;
  storedName: string;
  mimeType: string;
  byteSize: number;
  storagePath: string;
  extractedText: string;
}): Promise<UploadedFileRow> {
  const supabase = await getSupabaseDataClientForUser(input.userId);
  assertOwnedStoragePath(input.userId, input.storagePath);
  const { data, error } = await supabase
    .from("uploaded_files")
    .insert({
      id: randomUUID(),
      user_id: input.userId,
      section: input.section,
      bucket_name: input.bucketName,
      original_name: input.originalName,
      stored_name: input.storedName,
      mime_type: input.mimeType,
      byte_size: input.byteSize,
      storage_path: input.storagePath,
      extracted_text: input.extractedText,
      created_at: toIsoString(new Date()),
    })
    .select("*")
    .single();

  if (error || !data) {
    throw new AppError("db_write_failed", undefined, {
      cause: error ?? undefined,
      metadata: {
        area: "uploaded_files.insert",
      },
    });
  }

  const fileRecord = mapUploadedFileRow(data);

  logServerInfo("upload.file_record.created", {
    file_id: fileRecord.id,
    user_id: input.userId,
    section: input.section,
    bucket_name: input.bucketName,
    mime_type: input.mimeType,
    byte_size: input.byteSize,
  });

  return fileRecord;
}

export async function resetUserData(input: { userId: string }) {
  const supabase = await getSupabaseDataClientForUser(input.userId);
  const [
    existingEntries,
    existingCandidates,
    existingApprovedMemories,
    existingExtractionJobs,
    existingProfileSnapshots,
    existingUploads,
    existingEmbeddingJobs,
  ] = await Promise.all([
    supabase.from("raw_entries").select("id").eq("user_id", input.userId),
    supabase.from("memory_candidates").select("id").eq("user_id", input.userId),
    supabase.from("approved_memories").select("id").eq("user_id", input.userId),
    supabase.from("extraction_jobs").select("id").eq("user_id", input.userId),
    supabase.from("profile_snapshots").select("id").eq("user_id", input.userId),
    supabase.from("uploaded_files").select("id, storage_path").eq("user_id", input.userId),
    supabase.from("embedding_jobs").select("id").eq("user_id", input.userId),
  ]);

  const queryResults = [
    existingEntries,
    existingCandidates,
    existingApprovedMemories,
    existingExtractionJobs,
    existingProfileSnapshots,
    existingUploads,
    existingEmbeddingJobs,
  ];

  for (const result of queryResults) {
    if (result.error) {
      throw new Error(formatSupabaseError(result.error, "Could not prepare test-data reset."));
    }
  }

  const uploadPaths = (existingUploads.data ?? [])
    .map((row: { storage_path?: unknown } | null) =>
      row && typeof row.storage_path === "string" ? row.storage_path : null,
    )
    .filter((value: string | null): value is string => Boolean(value));

  if (uploadPaths.length > 0) {
    const admin = getSupabaseAdminClient();
    const { error: storageError } = await admin.storage
      .from(SUPABASE_UPLOAD_BUCKET)
      .remove(uploadPaths);

    if (storageError) {
      throw new Error(formatSupabaseError(storageError, "Could not delete uploaded test files."));
    }
  }

  const deleteSteps = [
    supabase.from("profile_snapshots").delete().eq("user_id", input.userId),
    supabase.from("approved_memories").delete().eq("user_id", input.userId),
    supabase.from("memory_candidates").delete().eq("user_id", input.userId),
    supabase.from("embedding_jobs").delete().eq("user_id", input.userId),
    supabase.from("extraction_jobs").delete().eq("user_id", input.userId),
    supabase.from("raw_entries").delete().eq("user_id", input.userId),
    supabase.from("uploaded_files").delete().eq("user_id", input.userId),
  ];

  for (const step of deleteSteps) {
    const { error } = await step;

    if (error) {
      throw new Error(formatSupabaseError(error, "Could not finish the test-data reset."));
    }
  }

  const summary = {
    deletedEntries: existingEntries.data?.length ?? 0,
    deletedCandidates: existingCandidates.data?.length ?? 0,
    deletedApprovedMemories: existingApprovedMemories.data?.length ?? 0,
    deletedExtractionJobs: existingExtractionJobs.data?.length ?? 0,
    deletedProfileSnapshots: existingProfileSnapshots.data?.length ?? 0,
    deletedUploads: existingUploads.data?.length ?? 0,
    deletedEmbeddingJobs: existingEmbeddingJobs.data?.length ?? 0,
    removedStorageObjects: uploadPaths.length,
  };

  logProductEvent("data_reset", {
    user_id: input.userId,
    ...summary,
  });

  return summary;
}

export async function listEntriesBySection(userId: string): Promise<RawEntryRow[]> {
  const supabase = await getSupabaseDataClientForUser(userId);
  const { data, error } = await supabase
    .from("raw_entries")
    .select("*")
    .eq("user_id", userId)
    .order("created_at", { ascending: false });

  if (error) {
    throw new Error(formatSupabaseError(error, "Could not load raw entries."));
  }

  return (data ?? []).map(mapRawEntryRow);
}

export async function listPendingCandidates(
  userId: string,
): Promise<MemoryCandidateRow[]> {
  const supabase = await getSupabaseDataClientForUser(userId);
  const { data, error } = await supabase
    .from("memory_candidates")
    .select("*")
    .eq("user_id", userId)
    .eq("status", "pending")
    .order("created_at", { ascending: false });

  if (error) {
    throw new Error(formatSupabaseError(error, "Could not load pending candidates."));
  }

  return (data ?? []).map(mapMemoryCandidateRow);
}

export async function listApprovedMemories(
  userId: string,
): Promise<ApprovedMemoryRow[]> {
  const supabase = await getSupabaseDataClientForUser(userId);
  const { data, error } = await supabase
    .from("approved_memories")
    .select("*")
    .eq("user_id", userId)
    .is("deleted_at", null)
    .order("created_at", { ascending: false });

  if (error) {
    throw new Error(formatSupabaseError(error, "Could not load approved memories."));
  }

  return (data ?? []).map(mapApprovedMemoryRow);
}

export async function listRecentExtractionJobs(
  userId: string,
  limit = 6,
): Promise<ExtractionJobRow[]> {
  const supabase = await getSupabaseDataClientForUser(userId);
  const { data, error } = await supabase
    .from("extraction_jobs")
    .select("*")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error) {
    throw new Error(formatSupabaseError(error, "Could not load extraction jobs."));
  }

  return (data ?? []).map(mapExtractionJobRow);
}

export async function processPendingExtractionJobs(input: { limit?: number } = {}) {
  const worker = await import("@/lib/data-supabase-worker");
  return worker.processPendingExtractionJobs(input);
}

export async function createExtractionJobForSection(
  userId: string,
  section: Section,
): Promise<ExtractionJobSubmissionResult> {
  const supabase = await getSupabaseDataClientForUser(userId);
  const { data: rawEntryData, error: rawEntryError } = await supabase
    .from("raw_entries")
    .select("*")
    .eq("user_id", userId)
    .eq("section", section)
    .order("created_at", { ascending: false });

  if (rawEntryError) {
    throw new AppError("db_query_failed", undefined, {
      cause: rawEntryError,
      metadata: {
        area: "extraction_jobs.load_raw_entries",
        section,
      },
    });
  }

  const entries: RawEntryRow[] = (rawEntryData ?? []).map((row: Record<string, unknown>) =>
    mapRawEntryRow(row),
  );
  const pendingEntries = entries.filter(
    (entry) => !entry.lastExtractedAt || entry.updatedAt > entry.lastExtractedAt,
  );

  if (pendingEntries.length === 0) {
    return {
      jobId: null,
      status: "completed",
      candidatesCreated: 0,
      disposition: "noop",
    };
  }

  const sourceSignature = buildSourceSignature(pendingEntries);
  const { data: existingJobData, error: existingJobError } = await supabase
    .from("extraction_jobs")
    .select("*")
    .eq("user_id", userId)
    .eq("section", section)
    .eq("source_signature", sourceSignature)
    .maybeSingle();

  if (existingJobError) {
    throw new AppError("db_query_failed", undefined, {
      cause: existingJobError,
      metadata: {
        area: "extraction_jobs.find_existing",
        section,
      },
    });
  }

  const now = new Date();
  const extractionModel = getExtractionPipelineModel();

  if (existingJobData) {
    const existingJob = mapExtractionJobRow(existingJobData);

    if (existingJob.status === "failed") {
      const { error } = await supabase
        .from("extraction_jobs")
        .update({
          status: "pending",
          model: extractionModel,
          raw_entry_ids: pendingEntries.map((entry) => entry.id),
          retry_count: existingJob.retryCount + 1,
          error_message: null,
          failure_details: {},
          result_summary: {},
          started_at: null,
          completed_at: null,
          updated_at: toIsoString(now),
        })
        .eq("id", existingJob.id);

      if (error) {
        throw new AppError("db_write_failed", undefined, {
          cause: error,
          metadata: {
            area: "extraction_jobs.requeue",
            section,
            jobId: existingJob.id,
          },
        });
      }

      logExtractionJobStatus({
        jobId: existingJob.id,
        userId,
        section,
        status: "pending",
        model: extractionModel,
        rawEntryCount: pendingEntries.length,
        retryCount: existingJob.retryCount + 1,
      });

      return {
        jobId: existingJob.id,
        status: "pending",
        candidatesCreated: 0,
        disposition: "requeued",
      };
    }

    return {
      jobId: existingJob.id,
      status: existingJob.status,
      candidatesCreated: existingJob.candidateCount,
      disposition: "existing",
    };
  }

  const jobId = randomUUID();
  const { error: createJobError } = await supabase.from("extraction_jobs").insert({
    id: jobId,
    user_id: userId,
    section,
    status: "pending",
    model: extractionModel,
    source_signature: sourceSignature,
    raw_entry_ids: pendingEntries.map((entry) => entry.id),
    candidate_count: 0,
    retry_count: 0,
    error_message: null,
    failure_details: {},
    result_summary: {},
    started_at: null,
    completed_at: null,
    created_at: toIsoString(now),
    updated_at: toIsoString(now),
  });

  if (createJobError) {
    throw new AppError("db_write_failed", undefined, {
      cause: createJobError,
      metadata: {
        area: "extraction_jobs.insert",
        section,
        jobId,
      },
    });
  }

  logExtractionJobStatus({
    jobId,
    userId,
    section,
    status: "pending",
    model: extractionModel,
    rawEntryCount: pendingEntries.length,
    retryCount: 0,
  });

  return {
    jobId,
    status: "pending",
    candidatesCreated: 0,
    disposition: "queued",
  };
}

export async function approveCandidate(input: {
  userId: string;
  candidateId: string;
  kind: StructuredMemoryCandidate["kind"];
  label: string;
  value: string;
  confidence: number;
}) {
  const supabase = await getSupabaseDataClientForUser(input.userId);
  const requestedMemoryId = randomUUID();
  const { data, error } = await supabase.rpc("uclone_approve_candidate", {
    p_candidate_id: input.candidateId,
    p_memory_id: requestedMemoryId,
    p_kind: input.kind,
    p_label: input.label,
    p_value: input.value,
    p_confidence: input.confidence,
  });

  if (error) {
    throw new Error(formatSupabaseError(error, "Could not approve the candidate."));
  }

  const row = Array.isArray(data) ? data[0] : data;

  if (!row) {
    throw new Error("Could not approve the candidate.");
  }

  const candidateId = String(row.candidate_id);
  const memoryId = String(row.memory_id);
  const section = String(row.section);
  const approvalMode = String(row.approval_mode);

  await enqueueCandidateEmbeddingJobSafely({
    userId: input.userId,
    candidateId,
  });
  await enqueueApprovedMemoryEmbeddingJobSafely({
    userId: input.userId,
    memoryId,
  });

  logProductEvent("candidate_approved", {
    user_id: input.userId,
    candidate_id: candidateId,
    section,
    kind: input.kind,
    confidence: input.confidence,
    approval_mode: approvalMode,
  });
}

export async function updatePendingCandidate(input: {
  userId: string;
  candidateId: string;
  kind: StructuredMemoryCandidate["kind"];
  label: string;
  value: string;
  confidence: number;
}) {
  const supabase = await getSupabaseDataClientForUser(input.userId);
  const now = new Date();
  const { data: candidateData, error: candidateError } = await supabase
    .from("memory_candidates")
    .select("confidence, confidence_rationale, signal, review_flag")
    .eq("id", input.candidateId)
    .eq("user_id", input.userId)
    .eq("status", "pending")
    .maybeSingle();

  if (candidateError) {
    throw new Error(formatSupabaseError(candidateError, "Could not load the candidate."));
  }

  if (!candidateData) {
    throw new Error("Candidate not found.");
  }

  const { data, error } = await supabase
    .from("memory_candidates")
    .update({
      kind: input.kind,
      label: input.label,
      value: input.value,
      summary: input.value,
      facts: toFactsFromTextarea(input.value),
      confidence: input.confidence,
      confidence_rationale:
        input.confidence === Number(candidateData.confidence)
          ? String(candidateData.confidence_rationale ?? "")
          : "Reviewer adjusted the confidence during review.",
      signal:
        input.confidence < LOW_CONFIDENCE_THRESHOLD
          ? "tentative"
          : String(candidateData.signal ?? "confirmed"),
      review_flag:
        input.confidence < LOW_CONFIDENCE_THRESHOLD
          ? "uncertain"
          : String(candidateData.review_flag ?? "standard"),
      updated_at: toIsoString(now),
    })
    .eq("id", input.candidateId)
    .eq("user_id", input.userId)
    .eq("status", "pending")
    .select("id")
    .maybeSingle();

  if (error) {
    throw new Error(formatSupabaseError(error, "Could not update the candidate."));
  }

  if (!data) {
    throw new Error("Candidate not found.");
  }

  await enqueueCandidateEmbeddingJobSafely({
    userId: input.userId,
    candidateId: input.candidateId,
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
  const supabase = await getSupabaseDataClientForUser(input.userId);
  const { data, error } = await supabase.rpc("uclone_merge_candidate_into_memory", {
    p_candidate_id: input.candidateId,
    p_target_memory_id: input.targetMemoryId,
    p_kind: input.kind,
    p_label: input.label,
    p_value: input.value,
    p_confidence: input.confidence,
  });

  if (error) {
    throw new Error(
      formatSupabaseError(error, "Could not merge the candidate into approved memory."),
    );
  }

  const row = Array.isArray(data) ? data[0] : data;

  if (!row) {
    throw new Error("Could not merge the candidate into approved memory.");
  }

  const candidateId = String(row.candidate_id);
  const targetMemoryId = String(row.target_memory_id);
  const section = String(row.section);

  await enqueueApprovedMemoryEmbeddingJobSafely({
    userId: input.userId,
    memoryId: targetMemoryId,
  });

  logProductEvent("candidate_approved", {
    user_id: input.userId,
    candidate_id: candidateId,
    target_memory_id: targetMemoryId,
    section,
    kind: input.kind,
    confidence: input.confidence,
    approval_mode: "merge",
  });
}

export async function rejectCandidate(input: { userId: string; candidateId: string }) {
  const supabase = await getSupabaseDataClientForUser(input.userId);
  const now = new Date();
  const { data, error } = await supabase
    .from("memory_candidates")
    .update({
      status: "rejected",
      reviewed_at: toIsoString(now),
      updated_at: toIsoString(now),
    })
    .eq("id", input.candidateId)
    .eq("user_id", input.userId)
    .select("id")
    .maybeSingle();

  if (error) {
    throw new Error(formatSupabaseError(error, "Could not reject the candidate."));
  }

  if (!data) {
    throw new Error("Candidate not found.");
  }
}

export async function updateApprovedMemory(input: {
  userId: string;
  memoryId: string;
  kind: StructuredMemoryCandidate["kind"];
  label: string;
  value: string;
  confidence: number;
}) {
  const supabase = await getSupabaseDataClientForUser(input.userId);
  const { data: memoryData, error: memoryError } = await supabase
    .from("approved_memories")
    .select("confidence, confidence_rationale")
    .eq("id", input.memoryId)
    .eq("user_id", input.userId)
    .is("deleted_at", null)
    .maybeSingle();

  if (memoryError) {
    throw new Error(formatSupabaseError(memoryError, "Could not load the memory."));
  }

  if (!memoryData) {
    throw new Error("Approved memory not found.");
  }

  const { data, error } = await supabase
    .from("approved_memories")
    .update({
      kind: input.kind,
      label: input.label,
      value: input.value,
      summary: input.value,
      facts: toFactsFromTextarea(input.value),
      confidence: input.confidence,
      confidence_rationale:
        input.confidence === Number(memoryData.confidence)
          ? String(memoryData.confidence_rationale ?? "")
          : "Reviewer adjusted the confidence on the approved memory.",
      updated_at: toIsoString(new Date()),
    })
    .eq("id", input.memoryId)
    .eq("user_id", input.userId)
    .is("deleted_at", null)
    .select("id")
    .maybeSingle();

  if (error) {
    throw new Error(formatSupabaseError(error, "Could not update the memory."));
  }

  if (!data) {
    throw new Error("Approved memory not found.");
  }

  await enqueueApprovedMemoryEmbeddingJobSafely({
    userId: input.userId,
    memoryId: input.memoryId,
  });
}

export async function softDeleteApprovedMemory(input: { userId: string; memoryId: string }) {
  const supabase = await getSupabaseDataClientForUser(input.userId);
  const { data: memoryData, error: memoryError } = await supabase
    .from("approved_memories")
    .select("section")
    .eq("id", input.memoryId)
    .eq("user_id", input.userId)
    .is("deleted_at", null)
    .maybeSingle();

  if (memoryError) {
    throw new Error(formatSupabaseError(memoryError, "Could not load the memory."));
  }

  if (!memoryData) {
    throw new Error("Approved memory not found.");
  }

  const deletedAt = new Date();
  const { data, error } = await supabase
    .from("approved_memories")
    .update({
      deleted_at: toIsoString(deletedAt),
      updated_at: toIsoString(deletedAt),
    })
    .eq("id", input.memoryId)
    .eq("user_id", input.userId)
    .is("deleted_at", null)
    .select("id")
    .maybeSingle();

  if (error) {
    throw new Error(formatSupabaseError(error, "Could not delete the memory."));
  }

  if (!data) {
    throw new Error("Approved memory not found.");
  }

  await refreshCandidateSimilaritySuggestionsSafely({
    userId: input.userId,
    section: memoryData.section as Section,
  });
}

export async function getOrCreateLatestProfileSnapshot(
  userId: string,
): Promise<ProfileSnapshotRow> {
  const supabase = await getSupabaseDataClientForUser(userId);
  const memories = await listApprovedMemories(userId);
  const profileInput = toProfileSnapshotInput(memories);
  const sourceSignature = buildProfileSignature(profileInput);

  const { data: latestSnapshotData, error: latestSnapshotError } = await supabase
    .from("profile_snapshots")
    .select("*")
    .eq("user_id", userId)
    .eq("is_latest", true)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (latestSnapshotError) {
    throw new Error(
      formatSupabaseError(latestSnapshotError, "Could not load the latest profile snapshot."),
    );
  }

  const latestSnapshot = latestSnapshotData
    ? mapProfileSnapshotRow(latestSnapshotData)
    : null;

  if (latestSnapshot?.sourceSignature === sourceSignature) {
    return latestSnapshot;
  }

  const profile = await buildProfileSnapshot(profileInput);
  const snapshotId = randomUUID();
  const { data, error } = await supabase.rpc("uclone_create_profile_snapshot", {
    p_snapshot_id: snapshotId,
    p_source_signature: profile.sourceSignature,
    p_snapshot: profile,
    p_generated_from_memory_ids: memories.map((memory) => memory.id),
  });

  if (error) {
    throw new Error(formatSupabaseError(error, "Could not save the profile snapshot."));
  }

  const row = Array.isArray(data) ? data[0] : data;

  if (!row) {
    throw new Error("Could not save the profile snapshot.");
  }

  return mapProfileSnapshotRow(row);
}
