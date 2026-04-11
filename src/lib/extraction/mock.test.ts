import { describe, expect, it } from "vitest";

import { extractCandidatesWithMock } from "@/lib/extraction/mock";

describe("extractCandidatesWithMock", () => {
  it("creates evidence-backed candidates from raw entries", async () => {
    const output = await extractCandidatesWithMock({
      section: "values",
      entries: [
        {
          id: "11111111-1111-4111-8111-111111111111",
          title: "Principles",
          contentText:
            "I care deeply about honesty. I prefer clear feedback and thoughtful collaboration.",
          inputMethod: "write",
        },
      ],
    });

    expect(output.section).toBe("values");
    expect(output.candidates.length).toBeGreaterThan(0);
    expect(output.candidates[0]?.source_entry_id).toBe(
      "11111111-1111-4111-8111-111111111111",
    );
    expect(output.candidates[0]?.value).toContain("honesty");
    expect(output.candidates[0]?.confidence).toBeGreaterThan(0);
    expect(output.candidates[0]?.confidence_rationale).toBeTruthy();
    expect(output.candidates[0]?.evidence[0]?.confidence_rationale).toBeTruthy();
  });

  it("returns an open question when the source text is too weak for durable memory", async () => {
    const output = await extractCandidatesWithMock({
      section: "timeline",
      entries: [
        {
          id: "11111111-1111-4111-8111-111111111111",
          title: "Sparse note",
          contentText: "Okay.",
          inputMethod: "write",
        },
      ],
    });

    expect(output.candidates).toHaveLength(1);
    expect(output.candidates[0]?.signal).toBe("open_question");
    expect(output.candidates[0]?.kind).toBe("uncertainty");
  });

  it("consolidates duplicate statements and emits open questions for contradictions", async () => {
    const output = await extractCandidatesWithMock({
      section: "identity",
      entries: [
        {
          id: "11111111-1111-4111-8111-111111111111",
          title: "About me",
          contentText: "I live in Budapest. I live in Budapest. I might move to London soon.",
          inputMethod: "write",
        },
        {
          id: "22222222-2222-4222-8222-222222222222",
          title: "Current basics",
          contentText: "I live in London right now.",
          inputMethod: "paste",
        },
      ],
    });

    const locationCandidates = output.candidates.filter((candidate) =>
      /live/i.test(candidate.value),
    );
    const openQuestions = output.candidates.filter(
      (candidate) => candidate.signal === "open_question",
    );

    expect(locationCandidates.length).toBeLessThanOrEqual(2);
    expect(openQuestions.length).toBeGreaterThan(0);
  });
});
