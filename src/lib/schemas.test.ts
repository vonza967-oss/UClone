import { describe, expect, it } from "vitest";

import {
  ExtractionOutputSchema,
  RawEntryTextFormSchema,
  StructuredMemoryCandidateSchema,
} from "@/lib/schemas";

describe("typed schemas", () => {
  it("validates raw entry submission for supported sections", () => {
    const result = RawEntryTextFormSchema.parse({
      section: "identity",
      title: "About me",
      inputMethod: "write",
      content: "I am a product engineer who prefers structured workflows.",
    });

    expect(result.section).toBe("identity");
  });

  it("rejects memory candidates without evidence", () => {
    expect(() =>
      StructuredMemoryCandidateSchema.parse({
        kind: "preference",
        label: "Communication style",
        value: "Prefers clarity.",
        confidence: 0.8,
        source_entry_id: "11111111-1111-4111-8111-111111111111",
        source_excerpt: "",
        needs_user_confirmation: true,
      }),
    ).toThrow();
  });

  it("accepts extraction payloads that match the structured output contract", () => {
    const result = ExtractionOutputSchema.parse({
      section: "preferences",
      candidates: [
        {
          kind: "preference",
          label: "Work style",
          value: "Prefers calm, focused environments.",
          confidence: 0.87,
          source_entry_id: "11111111-1111-4111-8111-111111111111",
          source_excerpt: "I do my best work when things are quiet.",
          needs_user_confirmation: false,
        },
      ],
    });

    expect(result.candidates[0]?.label).toBe("Work style");
  });
});
