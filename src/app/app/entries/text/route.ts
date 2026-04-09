import { revalidatePath } from "next/cache";

import { getCurrentUser } from "@/lib/auth/auth";
import { createRawEntry } from "@/lib/data";
import { redirectWithNotice } from "@/lib/http";
import { RawEntryTextFormSchema } from "@/lib/schemas";

export async function POST(request: Request) {
  const user = await getCurrentUser();

  if (!user) {
    return redirectWithNotice(request, "/login", "Please sign in first.", "error");
  }

  const formData = await request.formData();

  try {
    const input = RawEntryTextFormSchema.parse({
      section: formData.get("section"),
      title: formData.get("title"),
      inputMethod: formData.get("inputMethod"),
      content: formData.get("content"),
    });

    await createRawEntry({
      userId: user.id,
      section: input.section,
      inputMethod: input.inputMethod,
      title: input.title,
      contentText: input.content,
    });

    revalidatePath("/app");
    revalidatePath("/app/entries");
    return redirectWithNotice(
      request,
      "/app/entries",
      `${input.title} was saved as a raw entry.`,
    );
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Could not save the raw entry.";
    return redirectWithNotice(request, "/app/entries", message, "error");
  }
}
