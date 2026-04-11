import type { Section } from "@/lib/constants";
import {
  combineExtractionPasses,
  consolidateCandidatesLocally,
  extractCandidatesLocally,
  generateOpenQuestionsLocally,
  type ExtractionEntry,
} from "@/lib/extraction/local-pipeline";
import type { ExtractionOutput } from "@/lib/schemas";

export async function extractCandidatesWithMock(input: {
  section: Section;
  entries: ExtractionEntry[];
}): Promise<ExtractionOutput> {
  const perEntryExtraction = extractCandidatesLocally(input);
  const consolidated = consolidateCandidatesLocally({
    section: input.section,
    candidates: perEntryExtraction.candidates,
  });
  const openQuestions = generateOpenQuestionsLocally({
    section: input.section,
    entries: input.entries,
    candidates: consolidated.candidates,
  });

  return combineExtractionPasses({
    section: input.section,
    consolidated,
    openQuestions,
  });
}
