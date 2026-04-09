import { revalidatePath } from "next/cache";

import { getCurrentUser } from "@/lib/auth/auth";
import { rejectCandidate } from "@/lib/data";
import { redirectWithNotice } from "@/lib/http";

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
    const message =
      error instanceof Error ? error.message : "Could not reject the candidate.";
    return redirectWithNotice(request, "/app/review", message, "error");
  }
}
