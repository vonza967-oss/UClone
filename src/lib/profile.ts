import {
  canUseOpenAIResponses,
  getOpenAIModel,
  parseStructuredResponse,
} from "@/lib/openai/service";
import {
  buildDeterministicProfileSnapshot,
  buildProfileSignature,
  type ApprovedMemoryInput,
} from "@/lib/profile-deterministic";
import {
  ProfileSnapshotContentSchema,
  ProfileSnapshotSchema,
  type ProfileSnapshot,
} from "@/lib/schemas";

async function buildProfileSnapshotWithOpenAI(
  memories: ApprovedMemoryInput[],
  sourceSignature: string,
): Promise<ProfileSnapshot> {
  const parsed = await parseStructuredResponse({
    model: getOpenAIModel(),
    schema: ProfileSnapshotContentSchema,
    schemaName: "uclone_profile_snapshot",
    input: [
      {
        role: "system",
        content:
          "You synthesize a profile snapshot for a self-modeling web app. Use only the approved memories provided. Do not invent facts, merge conflicting items silently, or reference unapproved material. Keep the headline concise, section narratives grounded, and spotlight items short. Separate confirmed knowledge from unresolved gaps by using confidence and uncertainty signals conservatively, and call out contradictionAlerts when approved memories appear to conflict.",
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
            confidence_rationale: memory.confidenceRationale,
            updated_at: memory.updatedAt.toISOString(),
          })),
        }),
      },
    ],
  });

  return ProfileSnapshotSchema.parse({
    ...parsed,
    sourceSignature,
  });
}

export async function buildProfileSnapshot(
  memories: ApprovedMemoryInput[],
): Promise<ProfileSnapshot> {
  const sourceSignature = buildProfileSignature(memories);

  if (memories.length === 0 || !canUseOpenAIResponses()) {
    return buildDeterministicProfileSnapshot(memories, sourceSignature);
  }

  try {
    return await buildProfileSnapshotWithOpenAI(memories, sourceSignature);
  } catch {
    return buildDeterministicProfileSnapshot(memories, sourceSignature);
  }
}

export { buildDeterministicProfileSnapshot, type ApprovedMemoryInput };
