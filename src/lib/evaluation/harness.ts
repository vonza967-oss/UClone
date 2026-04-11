import "server-only";

import { readFile } from "node:fs/promises";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";

import { z } from "zod";

import { type Section } from "@/lib/constants";
import { getSectionConsolidationOutputSchema } from "@/lib/extraction/contracts";
import { extractCandidatesWithMock } from "@/lib/extraction/mock";
import { findMergeTargetMemory } from "@/lib/memory-analysis";
import {
  buildDeterministicProfileSnapshot,
  type ApprovedMemoryInput,
} from "@/lib/profile-deterministic";
import {
  ExtractionKindSchema,
  ProfileSnapshotSchema,
  type ExtractionOutput,
  type StructuredMemoryCandidate,
  SectionSchema,
} from "@/lib/schemas";

const FIXTURES_DIR = path.join(process.cwd(), "src/lib/evaluation/fixtures");

const EvaluationEntrySchema = z
  .object({
    id: z.string().uuid(),
    title: z.string().trim().min(1),
    inputMethod: z.enum(["write", "paste", "upload"]),
    textFile: z.string().trim().min(1),
  })
  .strict();

const ExtractionFixtureSchema = z
  .object({
    id: z.string().trim().min(1),
    section: SectionSchema,
    description: z.string().trim().min(1),
    entries: z.array(EvaluationEntrySchema).min(1),
    expectedOutputFile: z.string().trim().min(1),
  })
  .strict();

const CandidateMatchSchema = z
  .object({
    label: z.string().trim().min(1),
    valueIncludes: z.string().trim().min(1),
  })
  .strict();

const MergeFixtureSchema = z
  .object({
    id: z.string().trim().min(1),
    sourceFixtureId: z.string().trim().min(1),
    duplicateCandidate: CandidateMatchSchema,
    mergeCandidate: CandidateMatchSchema,
    approvedMemoryFile: z.string().trim().min(1),
  })
  .strict();

const ContradictionFixtureSchema = z
  .object({
    id: z.string().trim().min(1),
    sourceFixtureId: z.string().trim().min(1),
    expectedContradictionLabels: z.array(z.string().trim().min(1)).min(1),
    expectedOpenQuestionLabels: z.array(z.string().trim().min(1)).min(1),
  })
  .strict();

const ProfileFixtureSchema = z
  .object({
    id: z.string().trim().min(1),
    approvedMemoriesFile: z.string().trim().min(1),
    expectedSnapshotFile: z.string().trim().min(1),
  })
  .strict();

const EvaluationCatalogSchema = z
  .object({
    extractionFixtures: z.array(ExtractionFixtureSchema).min(1),
    mergeFixture: MergeFixtureSchema,
    contradictionFixture: ContradictionFixtureSchema,
    profileFixture: ProfileFixtureSchema,
  })
  .strict();

const ApprovedMemoryFixtureSchema = z
  .object({
    id: z.string().uuid(),
    section: SectionSchema,
    kind: ExtractionKindSchema,
    label: z.string().trim().min(1),
    value: z.string().trim().min(1),
    confidence: z.number().min(0).max(1),
    confidenceRationale: z.string().trim().min(1),
    updatedAt: z.string().datetime(),
  })
  .strict();

type EvaluationCatalog = z.infer<typeof EvaluationCatalogSchema>;
type ExtractionFixture = z.infer<typeof ExtractionFixtureSchema>;
type CandidateMatch = z.infer<typeof CandidateMatchSchema>;

export type ExtractionFixtureResult = {
  id: string;
  section: Section;
  description: string;
  passed: boolean;
  candidateCount: number;
  schemaValid: boolean;
  recordedOutputMatched: boolean;
  expectedOutputPath: string;
  details: string[];
  actual: ExtractionOutput;
  expected: ExtractionOutput;
};

export type MergeEvaluationResult = {
  id: string;
  passed: boolean;
  duplicateCandidateCollapsed: boolean;
  mergeTargetMatched: boolean;
  details: string[];
};

export type ContradictionEvaluationResult = {
  id: string;
  passed: boolean;
  contradictionLabelsMatched: boolean;
  openQuestionLabelsMatched: boolean;
  details: string[];
};

export type ProfileEvaluationResult = {
  id: string;
  passed: boolean;
  recordedSnapshotMatched: boolean;
  details: string[];
  actual: Awaited<ReturnType<typeof buildDeterministicProfileSnapshot>>;
  expected: Awaited<ReturnType<typeof buildDeterministicProfileSnapshot>>;
};

export type EvaluationHarnessReport = {
  generatedAt: string;
  offline: true;
  passed: boolean;
  totals: {
    passed: number;
    failed: number;
  };
  extraction: ExtractionFixtureResult[];
  merge: MergeEvaluationResult;
  contradiction: ContradictionEvaluationResult;
  profile: ProfileEvaluationResult;
};

async function readFixtureFile(relativePath: string) {
  return readFile(path.join(FIXTURES_DIR, relativePath), "utf8");
}

async function loadCatalog(): Promise<EvaluationCatalog> {
  const raw = await readFixtureFile("catalog.json");
  return EvaluationCatalogSchema.parse(JSON.parse(raw));
}

async function loadExpectedExtractionOutput(
  section: Section,
  expectedOutputFile: string,
) {
  const raw = await readFixtureFile(expectedOutputFile);
  return getSectionConsolidationOutputSchema(section).parse(JSON.parse(raw));
}

async function loadApprovedMemories(relativePath: string): Promise<ApprovedMemoryInput[]> {
  const raw = await readFixtureFile(relativePath);
  const parsed = z.array(ApprovedMemoryFixtureSchema).parse(JSON.parse(raw));

  return parsed.map((memory) => ({
    ...memory,
    updatedAt: new Date(memory.updatedAt),
  }));
}

async function runExtractionFixture(
  fixture: ExtractionFixture,
): Promise<ExtractionFixtureResult> {
  const entries = await Promise.all(
    fixture.entries.map(async (entry) => ({
      id: entry.id,
      title: entry.title,
      inputMethod: entry.inputMethod,
      contentText: (await readFixtureFile(entry.textFile)).trim(),
    })),
  );

  const actual = await extractCandidatesWithMock({
    section: fixture.section,
    entries,
  });
  const expected = await loadExpectedExtractionOutput(
    fixture.section,
    fixture.expectedOutputFile,
  );
  const schemaValid = Boolean(
    getSectionConsolidationOutputSchema(fixture.section).safeParse(actual).success,
  );
  const recordedOutputMatched = isDeepStrictEqual(actual, expected);
  const details: string[] = [];

  if (!schemaValid) {
    details.push("Structured output did not pass the section schema.");
  }

  if (!recordedOutputMatched) {
    details.push(
      `Recorded output regression in ${fixture.expectedOutputFile}. Update the fixture only if the change is intentional.`,
    );
  }

  return {
    id: fixture.id,
    section: fixture.section,
    description: fixture.description,
    passed: schemaValid && recordedOutputMatched,
    candidateCount: actual.candidates.length,
    schemaValid,
    recordedOutputMatched,
    expectedOutputPath: path.join(FIXTURES_DIR, fixture.expectedOutputFile),
    details,
    actual,
    expected,
  };
}

function findCandidate(
  candidates: StructuredMemoryCandidate[],
  matcher: CandidateMatch,
) {
  return candidates.find(
    (candidate) =>
      candidate.label === matcher.label && candidate.value.includes(matcher.valueIncludes),
  );
}

export async function runExtractionEvaluationFixtures() {
  const catalog = await loadCatalog();
  return Promise.all(catalog.extractionFixtures.map((fixture) => runExtractionFixture(fixture)));
}

export async function runMergeEvaluation(
  extractionResults?: ExtractionFixtureResult[],
): Promise<MergeEvaluationResult> {
  const catalog = await loadCatalog();
  const results = extractionResults ?? (await runExtractionEvaluationFixtures());
  const sourceResult = results.find(
    (fixture) => fixture.id === catalog.mergeFixture.sourceFixtureId,
  );

  if (!sourceResult) {
    throw new Error(`Could not find extraction fixture ${catalog.mergeFixture.sourceFixtureId}.`);
  }

  const approvedMemories = await loadApprovedMemories(catalog.mergeFixture.approvedMemoryFile);
  const duplicateCandidate = findCandidate(
    sourceResult.actual.candidates,
    catalog.mergeFixture.duplicateCandidate,
  );
  const mergeCandidate = findCandidate(
    sourceResult.actual.candidates,
    catalog.mergeFixture.mergeCandidate,
  );
  const mergeFixtureRows = approvedMemories as Parameters<typeof findMergeTargetMemory>[2];
  const mergeTarget =
    mergeCandidate
      ? findMergeTargetMemory(sourceResult.section, mergeCandidate, mergeFixtureRows)
      : null;

  const duplicateCandidateCollapsed =
    Boolean(duplicateCandidate) &&
    sourceResult.actual.candidates.filter((candidate) =>
      candidate.value.includes(catalog.mergeFixture.duplicateCandidate.valueIncludes),
    ).length === 1 &&
    duplicateCandidate?.review_flag_hint === "duplicate";
  const mergeTargetMatched = mergeTarget?.id === approvedMemories[0]?.id;
  const details: string[] = [];

  if (!duplicateCandidateCollapsed) {
    details.push("Expected duplicate goal statements to collapse into one candidate.");
  }

  if (!mergeTargetMatched) {
    details.push("Expected the near-duplicate goal candidate to resolve to the recorded merge target.");
  }

  return {
    id: catalog.mergeFixture.id,
    passed: duplicateCandidateCollapsed && mergeTargetMatched,
    duplicateCandidateCollapsed,
    mergeTargetMatched,
    details,
  };
}

export async function runContradictionEvaluation(
  extractionResults?: ExtractionFixtureResult[],
): Promise<ContradictionEvaluationResult> {
  const catalog = await loadCatalog();
  const results = extractionResults ?? (await runExtractionEvaluationFixtures());
  const sourceResult = results.find(
    (fixture) => fixture.id === catalog.contradictionFixture.sourceFixtureId,
  );

  if (!sourceResult) {
    throw new Error(
      `Could not find extraction fixture ${catalog.contradictionFixture.sourceFixtureId}.`,
    );
  }

  const contradictionLabels = sourceResult.actual.candidates
    .filter((candidate) => candidate.review_flag_hint === "contradiction")
    .map((candidate) => candidate.label);
  const openQuestionLabels = sourceResult.actual.candidates
    .filter((candidate) => candidate.signal === "open_question")
    .map((candidate) => candidate.label);
  const contradictionLabelsMatched = catalog.contradictionFixture.expectedContradictionLabels.every(
    (label) => contradictionLabels.includes(label),
  );
  const openQuestionLabelsMatched = catalog.contradictionFixture.expectedOpenQuestionLabels.every(
    (label) => openQuestionLabels.includes(label),
  );
  const details: string[] = [];

  if (!contradictionLabelsMatched) {
    details.push("Recorded contradiction labels were not present in the extracted candidates.");
  }

  if (!openQuestionLabelsMatched) {
    details.push("Recorded open-question labels were not present in the extracted candidates.");
  }

  return {
    id: catalog.contradictionFixture.id,
    passed: contradictionLabelsMatched && openQuestionLabelsMatched,
    contradictionLabelsMatched,
    openQuestionLabelsMatched,
    details,
  };
}

export async function runProfileEvaluation(): Promise<ProfileEvaluationResult> {
  const catalog = await loadCatalog();
  const approvedMemories = await loadApprovedMemories(
    catalog.profileFixture.approvedMemoriesFile,
  );
  const actual = buildDeterministicProfileSnapshot(approvedMemories);
  const expected = ProfileSnapshotSchema.parse(
    JSON.parse(await readFixtureFile(catalog.profileFixture.expectedSnapshotFile)),
  );
  const recordedSnapshotMatched = isDeepStrictEqual(actual, expected);
  const details: string[] = [];

  if (!recordedSnapshotMatched) {
    details.push(
      `Recorded profile snapshot regression in ${catalog.profileFixture.expectedSnapshotFile}. Update the fixture only if the change is intentional.`,
    );
  }

  return {
    id: catalog.profileFixture.id,
    passed: recordedSnapshotMatched,
    recordedSnapshotMatched,
    details,
    actual,
    expected,
  };
}

export async function runEvaluationHarness(): Promise<EvaluationHarnessReport> {
  const extraction = await runExtractionEvaluationFixtures();
  const [merge, contradiction, profile] = await Promise.all([
    runMergeEvaluation(extraction),
    runContradictionEvaluation(extraction),
    runProfileEvaluation(),
  ]);

  const cases = [
    ...extraction.map((fixture) => fixture.passed),
    merge.passed,
    contradiction.passed,
    profile.passed,
  ];
  const passed = cases.filter(Boolean).length;
  const failed = cases.length - passed;

  return {
    generatedAt: new Date().toISOString(),
    offline: true,
    passed: failed === 0,
    totals: {
      passed,
      failed,
    },
    extraction,
    merge,
    contradiction,
    profile,
  };
}
