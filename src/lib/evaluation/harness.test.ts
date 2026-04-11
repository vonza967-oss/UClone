import { describe, expect, it } from "vitest";

import {
  runContradictionEvaluation,
  runExtractionEvaluationFixtures,
  runMergeEvaluation,
  runProfileEvaluation,
} from "@/lib/evaluation/harness";

describe("evaluation harness", () => {
  it("keeps curated extraction fixtures schema-valid and regression-locked", async () => {
    const results = await runExtractionEvaluationFixtures();

    expect(results.length).toBeGreaterThanOrEqual(9);
    results.forEach((result) => {
      expect(result.schemaValid).toBe(true);
      expect(result.recordedOutputMatched).toBe(true);
    });
  });

  it("keeps dedupe and merge behavior stable for near-duplicate goals", async () => {
    const result = await runMergeEvaluation();

    expect(result.duplicateCandidateCollapsed).toBe(true);
    expect(result.mergeTargetMatched).toBe(true);
  });

  it("keeps contradiction detection stable for conflicting identity facts", async () => {
    const result = await runContradictionEvaluation();

    expect(result.contradictionLabelsMatched).toBe(true);
    expect(result.openQuestionLabelsMatched).toBe(true);
  });

  it("keeps deterministic profile snapshots stable for approved-memory fixtures", async () => {
    const result = await runProfileEvaluation();

    expect(result.recordedSnapshotMatched).toBe(true);
  });
});
