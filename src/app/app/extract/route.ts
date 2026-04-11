import { revalidatePath } from "next/cache";

import { getCurrentUser } from "@/lib/auth/auth";
import { createExtractionJobForSection } from "@/lib/data";
import { getErrorMetadata, getUserFacingMessage } from "@/lib/errors";
import { enforceExtractionJobBackpressure } from "@/lib/guardrails.server";
import { redirectWithNotice } from "@/lib/http";
import { SectionSchema } from "@/lib/schemas";
import { sentenceCase } from "@/lib/utils";

export const maxDuration = 60;

export async function POST(request: Request) {
  const user = await getCurrentUser();

  if (!user) {
    return redirectWithNotice(request, "/login", "Please sign in first.", "error");
  }

  const formData = await request.formData();

  try {
    const section = SectionSchema.parse(formData.get("section"));
    await enforceExtractionJobBackpressure(user.id, section);
    const result = await createExtractionJobForSection(user.id, section);

    revalidatePath("/app");
    revalidatePath("/app/entries");
    revalidatePath("/app/review");

    const notice =
      result.disposition === "noop"
        ? `No new ${sentenceCase(section)} entries needed extraction.`
        : result.disposition === "existing"
          ? `${sentenceCase(section)} extraction is already ${result.status}.`
          : result.disposition === "requeued"
            ? `${sentenceCase(section)} extraction was queued again after a failure.`
            : `${sentenceCase(section)} extraction was queued for background processing.`;

    return redirectWithNotice(
      request,
      result.jobId ? `/app?job=${result.jobId}#job-${result.jobId}` : "/app/entries",
      notice,
    );
  } catch (error) {
    const section =
      typeof formData.get("section") === "string" ? String(formData.get("section")) : "";
    const metadata = getErrorMetadata(error);
    const jobId = typeof metadata.jobId === "string" ? metadata.jobId : null;
    const message = getUserFacingMessage(
      error,
      "Extraction couldn't finish right now.",
    );

    return redirectWithNotice(
      request,
      `/app/entries#section-${section}`,
      message,
      "error",
      {
        context: "extract",
        section,
        actionHref: jobId
          ? `/app?job=${jobId}#job-${jobId}`
          : `/app/entries#section-${section}`,
        actionLabel: jobId ? "View job details" : "Retry extraction",
      },
    );
  }
}
