import { revalidatePath } from "next/cache";

import { getCurrentUser } from "@/lib/auth/auth";
import { createRawEntry } from "@/lib/data";
import { getUserFacingMessage } from "@/lib/errors";
import { enforceTextEntryRateLimit } from "@/lib/guardrails.server";
import { redirectWithNotice } from "@/lib/http";
import { logProductEvent } from "@/lib/observability";
import { RawEntryTextFormSchema } from "@/lib/schemas";

export async function POST(request: Request) {
  const user = await getCurrentUser();

  if (!user) {
    return redirectWithNotice(request, "/login", "Please sign in first.", "error");
  }

  const formData = await request.formData();

  try {
    await enforceTextEntryRateLimit(user.id);

    const input = RawEntryTextFormSchema.parse({
      section: formData.get("section"),
      title: formData.get("title"),
      inputMethod: formData.get("inputMethod"),
      content: formData.get("content"),
    });

    const entry = await createRawEntry({
      userId: user.id,
      section: input.section,
      inputMethod: input.inputMethod,
      title: input.title,
      contentText: input.content,
    });

    logProductEvent("raw_entry_created", {
      user_id: user.id,
      entry_id: entry.id,
      section: input.section,
      input_method: input.inputMethod,
      source_type: "text",
    });

    revalidatePath("/app");
    revalidatePath("/app/entries");
    return redirectWithNotice(
      request,
      "/app/entries",
      `${input.title} was saved as a raw entry.`,
    );
  } catch (error) {
    const message = getUserFacingMessage(error, "Could not save the raw entry.");
    const section = String(formData.get("section") ?? "");
    return redirectWithNotice(
      request,
      `/app/entries#section-${section}`,
      message,
      "error",
      {
        context: "text-entry",
        section,
        actionHref: `/app/entries#section-${section}`,
        actionLabel: "Retry entry",
      },
    );
  }
}
