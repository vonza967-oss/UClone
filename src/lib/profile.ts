import { createHash } from "node:crypto";

import { zodTextFormat } from "openai/helpers/zod";

import { SECTION_OPTIONS, type ExtractionKind } from "@/lib/constants";
import {
  getOpenAIClient,
  getPrimaryModel,
} from "@/lib/openai/client";
import {
  ProfileSnapshotContentSchema,
  ProfileSnapshotSchema,
  type ProfileSnapshot,
} from "@/lib/schemas";

type ApprovedMemoryInput = {
  id: string;
  section: (typeof SECTION_OPTIONS)[number];
  kind: ExtractionKind;
  label: string;
  value: string;
  confidence: number;
  updatedAt: Date;
};

function buildSignature(memories: ApprovedMemoryInput[]) {
  const digest = createHash("sha1");
  digest.update(
    memories
      .map((memory) => `${memory.id}:${memory.updatedAt.toISOString()}`)
      .join("|"),
  );

  return digest.digest("hex");
}

function buildDeterministicProfileSnapshot(
  memories: ApprovedMemoryInput[],
  sourceSignature: string,
): ProfileSnapshot {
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
    sourceSignature,
    sectionSummaries: groupedSections,
    spotlight: memories
      .map((memory) => `${memory.label}: ${memory.value}`)
      .slice(0, 6),
  });
}

async function buildProfileSnapshotWithOpenAI(
  memories: ApprovedMemoryInput[],
  sourceSignature: string,
): Promise<ProfileSnapshot> {
  const response = await getOpenAIClient().responses.parse({
    model: getPrimaryModel(),
    input: [
      {
        role: "system",
        content:
          "You synthesize a profile snapshot for a self-modeling web app. Use only the approved memories provided. Do not invent facts, merge conflicting items silently, or reference unapproved material. Keep the headline concise, section narratives grounded, and spotlight items short.",
      },
      {
        role: "user",
        content: JSON.stringify({
          approved_memories: memories.map((memory) => ({
            id: memory.id,
            section: memory.section,
            kind: memory.kind,
            label: memory.label,
            value: memory.value,
            confidence: memory.confidence,
            updated_at: memory.updatedAt.toISOString(),
          })),
        }),
      },
    ],
    text: {
      format: zodTextFormat(ProfileSnapshotContentSchema, "uclone_profile_snapshot"),
    },
  });

  return ProfileSnapshotSchema.parse({
    ...ProfileSnapshotContentSchema.parse(response.output_parsed),
    sourceSignature,
  });
}

export async function buildProfileSnapshot(
  memories: ApprovedMemoryInput[],
): Promise<ProfileSnapshot> {
  const sourceSignature = buildSignature(memories);

  if (memories.length === 0 || !process.env.OPENAI_API_KEY) {
    return buildDeterministicProfileSnapshot(memories, sourceSignature);
  }

  try {
    return await buildProfileSnapshotWithOpenAI(memories, sourceSignature);
  } catch {
    return buildDeterministicProfileSnapshot(memories, sourceSignature);
  }
}
