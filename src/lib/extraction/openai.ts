import type { Section } from "@/lib/constants";
import {
  getSectionConsolidationOutputSchema,
  getSectionExtractionOutputSchema,
  getSectionKindOptions,
  getSectionOpenQuestionOutputSchema,
  SECTION_EXTRACTION_GUIDANCE,
} from "@/lib/extraction/contracts";
import {
  combineExtractionPasses,
  consolidateCandidatesLocally,
  extractCandidatesLocally,
  generateOpenQuestionsLocally,
  type ExtractionEntry,
} from "@/lib/extraction/local-pipeline";
import { getOpenAIModel, parseStructuredResponse } from "@/lib/openai/service";
import type { ExtractionOutput } from "@/lib/schemas";

function buildEntryPrompt(entry: ExtractionEntry) {
  return [
    `Raw entry id: ${entry.id}`,
    `Title: ${entry.title}`,
    `Input method: ${entry.inputMethod}`,
    "Content:",
    entry.contentText,
  ].join("\n");
}

function buildSectionPrompt(section: Section) {
  return [
    `Section: ${section}`,
    `Allowed kinds: ${getSectionKindOptions(section).join(", ")}`,
    `Section guidance: ${SECTION_EXTRACTION_GUIDANCE[section]}`,
  ].join("\n");
}

async function extractPerEntryCandidates(section: Section, entry: ExtractionEntry) {
  return parseStructuredResponse({
    model: getOpenAIModel(),
    schema: getSectionExtractionOutputSchema(section),
    schemaName: `uclone_${section.replace(/-/g, "_")}_per_entry_extraction`,
    input: [
      {
        role: "system",
        content:
          "You extract high-recall memory candidates from one raw entry for a self-modeling app. Return only grounded candidates. Every candidate must include confidence_rationale, source_entry_id, source_excerpt, an evidence array that contains the same primary excerpt, and review_flag_hint. Use review_flag_hint=standard unless duplicate, contradiction, or uncertainty is clearly better supported. Use concise labels. Do not merge multiple distinct memories into one candidate. Never auto-approve anything.",
      },
      {
        role: "user",
        content: `${buildSectionPrompt(section)}\n\n${buildEntryPrompt(entry)}`,
      },
    ],
  });
}

async function consolidateCandidatesWithOpenAI(input: {
  section: Section;
  entries: ExtractionEntry[];
  candidates: ExtractionOutput["candidates"];
}) {
  return parseStructuredResponse({
    model: getOpenAIModel(),
    schema: getSectionConsolidationOutputSchema(input.section),
    schemaName: `uclone_${input.section.replace(/-/g, "_")}_candidate_consolidation`,
    input: [
      {
        role: "system",
        content:
          "You consolidate extracted memory candidates for a self-modeling app. Join duplicates, keep the clearest label, preserve all supporting evidence, and set review_flag_hint=contradiction when similar labels carry materially conflicting claims. Keep open questions out of this pass unless the candidate itself is already uncertainty. Do not invent evidence.",
      },
      {
        role: "user",
        content: JSON.stringify({
          section: input.section,
          section_guidance: SECTION_EXTRACTION_GUIDANCE[input.section],
          entries: input.entries.map((entry) => ({
            id: entry.id,
            title: entry.title,
            input_method: entry.inputMethod,
          })),
          extracted_candidates: input.candidates,
        }),
      },
    ],
  });
}

async function generateOpenQuestionsWithOpenAI(input: {
  section: Section;
  entries: ExtractionEntry[];
  consolidated: ExtractionOutput["candidates"];
}) {
  return parseStructuredResponse({
    model: getOpenAIModel(),
    schema: getSectionOpenQuestionOutputSchema(input.section),
    schemaName: `uclone_${input.section.replace(/-/g, "_")}_open_questions`,
    input: [
      {
        role: "system",
        content:
          "You generate open questions for a self-modeling app when evidence is insufficient, incomplete, or conflicting. Return only uncertainty candidates with signal=open_question. Each question must cite a real source excerpt and explain in confidence_rationale why the evidence is not enough for a durable memory.",
      },
      {
        role: "user",
        content: JSON.stringify({
          section: input.section,
          section_guidance: SECTION_EXTRACTION_GUIDANCE[input.section],
          entries: input.entries.map((entry) => ({
            id: entry.id,
            title: entry.title,
            content: entry.contentText,
          })),
          consolidated_candidates: input.consolidated,
        }),
      },
    ],
  });
}

export function getExtractionModelName() {
  return getOpenAIModel();
}

export async function extractCandidatesWithOpenAI(input: {
  section: Section;
  entries: ExtractionEntry[];
}): Promise<ExtractionOutput> {
  const perEntryCandidates: ExtractionOutput["candidates"] = [];

  for (const entry of input.entries) {
    const result = await extractPerEntryCandidates(input.section, entry);
    perEntryCandidates.push(...result.candidates);
  }

  const localPerEntry = getSectionExtractionOutputSchema(input.section).parse({
    section: input.section,
    candidates: perEntryCandidates,
  });

  let consolidated: ExtractionOutput;
  try {
    consolidated = await consolidateCandidatesWithOpenAI({
      section: input.section,
      entries: input.entries,
      candidates: localPerEntry.candidates,
    });
  } catch {
    consolidated = consolidateCandidatesLocally({
      section: input.section,
      candidates: localPerEntry.candidates,
    });
  }

  let openQuestions: ExtractionOutput;
  try {
    openQuestions = await generateOpenQuestionsWithOpenAI({
      section: input.section,
      entries: input.entries,
      consolidated: consolidated.candidates,
    });
  } catch {
    openQuestions = generateOpenQuestionsLocally({
      section: input.section,
      entries: input.entries,
      candidates: consolidated.candidates,
    });
  }

  const combined = combineExtractionPasses({
    section: input.section,
    consolidated,
    openQuestions,
  });

  if (combined.candidates.length > 0) {
    return combined;
  }

  return combineExtractionPasses({
    section: input.section,
    consolidated: consolidateCandidatesLocally({
      section: input.section,
      candidates: extractCandidatesLocally(input).candidates,
    }),
    openQuestions: generateOpenQuestionsLocally({
      section: input.section,
      entries: input.entries,
      candidates: [],
    }),
  });
}
