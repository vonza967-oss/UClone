import { z } from "zod";

import type { Section } from "@/lib/constants";
import type { StructuredMemoryCandidate } from "@/lib/schemas";
import { StructuredMemoryCandidateSchema } from "@/lib/schemas";

const SECTION_KIND_MAP = {
  identity: ["fact", "event", "habit", "uncertainty"],
  values: ["value", "boundary", "preference", "habit", "uncertainty"],
  communication: ["tone_pattern", "boundary", "preference", "habit", "uncertainty"],
  preferences: ["preference", "boundary", "habit", "fact", "uncertainty"],
  goals: ["goal", "project", "event", "fact", "uncertainty"],
  people: ["person", "relationship", "fact", "event", "uncertainty"],
  "work-study": ["fact", "project", "goal", "habit", "event", "uncertainty"],
  timeline: ["event", "fact", "project", "uncertainty"],
  vault: ["fact", "preference", "value", "boundary", "event", "uncertainty"],
} as const satisfies Record<Section, readonly string[]>;

export const SECTION_EXTRACTION_GUIDANCE: Record<Section, string> = {
  identity:
    "Capture stable biographical anchors, identity markers, locations, and enduring self-description. Avoid turning goals or preferences into identity facts.",
  values:
    "Capture values, principles, boundaries, and decision criteria. Prefer explicit beliefs and stated non-negotiables over weak interpretation.",
  communication:
    "Capture communication preferences, tone expectations, feedback style, cadence, and conversational boundaries.",
  preferences:
    "Capture likes, dislikes, defaults, routines, and quality-of-life preferences. Keep each memory narrow and concrete.",
  goals:
    "Capture active goals, projects, milestones, and desired outcomes. Separate current work from speculative hopes.",
  people:
    "Capture named people, roles, relationships, and social context that the user explicitly ties to their life or work.",
  "work-study":
    "Capture work roles, study context, responsibilities, expertise, projects, and operating constraints. Keep titles and scope specific.",
  timeline:
    "Capture dated events, transitions, periods, and milestones. Prefer anchored time references when available.",
  vault:
    "Capture sensitive reference material carefully, only when it is explicit and reviewable. Favor exact facts over broad interpretation.",
};

export function getSectionKindOptions(section: Section) {
  return SECTION_KIND_MAP[section] as readonly StructuredMemoryCandidate["kind"][];
}

function createSectionCandidateSchema(section: Section) {
  const allowedKinds = getSectionKindOptions(section);
  return StructuredMemoryCandidateSchema.safeExtend({
    kind: z.enum([...allowedKinds] as [StructuredMemoryCandidate["kind"], ...StructuredMemoryCandidate["kind"][]]),
  }).strict();
}

function createSectionExtractionOutputSchema(section: Section, maxCandidates: number) {
  return z
    .object({
      section: z.literal(section),
      candidates: z.array(createSectionCandidateSchema(section)).max(maxCandidates),
    })
    .strict();
}

function createSectionOpenQuestionsSchema(section: Section) {
  return z
    .object({
      section: z.literal(section),
      candidates: z
        .array(
          StructuredMemoryCandidateSchema.safeExtend({
            kind: z.literal("uncertainty"),
            signal: z.literal("open_question"),
          }).strict(),
        )
        .max(6),
    })
    .strict();
}

export const SECTION_EXTRACTION_OUTPUT_SCHEMAS = {
  identity: createSectionExtractionOutputSchema("identity", 10),
  values: createSectionExtractionOutputSchema("values", 10),
  communication: createSectionExtractionOutputSchema("communication", 10),
  preferences: createSectionExtractionOutputSchema("preferences", 10),
  goals: createSectionExtractionOutputSchema("goals", 10),
  people: createSectionExtractionOutputSchema("people", 10),
  "work-study": createSectionExtractionOutputSchema("work-study", 10),
  timeline: createSectionExtractionOutputSchema("timeline", 10),
  vault: createSectionExtractionOutputSchema("vault", 10),
} as const satisfies Record<Section, z.ZodTypeAny>;

export const SECTION_CONSOLIDATION_OUTPUT_SCHEMAS = {
  identity: createSectionExtractionOutputSchema("identity", 16),
  values: createSectionExtractionOutputSchema("values", 16),
  communication: createSectionExtractionOutputSchema("communication", 16),
  preferences: createSectionExtractionOutputSchema("preferences", 16),
  goals: createSectionExtractionOutputSchema("goals", 16),
  people: createSectionExtractionOutputSchema("people", 16),
  "work-study": createSectionExtractionOutputSchema("work-study", 16),
  timeline: createSectionExtractionOutputSchema("timeline", 16),
  vault: createSectionExtractionOutputSchema("vault", 16),
} as const satisfies Record<Section, z.ZodTypeAny>;

export const SECTION_OPEN_QUESTION_OUTPUT_SCHEMAS = {
  identity: createSectionOpenQuestionsSchema("identity"),
  values: createSectionOpenQuestionsSchema("values"),
  communication: createSectionOpenQuestionsSchema("communication"),
  preferences: createSectionOpenQuestionsSchema("preferences"),
  goals: createSectionOpenQuestionsSchema("goals"),
  people: createSectionOpenQuestionsSchema("people"),
  "work-study": createSectionOpenQuestionsSchema("work-study"),
  timeline: createSectionOpenQuestionsSchema("timeline"),
  vault: createSectionOpenQuestionsSchema("vault"),
} as const satisfies Record<Section, z.ZodTypeAny>;

export function getSectionExtractionOutputSchema(section: Section) {
  return SECTION_EXTRACTION_OUTPUT_SCHEMAS[section];
}

export function getSectionConsolidationOutputSchema(section: Section) {
  return SECTION_CONSOLIDATION_OUTPUT_SCHEMAS[section];
}

export function getSectionOpenQuestionOutputSchema(section: Section) {
  return SECTION_OPEN_QUESTION_OUTPUT_SCHEMAS[section];
}
