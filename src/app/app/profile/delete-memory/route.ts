import { revalidatePath } from "next/cache";

import { getCurrentUser } from "@/lib/auth/auth";
import { softDeleteApprovedMemory } from "@/lib/data";
import { redirectWithNotice } from "@/lib/http";
import { logSafeActionError } from "@/lib/safe-action-errors";

export async function POST(request: Request) {
  const user = await getCurrentUser();

  if (!user) {
    return redirectWithNotice(request, "/login", "Please sign in first.", "error");
  }

  const formData = await request.formData();
  const memoryId = String(formData.get("memoryId") ?? "");

  try {
    await softDeleteApprovedMemory({
      userId: user.id,
      memoryId,
    });

    revalidatePath("/app");
    revalidatePath("/app/profile");

    return redirectWithNotice(request, "/app/profile", "Memory deleted.");
  } catch (error) {
    logSafeActionError("profile.delete_memory.failed", error, {
      user_id: user.id,
      memory_id: memoryId,
    });
    return redirectWithNotice(
      request,
      "/app/profile",
      "Could not delete the memory. Please try again.",
      "error",
    );
  }
}
