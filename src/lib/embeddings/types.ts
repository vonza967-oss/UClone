import type { Section } from "@/lib/constants";

export const OPENAI_EMBEDDING_MODEL = "text-embedding-3-small";
export const TEXT_EMBEDDING_DIMENSIONS = 1536;
export const EMBEDDING_BATCH_SIZE = 4;
export const EMBEDDING_MAX_RETRIES = 5;
export const EMBEDDING_MAX_JOBS_PER_RUN = 4;
export const MERGE_SUGGESTION_SIMILARITY_THRESHOLD = 0.5;
export const NEAR_DUPLICATE_SIMILARITY_THRESHOLD = 0.65;

export const EMBEDDING_STATUS_OPTIONS = [
  "not_requested",
  "pending",
  "processing",
  "completed",
  "failed",
] as const;

export type EmbeddingStatus = (typeof EMBEDDING_STATUS_OPTIONS)[number];

export const EMBEDDING_JOB_STATUS_OPTIONS = [
  "pending",
  "processing",
  "completed",
  "failed",
] as const;

export type EmbeddingJobStatus = (typeof EMBEDDING_JOB_STATUS_OPTIONS)[number];

export const EMBEDDING_RECORD_TYPE_OPTIONS = [
  "memory_candidate",
  "approved_memory",
] as const;

export type EmbeddingRecordType = (typeof EMBEDDING_RECORD_TYPE_OPTIONS)[number];

export const SIMILARITY_SUGGESTION_TARGET_TYPE_OPTIONS = [
  "approved_memory",
  "memory_candidate",
] as const;

export type SimilaritySuggestionTargetType =
  (typeof SIMILARITY_SUGGESTION_TARGET_TYPE_OPTIONS)[number];

export type SimilaritySuggestion = {
  targetId: string;
  targetType: SimilaritySuggestionTargetType;
  section: Section;
  similarityScore: number;
  sharedSourceRecordIds: string[];
};
