import { zodTextFormat } from "openai/helpers/zod";

import type { Section } from "@/lib/constants";
import {
  getHelperModel,
  getOpenAIClient,
  getPrimaryModel,
} from "@/lib/openai/client";
import {
  ExtractionOutputSchema,
  type ExtractionOutput,
} from "@/lib/schemas";

type ExtractionEntry = {
  id: string;
  title: string;
  contentText: string;
  inputMethod: string;
};

function buildPrompt(entries: ExtractionEntry[]) {
  return entries
    .map((entry) =>
      [
        `Raw entry id: ${entry.id}`,
        `Title: ${entry.title}`,
        `Input method: ${entry.inputMethod}`,
        "Content:",
        entry.contentText,
      ].join("\n"),
    )
    .join("\n\n---\n\n");
}

function normalizeExtractionOutputLocally(output: ExtractionOutput): ExtractionOutput {
  const seen = new Set<string>();

  return ExtractionOutputSchema.parse({
    section: output.section,
    candidates: output.candidates.filter((candidate) => {
      const dedupeKey = [
        candidate.kind,
        candidate.label.trim().toLowerCase(),
        candidate.value.trim().toLowerCase(),
        candidate.source_entry_id,
      ].join("|");

      if (seen.has(dedupeKey)) {
        return false;
      }

      seen.add(dedupeKey);
      return true;
    }),
  });
}

async function normalizeExtractionOutputWithMini(output: ExtractionOutput) {
  const response = await getOpenAIClient().responses.parse({
    model: getHelperModel(),
    input: [
      {
        role: "system",
        content:
          "You normalize structured extraction items for a self-modeling app. Keep every item grounded in the provided source evidence. Preserve source_entry_id and source_excerpt exactly. Normalize labels to short noun phrases, trim redundant wording, remove exact duplicates, and set needs_user_confirmation to true when the value is tentative, inferential, or likely to benefit from explicit user review.",
      },
      {
        role: "user",
        content: JSON.stringify(output),
      },
    ],
    text: {
      format: zodTextFormat(ExtractionOutputSchema, "uclone_memory_extraction_normalized"),
    },
  });

  return ExtractionOutputSchema.parse(response.output_parsed);
}

export function getExtractionModelName() {
  return getPrimaryModel();
}

export async function extractCandidatesWithOpenAI(input: {
  section: Section;
  entries: ExtractionEntry[];
}): Promise<ExtractionOutput> {
  const response = await getOpenAIClient().responses.parse({
    model: getPrimaryModel(),
    input: [
      {
        role: "system",
        content:
          "You extract evidence-backed memory candidates for a self-modeling web app. Return only items grounded in the provided source entries. Every extracted item must use one of the allowed kinds and include kind, label, value, confidence, source_entry_id, source_excerpt, and needs_user_confirmation. Keep values concise, factual, and specific to the source. Do not auto-approve anything. Do not invent details. Skip anything weakly supported.",
      },
      {
        role: "user",
        content: `Section: ${input.section}\n\nRaw entries:\n${buildPrompt(input.entries)}`,
      },
    ],
    text: {
      format: zodTextFormat(ExtractionOutputSchema, "uclone_memory_extraction"),
    },
  });

  const extracted = ExtractionOutputSchema.parse(response.output_parsed);

  try {
    return await normalizeExtractionOutputWithMini(extracted);
  } catch {
    return normalizeExtractionOutputLocally(extracted);
  }
}
