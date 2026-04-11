import type { Section } from "@/lib/constants";
import { canUseOpenAIResponses } from "@/lib/openai/service";
import type { ExtractionOutput } from "@/lib/schemas";

import { extractCandidatesWithMock } from "@/lib/extraction/mock";
import {
  extractCandidatesWithOpenAI,
  getExtractionModelName,
} from "@/lib/extraction/openai";

export type ExtractionEntryInput = {
  id: string;
  title: string;
  contentText: string;
  inputMethod: string;
};

export async function extractMemoryCandidates(input: {
  section: Section;
  entries: ExtractionEntryInput[];
}): Promise<ExtractionOutput> {
  const provider =
    process.env.EXTRACTION_PROVIDER ?? (canUseOpenAIResponses() ? "openai" : "mock");

  if (provider === "openai") {
    return extractCandidatesWithOpenAI(input);
  }

  return extractCandidatesWithMock(input);
}

export function getExtractionPipelineModel() {
  const provider =
    process.env.EXTRACTION_PROVIDER ?? (canUseOpenAIResponses() ? "openai" : "mock");
  return provider === "openai" ? getExtractionModelName() : "mock-extractor";
}
