import { revalidatePath } from "next/cache";

import { getCurrentUser } from "@/lib/auth/auth";
import { mergeCandidateIntoApprovedMemory } from "@/lib/data";
import { redirectWithNotice } from "@/lib/http";
import { CandidateMergeSchema } from "@/lib/schemas";

export async function POST(request: Request) {
  const user = await getCurrentUser();

  if (!user) {
    return redirectWithNotice(request, "/login", "Please sign in first.", "error");
  }

  const formData = await request.formData();

  try {
    const input = CandidateMergeSchema.parse({
      candidateId: formData.get("candidateId"),
      targetMemoryId: formData.get("targetMemoryId"),
      kind: formData.get("kind"),
      label: formData.get("label"),
      value: formData.get("value"),
      confidence: Number(formData.get("confidence")),
    });

    await mergeCandidateIntoApprovedMemory({
      userId: user.id,
      candidateId: input.candidateId,
      targetMemoryId: input.targetMemoryId,
      kind: input.kind,
      label: input.label,
      value: input.value,
      confidence: input.confidence,
    });

    revalidatePath("/app");
    revalidatePath("/app/review");
    revalidatePath("/app/profile");

    return redirectWithNotice(
      request,
      "/app/review",
      `${input.label} was merged into approved memory.`,
    );
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Could not merge the candidate.";
    return redirectWithNotice(request, "/app/review", message, "error");
  }
}
