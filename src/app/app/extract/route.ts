import { revalidatePath } from "next/cache";

import { getCurrentUser } from "@/lib/auth/auth";
import { createExtractionJobForSection } from "@/lib/data";
import { redirectWithNotice } from "@/lib/http";
import { SectionSchema } from "@/lib/schemas";
import { sentenceCase } from "@/lib/utils";

export async function POST(request: Request) {
  const user = await getCurrentUser();

  if (!user) {
    return redirectWithNotice(request, "/login", "Please sign in first.", "error");
  }

  const formData = await request.formData();

  try {
    const section = SectionSchema.parse(formData.get("section"));
    const result = await createExtractionJobForSection(user.id, section);

    revalidatePath("/app");
    revalidatePath("/app/entries");
    revalidatePath("/app/review");

    return redirectWithNotice(
      request,
      "/app/review",
      `${sentenceCase(section)} extraction finished with ${result.candidatesCreated} candidate${result.candidatesCreated === 1 ? "" : "s"}.`,
    );
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Extraction failed.";
    return redirectWithNotice(request, "/app/entries", message, "error");
  }
}
