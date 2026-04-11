import { revalidatePath } from "next/cache";

import { getCurrentUser } from "@/lib/auth/auth";
import { approveCandidate } from "@/lib/data";
import { redirectWithNotice } from "@/lib/http";
import { logSafeActionError } from "@/lib/safe-action-errors";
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

    await approveCandidate({
      userId: user.id,
      candidateId: input.candidateId,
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
      `${input.label} was approved and added to long-term memory.`,
    );
  } catch (error) {
    logSafeActionError("review.approve.failed", error, {
      user_id: user.id,
    });
    return redirectWithNotice(
      request,
      "/app/review",
      "Could not approve the candidate. Please try again.",
      "error",
    );
  }
}
