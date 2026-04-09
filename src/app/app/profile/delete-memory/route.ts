import { revalidatePath } from "next/cache";

import { getCurrentUser } from "@/lib/auth/auth";
import { softDeleteApprovedMemory } from "@/lib/data";
import { redirectWithNotice } from "@/lib/http";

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
    const message =
      error instanceof Error ? error.message : "Could not delete the memory.";
    return redirectWithNotice(request, "/app/profile", message, "error");
  }
}
