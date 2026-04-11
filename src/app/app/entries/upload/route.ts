import { revalidatePath } from "next/cache";

import { getCurrentUser } from "@/lib/auth/auth";
import { createRawEntry, saveUploadedFile } from "@/lib/data";
import { getErrorCode, getUserFacingMessage } from "@/lib/errors";
import { queueAutomaticExtractionForSection } from "@/lib/extraction/auto";
import { enforceUploadRateLimit } from "@/lib/guardrails.server";
import { redirectWithNotice } from "@/lib/http";
import {
  mutationJson,
  mutationRedirect,
  sectionEntriesPath,
  wantsInAppMutationResponse,
} from "@/lib/mutation-response";
import { logProductEvent, logServerError } from "@/lib/observability";
import { RawEntryUploadFormSchema } from "@/lib/schemas";
import { persistUpload, removePersistedUpload } from "@/lib/uploads";
import { sentenceCase } from "@/lib/utils";

export async function POST(request: Request) {
  const user = await getCurrentUser();

  if (!user) {
    return redirectWithNotice(request, "/login", "Please sign in first.", "error");
  }

  const formData = await request.formData();
  let persistedUpload: Awaited<ReturnType<typeof persistUpload>> | null = null;

  try {
    await enforceUploadRateLimit(user.id);

    const metadata = RawEntryUploadFormSchema.parse({
      section: formData.get("section"),
      title: formData.get("title"),
    });

    const file = formData.get("file");

    if (!(file instanceof File) || file.size === 0) {
      throw new Error("Please choose a file to upload.");
    }

    logProductEvent("upload_started", {
      user_id: user.id,
      section: metadata.section,
      file_name: file.name,
      byte_size: file.size,
      browser_mime_type: file.type || null,
    });

    persistedUpload = await persistUpload(user.id, metadata.section, file);
    const fileRecord = await saveUploadedFile({
      userId: user.id,
      section: metadata.section,
      bucketName: persistedUpload.bucketName,
      originalName: persistedUpload.originalName,
      storedName: persistedUpload.storedName,
      mimeType: persistedUpload.mimeType,
      byteSize: persistedUpload.byteSize,
      storagePath: persistedUpload.storagePath,
      extractedText: persistedUpload.extractedText,
    });

    const entry = await createRawEntry({
      userId: user.id,
      section: metadata.section,
      inputMethod: "upload",
      title: metadata.title,
      contentText: persistedUpload.extractedText,
      uploadedFileId: fileRecord.id,
      metadata: {
        bucketName: persistedUpload.bucketName,
        originalName: persistedUpload.originalName,
        mimeType: persistedUpload.mimeType,
        storagePath: persistedUpload.storagePath,
        snippet: persistedUpload.snippet,
      },
    });

    logProductEvent("upload_succeeded", {
      user_id: user.id,
      entry_id: entry.id,
      file_id: fileRecord.id,
      section: metadata.section,
      mime_type: persistedUpload.mimeType,
      byte_size: persistedUpload.byteSize,
    });

    logProductEvent("raw_entry_created", {
      user_id: user.id,
      entry_id: entry.id,
      section: metadata.section,
      input_method: "upload",
      source_type: "file",
    });

    let extraction: Awaited<ReturnType<typeof queueAutomaticExtractionForSection>>;

    try {
      extraction = await queueAutomaticExtractionForSection({
        userId: user.id,
        section: metadata.section,
      });
    } catch (error) {
      logServerError("extraction.auto_queue_failed", {
        user_id: user.id,
        entry_id: entry.id,
        file_id: fileRecord.id,
        section: metadata.section,
        storage_path: persistedUpload?.storagePath ?? null,
        error_name: error instanceof Error ? error.name : "Error",
        error_message:
          error instanceof Error
            ? error.message
            : "Automatic extraction could not be queued.",
      });

      const response = {
        ok: false,
        notice: {
          message: `${persistedUpload.originalName} was uploaded and saved as a raw entry, but extraction could not start automatically.`,
          kind: "error" as const,
          context: "upload",
          section: metadata.section,
          actionHref: `/app/entries#section-${metadata.section}`,
          actionLabel: "Check section",
        },
      };

      revalidatePath("/app");
      revalidatePath("/app/entries");

      if (wantsInAppMutationResponse(request)) {
        return mutationJson(response, { status: 202 });
      }

      return mutationRedirect(request, sectionEntriesPath(metadata.section), response);
    }

    const message =
      extraction.disposition === "noop"
        ? `${persistedUpload.originalName} was uploaded and saved as a raw entry. No new ${sentenceCase(metadata.section)} extraction was needed.`
        : `${persistedUpload.originalName} was uploaded and saved as a raw entry. ${sentenceCase(metadata.section)} extraction started automatically.`;
    const response = {
      ok: true,
      notice: {
        message,
        kind: "success" as const,
        context: "upload",
        section: metadata.section,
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

    return mutationRedirect(request, sectionEntriesPath(metadata.section), response);
  } catch (error) {
    if (persistedUpload) {
      try {
        await removePersistedUpload(user.id, persistedUpload.storagePath);
      } catch (cleanupError) {
        logServerError("upload.cleanup_failed", {
          user_id: user.id,
          storage_path: persistedUpload.storagePath,
          error_message:
            cleanupError instanceof Error ? cleanupError.message : "Upload cleanup failed.",
        });
      }
    }

    const message = getUserFacingMessage(error, "Could not upload the file.");
    const section = String(formData.get("section") ?? "");
    const file = formData.get("file");

    logProductEvent("upload_failed", {
      user_id: user.id,
      section,
      file_name: file instanceof File ? file.name : null,
      byte_size: file instanceof File ? file.size : null,
      error_code: getErrorCode(error),
      error_message: message,
    });

    const response = {
      ok: false,
      notice: {
        message,
        kind: "error" as const,
        context: "upload",
        section,
        actionHref: `/app/entries#section-${section}`,
        actionLabel: "Retry upload",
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
