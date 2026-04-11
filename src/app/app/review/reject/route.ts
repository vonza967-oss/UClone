import { revalidatePath } from "next/cache";

import { getCurrentUser } from "@/lib/auth/auth";
import { rejectCandidate } from "@/lib/data";
import { redirectWithNotice } from "@/lib/http";
import { logSafeActionError } from "@/lib/safe-action-errors";

export async function POST(request: Request) {
  const user = await getCurrentUser();

  if (!user) {
    return redirectWithNotice(request, "/login", "Please sign in first.", "error");
  }

  const formData = await request.formData();
  const candidateId = String(formData.get("candidateId") ?? "");

  try {
    await rejectCandidate({
      userId: user.id,
      candidateId,
    });

    revalidatePath("/app");
    revalidatePath("/app/review");

    return redirectWithNotice(request, "/app/review", "Candidate rejected.");
  } catch (error) {
    logSafeActionError("review.reject.failed", error, {
      user_id: user.id,
      candidate_id: candidateId,
    });
    return redirectWithNotice(
      request,
      "/app/review",
      "Could not reject the candidate. Please try again.",
      "error",
    );
  }
}
