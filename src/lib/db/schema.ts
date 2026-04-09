import {
  boolean,
  integer,
  jsonb,
  pgTable,
  real,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

import type {
  CandidateStatus,
  ExtractionKind,
  InputMethod,
  Section,
} from "@/lib/constants";
import type { ProfileSnapshot } from "@/lib/schemas";

export const users = pgTable("users", {
  id: uuid("id").primaryKey().notNull(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const uploadedFiles = pgTable("uploaded_files", {
  id: uuid("id").primaryKey().notNull(),
  userId: uuid("user_id").notNull(),
  section: text("section").$type<Section>().notNull(),
  originalName: text("original_name").notNull(),
  storedName: text("stored_name").notNull(),
  mimeType: text("mime_type").notNull(),
  byteSize: integer("byte_size").notNull(),
  storagePath: text("storage_path").notNull(),
  extractedText: text("extracted_text"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const rawEntries = pgTable("raw_entries", {
  id: uuid("id").primaryKey().notNull(),
  userId: uuid("user_id").notNull(),
  section: text("section").$type<Section>().notNull(),
  inputMethod: text("input_method").$type<InputMethod>().notNull(),
  title: text("title").notNull(),
  contentText: text("content_text").notNull(),
  uploadedFileId: uuid("uploaded_file_id"),
  metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
  lastExtractedAt: timestamp("last_extracted_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const extractionJobs = pgTable("extraction_jobs", {
  id: uuid("id").primaryKey().notNull(),
  userId: uuid("user_id").notNull(),
  section: text("section").$type<Section>().notNull(),
  status: text("status").notNull(),
  model: text("model").notNull(),
  rawEntryIds: jsonb("raw_entry_ids").$type<string[]>().notNull().default([]),
  candidateCount: integer("candidate_count").notNull().default(0),
  errorMessage: text("error_message"),
  resultSummary: jsonb("result_summary").$type<Record<string, unknown>>().notNull().default({}),
  startedAt: timestamp("started_at", { withTimezone: true }),
  completedAt: timestamp("completed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const memoryCandidates = pgTable("memory_candidates", {
  id: uuid("id").primaryKey().notNull(),
  userId: uuid("user_id").notNull(),
  extractionJobId: uuid("extraction_job_id").notNull(),
  section: text("section").$type<Section>().notNull(),
  status: text("status").$type<CandidateStatus>().notNull(),
  kind: text("kind").$type<ExtractionKind>().notNull(),
  label: text("label").notNull(),
  value: text("value").notNull(),
  summary: text("summary").notNull(),
  facts: jsonb("facts").$type<string[]>().notNull().default([]),
  evidence: jsonb("evidence").$type<Array<Record<string, string>>>().notNull().default([]),
  confidence: real("confidence").notNull(),
  sourceEntryId: uuid("source_entry_id").notNull(),
  sourceExcerpt: text("source_excerpt").notNull(),
  needsUserConfirmation: boolean("needs_user_confirmation").notNull().default(true),
  sourceRecordIds: jsonb("source_record_ids").$type<string[]>().notNull().default([]),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const approvedMemories = pgTable("approved_memories", {
  id: uuid("id").primaryKey().notNull(),
  userId: uuid("user_id").notNull(),
  memoryCandidateId: uuid("memory_candidate_id"),
  section: text("section").$type<Section>().notNull(),
  kind: text("kind").$type<ExtractionKind>().notNull(),
  label: text("label").notNull(),
  value: text("value").notNull(),
  summary: text("summary").notNull(),
  facts: jsonb("facts").$type<string[]>().notNull().default([]),
  evidence: jsonb("evidence").$type<Array<Record<string, string>>>().notNull().default([]),
  confidence: real("confidence").notNull(),
  sourceEntryId: uuid("source_entry_id").notNull(),
  sourceExcerpt: text("source_excerpt").notNull(),
  needsUserConfirmation: boolean("needs_user_confirmation").notNull().default(false),
  sourceRecordIds: jsonb("source_record_ids").$type<string[]>().notNull().default([]),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const profileSnapshots = pgTable("profile_snapshots", {
  id: uuid("id").primaryKey().notNull(),
  userId: uuid("user_id").notNull(),
  version: integer("version").notNull(),
  sourceSignature: text("source_signature").notNull(),
  snapshot: jsonb("snapshot").$type<ProfileSnapshot>().notNull(),
  generatedFromMemoryIds: jsonb("generated_from_memory_ids").$type<string[]>().notNull().default([]),
  isLatest: boolean("is_latest").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const schema = {
  users,
  uploadedFiles,
  rawEntries,
  extractionJobs,
  memoryCandidates,
  approvedMemories,
  profileSnapshots,
};

export type UserRow = typeof users.$inferSelect;
export type RawEntryRow = typeof rawEntries.$inferSelect;
export type UploadedFileRow = typeof uploadedFiles.$inferSelect;
export type MemoryCandidateRow = typeof memoryCandidates.$inferSelect;
export type ApprovedMemoryRow = typeof approvedMemories.$inferSelect;
export type ProfileSnapshotRow = typeof profileSnapshots.$inferSelect;
