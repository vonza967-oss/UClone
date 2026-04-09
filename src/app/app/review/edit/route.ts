import { revalidatePath } from "next/cache";

import { getCurrentUser } from "@/lib/auth/auth";
import { updatePendingCandidate } from "@/lib/data";
import { redirectWithNotice } from "@/lib/http";
import { CandidateReviewSchema } from "@/lib/schemas";

export async function POST(request: Request) {
  const user = await getCurrentUser();

  if (!user) {
    return redirectWithNotice(request, "/login", "Please sign in first.", "error");
  }

  const formData = await request.formData();

  try {
    const input = CandidateReviewSchema.parse({
      candidateId: formData.get("candidateId"),
      kind: formData.get("kind"),
      label: formData.get("label"),
      value: formData.get("value"),
      confidence: Number(formData.get("confidence")),
    });

    await updatePendingCandidate({
      userId: user.id,
      candidateId: input.candidateId,
      kind: input.kind,
      label: input.label,
      value: input.value,
      confidence: input.confidence,
    });

    revalidatePath("/app");
    revalidatePath("/app/review");

    return redirectWithNotice(request, "/app/review", `${input.label} edits were saved.`);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Could not save the candidate edits.";
    return redirectWithNotice(request, "/app/review", message, "error");
  }
}
