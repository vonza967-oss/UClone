import { createHash } from "node:crypto";

import { LOW_CONFIDENCE_THRESHOLD, type Section } from "@/lib/constants";
import type { ApprovedMemoryRow, RawEntryRow } from "@/lib/db/schema";
import type { StructuredMemoryCandidate } from "@/lib/schemas";

export type CandidateReviewFlag = "standard" | "duplicate" | "contradiction" | "uncertain";

export function hashValue(value: string) {
  return createHash("sha1").update(value).digest("hex");
}

export function normalizeComparableText(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

export function tokenizeComparableText(value: string) {
  return normalizeComparableText(value)
    .split(" ")
    .filter((token) => token.length > 2);
}

export function getTokenOverlap(a: string, b: string) {
  const left = new Set(tokenizeComparableText(a));
  const right = new Set(tokenizeComparableText(b));

  if (left.size === 0 || right.size === 0) {
    return 0;
  }

  let overlap = 0;
  left.forEach((token) => {
    if (right.has(token)) {
      overlap += 1;
    }
  });

  return overlap / Math.max(left.size, right.size);
}

export function buildSourceSignature(entries: RawEntryRow[]) {
  return hashValue(
    entries
      .slice()
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((entry) => [entry.id, entry.contentHash, entry.updatedAt.toISOString()].join(":"))
      .join("|"),
  );
}

export function buildCandidateDeduplicationKey(
  section: Section,
  candidate: Pick<StructuredMemoryCandidate, "kind" | "label" | "value">,
) {
  return hashValue(
    [
      section,
      candidate.kind,
      normalizeComparableText(candidate.label),
      normalizeComparableText(candidate.value),
    ].join("|"),
  );
}

export function buildCandidateIdempotencyKey(
  sourceSignature: string,
  section: Section,
  candidate: Pick<StructuredMemoryCandidate, "kind" | "label" | "value">,
) {
  return hashValue(
    [sourceSignature, buildCandidateDeduplicationKey(section, candidate)].join("|"),
  );
}

export function getCandidateSignal(candidate: StructuredMemoryCandidate) {
  if (candidate.signal) {
    return candidate.signal;
  }

  if (candidate.kind === "uncertainty") {
    return "open_question" as const;
  }

  if (candidate.needs_user_confirmation || candidate.confidence < LOW_CONFIDENCE_THRESHOLD) {
    return "tentative" as const;
  }

  return "confirmed" as const;
}

export function findMergeTargetMemory(
  section: Section,
  candidate: StructuredMemoryCandidate,
  approved: ApprovedMemoryRow[],
) {
  const candidateComposite = `${candidate.label} ${candidate.value}`;
  let bestMatch: ApprovedMemoryRow | null = null;
  let bestScore = 0;

  for (const memory of approved) {
    if (memory.section !== section) {
      continue;
    }

    const score = getTokenOverlap(candidateComposite, `${memory.label} ${memory.value}`);
    if (score > bestScore) {
      bestScore = score;
      bestMatch = memory;
    }
  }

  return bestScore >= 0.24 ? bestMatch : null;
}

export function findContradictingMemoryIds(
  section: Section,
  candidate: StructuredMemoryCandidate,
  approved: ApprovedMemoryRow[],
) {
  return approved
    .filter((memory) => {
      if (memory.section !== section || memory.kind !== candidate.kind) {
        return false;
      }

      const labelOverlap = getTokenOverlap(candidate.label, memory.label);
      const valueOverlap = getTokenOverlap(candidate.value, memory.value);

      return labelOverlap >= 0.2 && valueOverlap <= 0.35;
    })
    .map((memory) => memory.id);
}

export function findApprovedMemoryContradictions(
  memories: Array<
    Pick<ApprovedMemoryRow, "id" | "section" | "kind" | "label" | "value" | "confidence">
  >,
) {
  const contradictions: Array<{
    memoryIds: string[];
    label: string;
    summary: string;
  }> = [];
  const seen = new Set<string>();

  for (let index = 0; index < memories.length; index += 1) {
    const left = memories[index];

    if (!left) {
      continue;
    }

    for (let offset = index + 1; offset < memories.length; offset += 1) {
      const right = memories[offset];

      if (!right) {
        continue;
      }

      if (left.section !== right.section || left.kind !== right.kind) {
        continue;
      }

      const labelOverlap = getTokenOverlap(left.label, right.label);
      const valueOverlap = getTokenOverlap(left.value, right.value);
      const normalizedLeftValue = normalizeComparableText(left.value);
      const normalizedRightValue = normalizeComparableText(right.value);
      const signature = [left.id, right.id].sort().join("|");

      if (
        seen.has(signature) ||
        labelOverlap < 0.28 ||
        normalizedLeftValue === normalizedRightValue ||
        valueOverlap > 0.65
      ) {
        continue;
      }

      seen.add(signature);
      contradictions.push({
        memoryIds: [left.id, right.id],
        label: left.label.length >= right.label.length ? left.label : right.label,
        summary: `${left.label}: ${left.value} / ${right.label}: ${right.value}`,
      });
    }
  }

  return contradictions;
}
