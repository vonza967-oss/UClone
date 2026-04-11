import {
  boolean,
  index,
  integer,
  jsonb,
  pgSchema,
  pgTable,
  real,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  vector,
} from "drizzle-orm/pg-core";

import type {
  CandidateStatus,
  ExtractionKind,
  ExtractionStatus,
  InputMethod,
  Section,
} from "@/lib/constants";
import type {
  EmbeddingJobStatus,
  EmbeddingRecordType,
  EmbeddingStatus,
  SimilaritySuggestion,
} from "@/lib/embeddings/types";
import { TEXT_EMBEDDING_DIMENSIONS } from "@/lib/embeddings/types";
import type { ProfileSnapshot } from "@/lib/schemas";

const authSchema = pgSchema("auth");
export const authUsers = authSchema.table("users", {
  id: uuid("id").primaryKey().notNull(),
});

export const users = pgTable("users", {
  id: uuid("id").primaryKey().notNull().references(() => authUsers.id, {
    onDelete: "cascade",
  }),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const uploadedFiles = pgTable(
  "uploaded_files",
  {
    id: uuid("id").primaryKey().notNull(),
    userId: uuid("user_id").notNull().references(() => users.id, {
      onDelete: "cascade",
    }),
    section: text("section").$type<Section>().notNull(),
    bucketName: text("bucket_name").notNull(),
    originalName: text("original_name").notNull(),
    storedName: text("stored_name").notNull(),
    mimeType: text("mime_type").notNull(),
    byteSize: integer("byte_size").notNull(),
    storagePath: text("storage_path").notNull(),
    extractedText: text("extracted_text"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("uploaded_files_user_section_idx").on(
      table.userId,
      table.section,
      table.createdAt,
    ),
  ],
);

export const rawEntries = pgTable(
  "raw_entries",
  {
    id: uuid("id").primaryKey().notNull(),
    userId: uuid("user_id").notNull().references(() => users.id, {
      onDelete: "cascade",
    }),
    section: text("section").$type<Section>().notNull(),
    inputMethod: text("input_method").$type<InputMethod>().notNull(),
    title: text("title").notNull(),
    contentText: text("content_text").notNull(),
    contentHash: text("content_hash").notNull(),
    uploadedFileId: uuid("uploaded_file_id").references(() => uploadedFiles.id, {
      onDelete: "set null",
    }),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
    lastExtractedAt: timestamp("last_extracted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("raw_entries_user_section_idx").on(
      table.userId,
      table.section,
      table.createdAt,
    ),
    index("raw_entries_user_content_hash_idx").on(table.userId, table.contentHash),
  ],
);

export const extractionJobs = pgTable(
  "extraction_jobs",
  {
    id: uuid("id").primaryKey().notNull(),
    userId: uuid("user_id").notNull().references(() => users.id, {
      onDelete: "cascade",
    }),
    section: text("section").$type<Section>().notNull(),
    status: text("status").$type<ExtractionStatus>().notNull(),
    model: text("model").notNull(),
    sourceSignature: text("source_signature").notNull(),
    rawEntryIds: jsonb("raw_entry_ids").$type<string[]>().notNull().default([]),
    candidateCount: integer("candidate_count").notNull().default(0),
    retryCount: integer("retry_count").notNull().default(0),
    errorMessage: text("error_message"),
    failureDetails: jsonb("failure_details").$type<Record<string, unknown>>().notNull().default({}),
    resultSummary: jsonb("result_summary").$type<Record<string, unknown>>().notNull().default({}),
    startedAt: timestamp("started_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("extraction_jobs_user_created_idx").on(table.userId, table.createdAt),
    index("extraction_jobs_status_updated_idx").on(
      table.status,
      table.updatedAt,
      table.createdAt,
    ),
    index("extraction_jobs_user_section_status_idx").on(
      table.userId,
      table.section,
      table.status,
      table.createdAt,
    ),
    uniqueIndex("extraction_jobs_user_section_signature_idx").on(
      table.userId,
      table.section,
      table.sourceSignature,
    ),
  ],
);

export const memoryCandidates = pgTable(
  "memory_candidates",
  {
    id: uuid("id").primaryKey().notNull(),
    userId: uuid("user_id").notNull().references(() => users.id, {
      onDelete: "cascade",
    }),
    extractionJobId: uuid("extraction_job_id").notNull().references(() => extractionJobs.id, {
      onDelete: "cascade",
    }),
    section: text("section").$type<Section>().notNull(),
    status: text("status").$type<CandidateStatus>().notNull(),
    kind: text("kind").$type<ExtractionKind>().notNull(),
    label: text("label").notNull(),
    value: text("value").notNull(),
    summary: text("summary").notNull(),
    facts: jsonb("facts").$type<string[]>().notNull().default([]),
    evidence: jsonb("evidence").$type<Array<Record<string, string>>>().notNull().default([]),
    confidence: real("confidence").notNull(),
    confidenceRationale: text("confidence_rationale").notNull(),
    sourceEntryId: uuid("source_entry_id").notNull().references(() => rawEntries.id, {
      onDelete: "cascade",
    }),
    sourceExcerpt: text("source_excerpt").notNull(),
    signal: text("signal").notNull().default("confirmed"),
    reviewFlag: text("review_flag").notNull().default("standard"),
    deduplicationKey: text("deduplication_key").notNull(),
    idempotencyKey: text("idempotency_key").notNull(),
    mergeTargetMemoryId: uuid("merge_target_memory_id"),
    contradictionMemoryIds: jsonb("contradiction_memory_ids").$type<string[]>().notNull().default([]),
    needsUserConfirmation: boolean("needs_user_confirmation").notNull().default(true),
    sourceRecordIds: jsonb("source_record_ids").$type<string[]>().notNull().default([]),
    normalizedText: text("normalized_text").notNull().default(""),
    normalizedTextHash: text("normalized_text_hash").notNull().default(""),
    normalizedTextEmbedding: vector("normalized_text_embedding", {
      dimensions: TEXT_EMBEDDING_DIMENSIONS,
    }),
    embeddingStatus: text("embedding_status").$type<EmbeddingStatus>().notNull().default("not_requested"),
    embeddingErrorMessage: text("embedding_error_message"),
    embeddingUpdatedAt: timestamp("embedding_updated_at", { withTimezone: true }),
    similaritySuggestions: jsonb("similarity_suggestions").$type<SimilaritySuggestion[]>().notNull().default([]),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("memory_candidates_user_status_idx").on(
      table.userId,
      table.status,
      table.createdAt,
    ),
    index("memory_candidates_user_section_status_idx").on(
      table.userId,
      table.section,
      table.status,
      table.createdAt,
    ),
    index("memory_candidates_user_source_entry_idx").on(
      table.userId,
      table.sourceEntryId,
      table.createdAt,
    ),
    uniqueIndex("memory_candidates_user_section_idempotency_idx").on(
      table.userId,
      table.section,
      table.idempotencyKey,
    ),
  ],
);

export const approvedMemories = pgTable(
  "approved_memories",
  {
    id: uuid("id").primaryKey().notNull(),
    userId: uuid("user_id").notNull().references(() => users.id, {
      onDelete: "cascade",
    }),
    memoryCandidateId: uuid("memory_candidate_id").references(() => memoryCandidates.id, {
      onDelete: "set null",
    }),
    section: text("section").$type<Section>().notNull(),
    kind: text("kind").$type<ExtractionKind>().notNull(),
    label: text("label").notNull(),
    value: text("value").notNull(),
    summary: text("summary").notNull(),
    facts: jsonb("facts").$type<string[]>().notNull().default([]),
    evidence: jsonb("evidence").$type<Array<Record<string, string>>>().notNull().default([]),
    confidence: real("confidence").notNull(),
    confidenceRationale: text("confidence_rationale").notNull(),
    sourceEntryId: uuid("source_entry_id").notNull().references(() => rawEntries.id, {
      onDelete: "cascade",
    }),
    sourceExcerpt: text("source_excerpt").notNull(),
    needsUserConfirmation: boolean("needs_user_confirmation").notNull().default(false),
    sourceRecordIds: jsonb("source_record_ids").$type<string[]>().notNull().default([]),
    normalizedText: text("normalized_text").notNull().default(""),
    normalizedTextHash: text("normalized_text_hash").notNull().default(""),
    normalizedTextEmbedding: vector("normalized_text_embedding", {
      dimensions: TEXT_EMBEDDING_DIMENSIONS,
    }),
    embeddingStatus: text("embedding_status").$type<EmbeddingStatus>().notNull().default("not_requested"),
    embeddingErrorMessage: text("embedding_error_message"),
    embeddingUpdatedAt: timestamp("embedding_updated_at", { withTimezone: true }),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("approved_memories_user_section_idx").on(
      table.userId,
      table.section,
      table.createdAt,
    ),
    index("approved_memories_user_source_entry_idx").on(
      table.userId,
      table.sourceEntryId,
      table.createdAt,
    ),
  ],
);

export const embeddingJobs = pgTable(
  "embedding_jobs",
  {
    id: uuid("id").primaryKey().notNull(),
    userId: uuid("user_id").notNull().references(() => users.id, {
      onDelete: "cascade",
    }),
    recordType: text("record_type").$type<EmbeddingRecordType>().notNull(),
    recordId: uuid("record_id").notNull(),
    section: text("section").$type<Section>().notNull(),
    status: text("status").$type<EmbeddingJobStatus>().notNull().default("pending"),
    model: text("model").notNull(),
    normalizedText: text("normalized_text").notNull(),
    normalizedTextHash: text("normalized_text_hash").notNull(),
    retryCount: integer("retry_count").notNull().default(0),
    availableAt: timestamp("available_at", { withTimezone: true }).notNull().defaultNow(),
    lastAttemptedAt: timestamp("last_attempted_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    errorMessage: text("error_message"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("embedding_jobs_user_status_available_idx").on(
      table.userId,
      table.status,
      table.availableAt,
    ),
    index("embedding_jobs_user_section_status_idx").on(
      table.userId,
      table.section,
      table.status,
      table.availableAt,
    ),
    uniqueIndex("embedding_jobs_record_idx").on(table.recordType, table.recordId),
  ],
);

export const profileSnapshots = pgTable(
  "profile_snapshots",
  {
    id: uuid("id").primaryKey().notNull(),
    userId: uuid("user_id").notNull().references(() => users.id, {
      onDelete: "cascade",
    }),
    version: integer("version").notNull(),
    sourceSignature: text("source_signature").notNull(),
    snapshot: jsonb("snapshot").$type<ProfileSnapshot>().notNull(),
    generatedFromMemoryIds: jsonb("generated_from_memory_ids").$type<string[]>().notNull().default([]),
    isLatest: boolean("is_latest").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("profile_snapshots_user_latest_idx").on(
      table.userId,
      table.isLatest,
      table.createdAt,
    ),
  ],
);

export const schema = {
  users,
  uploadedFiles,
  rawEntries,
  extractionJobs,
  memoryCandidates,
  approvedMemories,
  embeddingJobs,
  profileSnapshots,
};

export type UserRow = typeof users.$inferSelect;
export type RawEntryRow = typeof rawEntries.$inferSelect;
export type UploadedFileRow = typeof uploadedFiles.$inferSelect;
export type ExtractionJobRow = typeof extractionJobs.$inferSelect;
export type MemoryCandidateRow = typeof memoryCandidates.$inferSelect;
export type ApprovedMemoryRow = typeof approvedMemories.$inferSelect;
export type EmbeddingJobRow = typeof embeddingJobs.$inferSelect;
export type ProfileSnapshotRow = typeof profileSnapshots.$inferSelect;
