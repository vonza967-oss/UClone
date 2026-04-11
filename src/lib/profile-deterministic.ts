import { createHash } from "node:crypto";

import {
  LOW_CONFIDENCE_THRESHOLD,
  SECTION_OPTIONS,
  type ExtractionKind,
} from "@/lib/constants";
import { findApprovedMemoryContradictions } from "@/lib/memory-analysis";
import {
  ProfileSnapshotSchema,
  type ProfileSnapshot,
} from "@/lib/schemas";

export type ApprovedMemoryInput = {
  id: string;
  section: (typeof SECTION_OPTIONS)[number];
  kind: ExtractionKind;
  label: string;
  value: string;
  confidence: number;
  confidenceRationale: string;
  updatedAt: Date;
};

export function buildProfileSignature(memories: ApprovedMemoryInput[]) {
  const digest = createHash("sha1");
  digest.update(
    memories
      .map((memory) => `${memory.id}:${memory.updatedAt.toISOString()}`)
      .join("|"),
  );

  return digest.digest("hex");
}

export function buildDeterministicProfileSnapshot(
  memories: ApprovedMemoryInput[],
  sourceSignature = buildProfileSignature(memories),
): ProfileSnapshot {
  const confirmedKnowledge = memories
    .filter((memory) => memory.confidence >= LOW_CONFIDENCE_THRESHOLD)
    .map((memory) => `${memory.label}: ${memory.value}`)
    .slice(0, 8);
  const unresolvedGaps = memories
    .filter((memory) => memory.confidence < LOW_CONFIDENCE_THRESHOLD || memory.kind === "uncertainty")
    .map((memory) => `${memory.label}: ${memory.value}`)
    .slice(0, 8);
  const contradictionAlerts = findApprovedMemoryContradictions(memories)
    .map((item) => item.summary)
    .slice(0, 8);
  const groupedSections = SECTION_OPTIONS.map((section) => {
    const sectionMemories = memories.filter((memory) => memory.section === section);

    if (sectionMemories.length === 0) {
      return null;
    }

    const highlights = sectionMemories
      .map((memory) => `${memory.label}: ${memory.value}`)
      .slice(0, 5);

    return {
      section,
      narrative: sectionMemories
        .slice(0, 3)
        .map((memory) => `${memory.label}: ${memory.value}`)
        .join(" "),
      highlights,
    };
  }).filter(Boolean);

  const headline =
    memories.length === 0
      ? "No approved memories yet."
      : `Profile built from ${memories.length} approved memories across ${groupedSections.length} sections.`;

  return ProfileSnapshotSchema.parse({
    headline,
    totalApprovedMemories: memories.length,
    confirmedCount: confirmedKnowledge.length,
    unresolvedCount: unresolvedGaps.length,
    contradictionAlerts,
    sourceSignature,
    sectionSummaries: groupedSections,
    spotlight: memories
      .map((memory) => `${memory.label}: ${memory.value}`)
      .slice(0, 6),
    confirmedKnowledge,
    unresolvedGaps,
  });
}
