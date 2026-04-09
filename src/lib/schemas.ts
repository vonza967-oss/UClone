import { z } from "zod";

import {
  CANDIDATE_STATUS_OPTIONS,
  EXTRACTION_KIND_OPTIONS,
  INPUT_METHOD_OPTIONS,
  SECTION_OPTIONS,
} from "@/lib/constants";

export const SectionSchema = z.enum(SECTION_OPTIONS);
export const InputMethodSchema = z.enum(INPUT_METHOD_OPTIONS);
export const CandidateStatusSchema = z.enum(CANDIDATE_STATUS_OPTIONS);
export const ExtractionKindSchema = z.enum(EXTRACTION_KIND_OPTIONS);

export const UserRegistrationSchema = z.object({
  name: z.string().trim().min(2).max(80),
  email: z.email().trim().toLowerCase(),
  password: z.string().min(8).max(128),
});

export const UserSignInSchema = z.object({
  email: z.email().trim().toLowerCase(),
  password: z.string().min(8).max(128),
});

export const RawEntryTextFormSchema = z.object({
  section: SectionSchema,
  title: z.string().trim().min(2).max(120),
  inputMethod: z.enum(["write", "paste"]),
  content: z.string().trim().min(10).max(12_000),
});

export const RawEntryUploadFormSchema = z.object({
  section: SectionSchema,
  title: z.string().trim().min(2).max(120),
});

export const StructuredMemoryCandidateSchema = z.object({
  kind: ExtractionKindSchema,
  label: z.string().trim().min(2).max(120),
  value: z.string().trim().min(1).max(800),
  confidence: z.number().min(0).max(1),
  source_entry_id: z.string().uuid(),
  source_excerpt: z.string().trim().min(1).max(500),
  needs_user_confirmation: z.boolean(),
});

export const ExtractionOutputSchema = z.object({
  section: SectionSchema,
  candidates: z.array(StructuredMemoryCandidateSchema).max(24),
});

export const CandidateReviewSchema = z.object({
  candidateId: z.string().uuid(),
  kind: ExtractionKindSchema,
  label: z.string().trim().min(2).max(120),
  value: z.string().trim().min(1).max(800),
  confidence: z.number().min(0).max(1),
});

export const CandidateMergeSchema = CandidateReviewSchema.extend({
  targetMemoryId: z.string().uuid(),
});

export const ApprovedMemoryUpdateSchema = z.object({
  memoryId: z.string().uuid(),
  kind: ExtractionKindSchema,
  label: z.string().trim().min(2).max(120),
  value: z.string().trim().min(1).max(800),
  confidence: z.number().min(0).max(1),
});

export const ProfileSectionSummarySchema = z.object({
  section: SectionSchema,
  narrative: z.string().trim().min(1),
  highlights: z.array(z.string().trim().min(1)).max(6),
});

export const ProfileSnapshotContentSchema = z.object({
  headline: z.string().trim().min(1),
  totalApprovedMemories: z.number().int().nonnegative(),
  sectionSummaries: z.array(ProfileSectionSummarySchema),
  spotlight: z.array(z.string().trim().min(1)).max(6),
});

export const ProfileSnapshotSchema = ProfileSnapshotContentSchema.extend({
  sourceSignature: z.string().trim().min(1),
});

export type StructuredMemoryCandidate = z.infer<typeof StructuredMemoryCandidateSchema>;
export type ExtractionOutput = z.infer<typeof ExtractionOutputSchema>;
export type ProfileSnapshot = z.infer<typeof ProfileSnapshotSchema>;
