import { revalidatePath } from "next/cache";

import { getCurrentUser } from "@/lib/auth/auth";
import {
  isTestDataResetEnabled,
  TEST_DATA_RESET_CONFIRMATION,
} from "@/lib/alpha";
import { resetUserData } from "@/lib/data";
import { redirectWithNotice } from "@/lib/http";
import { ResetUserDataSchema } from "@/lib/schemas";

export async function POST(request: Request) {
  const user = await getCurrentUser();

  if (!user) {
    return redirectWithNotice(request, "/login", "Please sign in first.", "error");
  }

  if (!isTestDataResetEnabled()) {
    return redirectWithNotice(
      request,
      "/app",
      "Test-data reset is not enabled in this environment.",
      "error",
    );
  }

  const formData = await request.formData();

  try {
    const input = ResetUserDataSchema.parse({
      confirmation: formData.get("confirmation"),
    });

    if (input.confirmation !== TEST_DATA_RESET_CONFIRMATION) {
      throw new Error(`Type ${TEST_DATA_RESET_CONFIRMATION} to confirm the reset.`);
    }

    const summary = await resetUserData({
      userId: user.id,
    });

    revalidatePath("/app");
    revalidatePath("/app/entries");
    revalidatePath("/app/review");
    revalidatePath("/app/profile");

    return redirectWithNotice(
      request,
      "/app",
      `Test data cleared: ${summary.deletedEntries} entries, ${summary.deletedCandidates} candidates, and ${summary.deletedApprovedMemories} approved memories removed.`,
    );
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Could not reset this account's test data.";
    return redirectWithNotice(request, "/app", message, "error");
  }
}
