import { revalidatePath } from "next/cache";

import { getCurrentUser } from "@/lib/auth/auth";
import { createRawEntry } from "@/lib/data";
import { getUserFacingMessage } from "@/lib/errors";
import { queueAutomaticExtractionForSection } from "@/lib/extraction/auto";
import { enforceTextEntryRateLimit } from "@/lib/guardrails.server";
import { redirectWithNotice } from "@/lib/http";
import {
  mutationJson,
  mutationRedirect,
  sectionEntriesPath,
  wantsInAppMutationResponse,
} from "@/lib/mutation-response";
import { logProductEvent, logServerError } from "@/lib/observability";
import { RawEntryTextFormSchema } from "@/lib/schemas";
import { sentenceCase } from "@/lib/utils";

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

    let extraction: Awaited<ReturnType<typeof queueAutomaticExtractionForSection>>;

    try {
      extraction = await queueAutomaticExtractionForSection({
        userId: user.id,
        section: input.section,
      });
    } catch (error) {
      logServerError("extraction.auto_queue_failed", {
        user_id: user.id,
        entry_id: entry.id,
        section: input.section,
        error_name: error instanceof Error ? error.name : "Error",
        error_message:
          error instanceof Error
            ? error.message
            : "Automatic extraction could not be queued.",
      });

      const response = {
        ok: false,
        notice: {
          message: `${input.title} was saved as a raw entry, but extraction could not start automatically.`,
          kind: "error" as const,
          context: "text-entry",
          section: input.section,
          actionHref: `/app/entries#section-${input.section}`,
          actionLabel: "Check section",
        },
      };

      revalidatePath("/app");
      revalidatePath("/app/entries");

      if (wantsInAppMutationResponse(request)) {
        return mutationJson(response, { status: 202 });
      }

      return mutationRedirect(request, sectionEntriesPath(input.section), response);
    }

    const message =
      extraction.disposition === "noop"
        ? `${input.title} was saved as a raw entry. No new ${sentenceCase(input.section)} extraction was needed.`
        : `${input.title} was saved as a raw entry. ${sentenceCase(input.section)} extraction started automatically.`;
    const response = {
      ok: true,
      notice: {
        message,
        kind: "success" as const,
        context: "text-entry",
        section: input.section,
        actionHref: "/app/review",
        actionLabel: "Open review",
      },
      extraction,
    };

    revalidatePath("/app");
    revalidatePath("/app/entries");
    revalidatePath("/app/review");

    if (wantsInAppMutationResponse(request)) {
      return mutationJson(response);
    }

    return mutationRedirect(request, sectionEntriesPath(input.section), response);
  } catch (error) {
    const message = getUserFacingMessage(error, "Could not save the raw entry.");
    const section = String(formData.get("section") ?? "");
    const response = {
      ok: false,
      notice: {
        message,
        kind: "error" as const,
        context: "text-entry",
        section,
        actionHref: `/app/entries#section-${section}`,
        actionLabel: "Retry entry",
      },
    };

    if (wantsInAppMutationResponse(request)) {
      return mutationJson(response, { status: 400 });
    }

    return redirectWithNotice(
      request,
      sectionEntriesPath(section),
      message,
      "error",
      response.notice,
    );
  }
}
