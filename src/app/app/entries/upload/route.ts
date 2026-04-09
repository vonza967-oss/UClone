import { revalidatePath } from "next/cache";

import { getCurrentUser } from "@/lib/auth/auth";
import { createRawEntry, saveUploadedFile } from "@/lib/data";
import { redirectWithNotice } from "@/lib/http";
import { RawEntryUploadFormSchema } from "@/lib/schemas";
import { persistUpload } from "@/lib/uploads";

export async function POST(request: Request) {
  const user = await getCurrentUser();

  if (!user) {
    return redirectWithNotice(request, "/login", "Please sign in first.", "error");
  }

  const formData = await request.formData();

  try {
    const metadata = RawEntryUploadFormSchema.parse({
      section: formData.get("section"),
      title: formData.get("title"),
    });

    const file = formData.get("file");

    if (!(file instanceof File) || file.size === 0) {
      throw new Error("Please choose a file to upload.");
    }

    const persisted = await persistUpload(user.id, file);
    const fileRecord = await saveUploadedFile({
      userId: user.id,
      section: metadata.section,
      originalName: persisted.originalName,
      storedName: persisted.storedName,
      mimeType: persisted.mimeType,
      byteSize: persisted.byteSize,
      storagePath: persisted.storagePath,
      extractedText: persisted.extractedText,
    });

    await createRawEntry({
      userId: user.id,
      section: metadata.section,
      inputMethod: "upload",
      title: metadata.title,
      contentText: persisted.extractedText,
      uploadedFileId: fileRecord.id,
      metadata: {
        originalName: persisted.originalName,
        mimeType: persisted.mimeType,
        snippet: persisted.snippet,
      },
    });

    revalidatePath("/app");
    revalidatePath("/app/entries");
    return redirectWithNotice(
      request,
      "/app/entries",
      `${persisted.originalName} was uploaded and saved as a raw entry.`,
    );
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Could not upload the file.";
    return redirectWithNotice(request, "/app/entries", message, "error");
  }
}
