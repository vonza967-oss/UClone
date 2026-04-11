import type { Section } from "@/lib/constants";
import {
  getSectionConsolidationOutputSchema,
  getSectionExtractionOutputSchema,
  getSectionKindOptions,
  getSectionOpenQuestionOutputSchema,
} from "@/lib/extraction/contracts";
import {
  buildCandidateDeduplicationKey,
  getCandidateSignal,
  getTokenOverlap,
  normalizeComparableText,
} from "@/lib/memory-analysis";
import type { ExtractionOutput, StructuredMemoryCandidate } from "@/lib/schemas";
import { takeSnippet, unique } from "@/lib/utils";

export type ExtractionEntry = {
  id: string;
  title: string;
  contentText: string;
  inputMethod: string;
};

function inferKind(
  statement: string,
  section: Section,
): StructuredMemoryCandidate["kind"] {
  const normalized = statement.toLowerCase();
  const allowedKinds = new Set(getSectionKindOptions(section));

  const candidates: StructuredMemoryCandidate["kind"][] = [];

  if (/\b(not sure|uncertain|maybe|might|probably|unsure)\b/.test(normalized)) {
    candidates.push("uncertainty");
  }
  if (/\b(goal|want to|plan to|aim to|hope to|trying to)\b/.test(normalized)) {
    candidates.push("goal");
  }
  if (/\b(project|building|launch|ship|work on|prototype)\b/.test(normalized)) {
    candidates.push("project");
  }
  if (/\b(value|matters|principle|belief|honesty|fairness|trust)\b/.test(normalized)) {
    candidates.push("value");
  }
  if (/\b(boundary|won't|will not|do not want|need space|not comfortable)\b/.test(normalized)) {
    candidates.push("boundary");
  }
  if (/\b(prefer|like|love|enjoy|favorite|would rather)\b/.test(normalized)) {
    candidates.push("preference");
  }
  if (/\b(feedback|tone|communicat|concise|direct|calm|structured)\b/.test(normalized)) {
    candidates.push("tone_pattern");
  }
  if (/\b(friend|partner|manager|teammate|mother|father|sister|brother|mentor)\b/.test(
    normalized,
  )) {
    candidates.push("person");
  }
  if (/\b(close to|reports to|works with|supports|depends on)\b/.test(normalized)) {
    candidates.push("relationship");
  }
  if (/\b(yesterday|today|tomorrow|last year|in \d{4}|recently|started|moved|graduated)\b/.test(
    normalized,
  )) {
    candidates.push("event");
  }
  if (/\b(habit|usually|every day|often|routine|tend to)\b/.test(normalized)) {
    candidates.push("habit");
  }

  return candidates.find((kind) => allowedKinds.has(kind)) ?? "fact";
}

function deriveLabel(section: Section, statement: string, title: string, kind: string) {
  const compact = statement.replace(/\s+/g, " ").trim();
  const beforeComma = compact.split(/[,:-]/)[0]?.trim() ?? compact;
  if (beforeComma.length >= 2 && beforeComma.length <= 60) {
    return beforeComma;
  }

  const labelFromTitle = title.trim();
  if (labelFromTitle.length >= 2 && labelFromTitle.length <= 60) {
    return labelFromTitle;
  }

  return `${section} ${kind}`.replace(/-/g, " ");
}

function buildConfidenceRationale(statement: string, confidence: number, kind: string) {
  if (kind === "uncertainty") {
    return "The source is explicitly uncertain, so this is preserved as an open question.";
  }

  if (confidence < 0.55) {
    return "The source suggests this point, but the wording is tentative or incomplete.";
  }

  if (confidence < 0.75) {
    return "The source supports this point, though it would benefit from confirmation or more evidence.";
  }

  return "The source states this point directly and specifically enough to review as a likely durable memory.";
}

function splitStatements(entries: ExtractionEntry[]) {
  return entries.flatMap((entry) =>
    entry.contentText
      .split(/\n|\.\s+/)
      .map((statement) => statement.trim())
      .filter((statement) => statement.length > 12)
      .map((statement) => ({ entry, statement })),
  );
}

export function extractCandidatesLocally(input: {
  section: Section;
  entries: ExtractionEntry[];
}): ExtractionOutput {
  const statements = splitStatements(input.entries);
  const allowedKinds = new Set<StructuredMemoryCandidate["kind"]>(
    getSectionKindOptions(input.section) as readonly StructuredMemoryCandidate["kind"][],
  );
  const candidates: StructuredMemoryCandidate[] = statements.flatMap(({ entry, statement }) => {
    const kind = inferKind(statement, input.section);

    if (!allowedKinds.has(kind)) {
      return [];
    }

    const isTentative = /\bmaybe|probably|might|not sure|unsure|could\b/i.test(statement);
    const signal = kind === "uncertainty" ? "open_question" : isTentative ? "tentative" : "confirmed";
    const confidence =
      kind === "uncertainty" ? 0.4 : isTentative ? 0.58 : 0.78;
    const sourceExcerpt = takeSnippet(statement, 220);
    const confidenceRationale = buildConfidenceRationale(statement, confidence, kind);

    return [
      {
        kind,
        label: deriveLabel(input.section, statement, entry.title, kind),
        value: statement,
        confidence,
        confidence_rationale: confidenceRationale,
        source_entry_id: entry.id,
        source_excerpt: sourceExcerpt,
        evidence: [
          {
            raw_entry_id: entry.id,
            source_excerpt: sourceExcerpt,
            confidence_rationale: confidenceRationale,
          },
        ],
        needs_user_confirmation: signal !== "confirmed",
        signal,
        review_flag_hint: signal === "open_question" ? "uncertain" : "standard",
      } satisfies StructuredMemoryCandidate,
    ];
  });

  return getSectionExtractionOutputSchema(input.section).parse({
    section: input.section,
    candidates,
  });
}

function uniqueEvidence(candidate: StructuredMemoryCandidate) {
  const seen = new Set<string>();

  return candidate.evidence.filter((item) => {
    const signature = JSON.stringify(item);

    if (seen.has(signature)) {
      return false;
    }

    seen.add(signature);
    return true;
  });
}

export function consolidateCandidatesLocally(input: {
  section: Section;
  candidates: StructuredMemoryCandidate[];
}): ExtractionOutput {
  const grouped = new Map<string, StructuredMemoryCandidate[]>();

  input.candidates.forEach((candidate) => {
    const key = buildCandidateDeduplicationKey(input.section, candidate);
    grouped.set(key, [...(grouped.get(key) ?? []), candidate]);
  });

  const merged: StructuredMemoryCandidate[] = Array.from(grouped.values()).map((group) => {
    const best = group
      .slice()
      .sort((left, right) => right.confidence - left.confidence)[0]!;
    const evidence = uniqueEvidence({
      ...best,
      evidence: group.flatMap((candidate) => candidate.evidence),
    });
    const primaryEvidence = evidence[0] ?? best.evidence[0]!;
    const needsUserConfirmation =
      group.some((candidate) => candidate.needs_user_confirmation) ||
      best.confidence < 0.7;
    const signal =
      best.kind === "uncertainty" || best.signal === "open_question"
        ? "open_question"
        : needsUserConfirmation
          ? "tentative"
          : getCandidateSignal(best);

    return {
      ...best,
      confidence: Number(
        (
          group.reduce((total, candidate) => total + candidate.confidence, 0) / group.length
        ).toFixed(2),
      ),
      confidence_rationale:
        group.length > 1
          ? `Consolidated from ${group.length} supporting excerpts that describe the same memory.`
          : best.confidence_rationale,
      source_entry_id: primaryEvidence.raw_entry_id,
      source_excerpt: primaryEvidence.source_excerpt,
      evidence,
      needs_user_confirmation: needsUserConfirmation,
      signal,
      review_flag_hint: group.length > 1 ? "duplicate" : best.review_flag_hint,
    } satisfies StructuredMemoryCandidate;
  });

  const contradictionKeys = new Set<string>();
  for (let index = 0; index < merged.length; index += 1) {
    const left = merged[index];

    if (!left) {
      continue;
    }

    for (let offset = index + 1; offset < merged.length; offset += 1) {
      const right = merged[offset];

      if (!right || left.kind !== right.kind) {
        continue;
      }

      const labelOverlap = getTokenOverlap(left.label, right.label);
      const valueOverlap = getTokenOverlap(left.value, right.value);
      const normalizedLeftValue = normalizeComparableText(left.value);
      const normalizedRightValue = normalizeComparableText(right.value);

      if (
        labelOverlap >= 0.28 &&
        normalizedLeftValue !== normalizedRightValue &&
        valueOverlap <= 0.65
      ) {
        contradictionKeys.add(buildCandidateDeduplicationKey(input.section, left));
        contradictionKeys.add(buildCandidateDeduplicationKey(input.section, right));
      }
    }
  }

  const normalized: StructuredMemoryCandidate[] = merged.map((candidate) => {
    const candidateKey = buildCandidateDeduplicationKey(input.section, candidate);
    if (!contradictionKeys.has(candidateKey)) {
      return candidate;
    }

    return {
      ...candidate,
      confidence: Math.min(candidate.confidence, 0.56),
      confidence_rationale:
        "Another extracted memory uses a similar label but materially different content, so this needs human review.",
      needs_user_confirmation: true,
      signal: "tentative",
      review_flag_hint: "contradiction",
    } satisfies StructuredMemoryCandidate;
  });

  return getSectionConsolidationOutputSchema(input.section).parse({
    section: input.section,
    candidates: normalized.slice(0, 16),
  });
}

export function generateOpenQuestionsLocally(input: {
  section: Section;
  entries: ExtractionEntry[];
  candidates: StructuredMemoryCandidate[];
}): ExtractionOutput {
  const openQuestions: StructuredMemoryCandidate[] = [];
  const contradictionCandidates = input.candidates.filter(
    (candidate) => candidate.review_flag_hint === "contradiction",
  );

  contradictionCandidates.slice(0, 3).forEach((candidate) => {
    openQuestions.push({
      kind: "uncertainty",
      label: `Clarify ${candidate.label}`,
      value: `The current source material contains conflicting statements about ${normalizeComparableText(candidate.label) || candidate.label}.`,
      confidence: 0.35,
      confidence_rationale:
        "The source material points to a real topic, but the evidence is not consistent enough for a confirmed memory.",
      source_entry_id: candidate.source_entry_id,
      source_excerpt: candidate.source_excerpt,
      evidence: candidate.evidence,
      needs_user_confirmation: true,
      signal: "open_question",
      review_flag_hint: "uncertain",
    });
  });

  if (openQuestions.length === 0 && input.candidates.length === 0 && input.entries.length > 0) {
    const firstEntry = input.entries[0]!;
    const sourceExcerpt = takeSnippet(firstEntry.contentText, 220);
    openQuestions.push({
      kind: "uncertainty",
      label: `Clarify ${input.section.replace(/-/g, " ")}`,
      value: `There is not enough explicit evidence yet to form a durable ${input.section.replace(/-/g, " ")} memory.`,
      confidence: 0.28,
      confidence_rationale:
        "The source material is too sparse or generic to extract a reliable memory without over-inference.",
      source_entry_id: firstEntry.id,
      source_excerpt: sourceExcerpt,
      evidence: [
        {
          raw_entry_id: firstEntry.id,
          source_excerpt: sourceExcerpt,
          confidence_rationale:
            "The entry establishes the topic area, but not enough detail for a stable memory.",
        },
      ],
      needs_user_confirmation: true,
      signal: "open_question",
      review_flag_hint: "uncertain",
    });
  }

  return getSectionOpenQuestionOutputSchema(input.section).parse({
    section: input.section,
    candidates: unique(
      openQuestions.map((candidate) => JSON.stringify(candidate)),
    )
      .map((serialized) => JSON.parse(serialized) as StructuredMemoryCandidate)
      .slice(0, 6),
  });
}

export function combineExtractionPasses(input: {
  section: Section;
  consolidated: ExtractionOutput;
  openQuestions: ExtractionOutput;
}) {
  const candidates = [...input.consolidated.candidates, ...input.openQuestions.candidates];
  const seen = new Set<string>();

  return getSectionConsolidationOutputSchema(input.section).parse({
    section: input.section,
    candidates: candidates
      .filter((candidate) => {
        const key = buildCandidateDeduplicationKey(input.section, candidate);

        if (seen.has(key)) {
          return false;
        }

        seen.add(key);
        return true;
      })
      .slice(0, 16),
  });
}
