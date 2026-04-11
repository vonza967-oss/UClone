import { revalidatePath } from "next/cache";

import { getCurrentUser } from "@/lib/auth/auth";
import { updateApprovedMemory } from "@/lib/data";
import { redirectWithNotice } from "@/lib/http";
import { logSafeActionError } from "@/lib/safe-action-errors";
import { ApprovedMemoryUpdateSchema } from "@/lib/schemas";

export async function POST(request: Request) {
  const user = await getCurrentUser();

  if (!user) {
    return redirectWithNotice(request, "/login", "Please sign in first.", "error");
  }

  const formData = await request.formData();

  try {
    const input = ApprovedMemoryUpdateSchema.parse({
      memoryId: formData.get("memoryId"),
      kind: formData.get("kind"),
      label: formData.get("label"),
      value: formData.get("value"),
      confidence: Number(formData.get("confidence")),
    });

    await updateApprovedMemory({
      userId: user.id,
      memoryId: input.memoryId,
      kind: input.kind,
      label: input.label,
      value: input.value,
      confidence: input.confidence,
    });

    revalidatePath("/app");
    revalidatePath("/app/profile");

    return redirectWithNotice(
      request,
      "/app/profile",
      `${input.label} was updated successfully.`,
    );
  } catch (error) {
    logSafeActionError("profile.update_memory.failed", error, {
      user_id: user.id,
    });
    return redirectWithNotice(
      request,
      "/app/profile",
      "Could not update the memory. Please try again.",
      "error",
    );
  }
}
