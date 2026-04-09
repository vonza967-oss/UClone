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
  });

  it("returns no candidates when the source text is too weak", async () => {
    const output = await extractCandidatesWithMock({
      section: "timeline",
      entries: [
        {
          id: "11111111-1111-4111-8111-111111111111",
          title: "Sparse note",
          contentText: "Okay.",
        },
      ],
    });

    expect(output.candidates).toEqual([]);
  });
});
