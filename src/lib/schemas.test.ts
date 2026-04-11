import { describe, expect, it } from "vitest";

import { getSectionExtractionOutputSchema } from "@/lib/extraction/contracts";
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
        confidence_rationale: "The entry says this directly.",
        source_entry_id: "11111111-1111-4111-8111-111111111111",
        source_excerpt: "",
        evidence: [
          {
            raw_entry_id: "11111111-1111-4111-8111-111111111111",
            source_excerpt: "",
            confidence_rationale: "The entry says this directly.",
          },
        ],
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
          confidence_rationale: "The source states a direct work preference.",
          source_entry_id: "11111111-1111-4111-8111-111111111111",
          source_excerpt: "I do my best work when things are quiet.",
          evidence: [
            {
              raw_entry_id: "11111111-1111-4111-8111-111111111111",
              source_excerpt: "I do my best work when things are quiet.",
              confidence_rationale: "The source states a direct work preference.",
            },
          ],
          needs_user_confirmation: false,
          review_flag_hint: "standard",
        },
      ],
    });

    expect(result.candidates[0]?.label).toBe("Work style");
  });

  it("enforces section-specific kinds in structured extraction schemas", () => {
    expect(() =>
      getSectionExtractionOutputSchema("communication").parse({
        section: "communication",
        candidates: [
          {
            kind: "goal",
            label: "Communication goal",
            value: "Wants to be clearer.",
            confidence: 0.7,
            confidence_rationale: "The source suggests a communication preference.",
            source_entry_id: "11111111-1111-4111-8111-111111111111",
            source_excerpt: "I want communication to be clearer.",
            evidence: [
              {
                raw_entry_id: "11111111-1111-4111-8111-111111111111",
                source_excerpt: "I want communication to be clearer.",
                confidence_rationale: "The source suggests a communication preference.",
              },
            ],
            needs_user_confirmation: true,
          },
        ],
      }),
    ).toThrow();
  });
});
