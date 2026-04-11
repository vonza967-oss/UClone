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
export const CandidateSignalSchema = z.enum([
  "confirmed",
  "tentative",
  "open_question",
]);
export const CandidateReviewFlagHintSchema = z.enum([
  "standard",
  "duplicate",
  "contradiction",
  "uncertain",
]);

export const UserRegistrationSchema = z.object({
  name: z.string().trim().min(2).max(80),
  email: z.email().trim().toLowerCase(),
  password: z.string().min(8).max(128),
  emailRedirectTo: z.url().optional(),
  captchaToken: z.string().trim().min(1).max(4096).optional(),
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

export const CandidateEvidenceSchema = z
  .object({
    raw_entry_id: z.string().uuid(),
    source_excerpt: z.string().trim().min(1).max(500),
    confidence_rationale: z.string().trim().min(12).max(320),
  })
  .strict();

export const StructuredMemoryCandidateSchema = z
  .object({
    kind: ExtractionKindSchema,
    label: z.string().trim().min(2).max(120),
    value: z.string().trim().min(1).max(800),
    confidence: z.number().min(0).max(1),
    confidence_rationale: z.string().trim().min(12).max(320),
    source_entry_id: z.string().uuid(),
    source_excerpt: z.string().trim().min(1).max(500),
    evidence: z.array(CandidateEvidenceSchema).min(1).max(6),
    needs_user_confirmation: z.boolean(),
    signal: CandidateSignalSchema.default("confirmed"),
    review_flag_hint: CandidateReviewFlagHintSchema,
  })
  .strict()
  .superRefine((candidate, ctx) => {
    const hasPrimaryEvidence = candidate.evidence.some(
      (item) =>
        item.raw_entry_id === candidate.source_entry_id &&
        item.source_excerpt === candidate.source_excerpt,
    );

    if (!hasPrimaryEvidence) {
      ctx.addIssue({
        code: "custom",
        message:
          "evidence must include an item that matches source_entry_id and source_excerpt.",
        path: ["evidence"],
      });
    }

    if (candidate.signal === "open_question" && candidate.kind !== "uncertainty") {
      ctx.addIssue({
        code: "custom",
        message: "Open-question candidates must use kind=uncertainty.",
        path: ["kind"],
      });
    }
  });

export const ExtractionOutputSchema = z
  .object({
    section: SectionSchema,
    candidates: z.array(StructuredMemoryCandidateSchema).max(24),
  })
  .strict();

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

export const ResetUserDataSchema = z.object({
  confirmation: z.string().trim().min(1).max(32),
});

export const ProfileSectionSummarySchema = z.object({
  section: SectionSchema,
  narrative: z.string().trim().min(1),
  highlights: z.array(z.string().trim().min(1)).max(6),
});

export const ProfileSnapshotContentSchema = z.object({
  headline: z.string().trim().min(1),
  totalApprovedMemories: z.number().int().nonnegative(),
  confirmedCount: z.number().int().nonnegative(),
  unresolvedCount: z.number().int().nonnegative(),
  contradictionAlerts: z.array(z.string().trim().min(1)).max(8),
  sectionSummaries: z.array(ProfileSectionSummarySchema),
  spotlight: z.array(z.string().trim().min(1)).max(6),
  confirmedKnowledge: z.array(z.string().trim().min(1)).max(8),
  unresolvedGaps: z.array(z.string().trim().min(1)).max(8),
});

export const ProfileSnapshotSchema = ProfileSnapshotContentSchema.extend({
  sourceSignature: z.string().trim().min(1),
});

export type StructuredMemoryCandidate = z.infer<typeof StructuredMemoryCandidateSchema>;
export type ExtractionOutput = z.infer<typeof ExtractionOutputSchema>;
export type ProfileSnapshot = z.infer<typeof ProfileSnapshotSchema>;
