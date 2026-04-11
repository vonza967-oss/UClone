import "server-only";

import { randomUUID } from "node:crypto";

import { SUPABASE_UPLOAD_BUCKET } from "@/lib/constants";
import type { Section } from "@/lib/constants";
import { AppError } from "@/lib/errors";
import { validateUpload } from "@/lib/guardrails";
import { logServerInfo } from "@/lib/observability";
import { getSupabaseUserClientForUser } from "@/lib/supabase/user";
import { takeSnippet } from "@/lib/utils";

function sanitizeFilename(filename: string) {
  return filename.replace(/[^a-zA-Z0-9._-]/g, "-").replace(/-+/g, "-");
}

function canReadAsText(file: File) {
  return (
    file.type.startsWith("text/") ||
    /\.(txt|md|json|csv|log)$/i.test(file.name)
  );
}

function assertOwnedStoragePath(userId: string, storagePath: string) {
  if (!storagePath.startsWith(`${userId}/`)) {
    throw new AppError("upload_failed", "The upload path did not match the signed-in user.");
  }
}

export async function persistUpload(userId: string, section: Section, file: File) {
  const bytes = Buffer.from(await file.arrayBuffer());
  const validation = validateUpload(file, bytes);

  if (!validation.ok) {
    if (validation.code === "upload_too_large") {
      throw new AppError("upload_too_large", validation.message);
    }

    if (validation.code === "upload_invalid_type") {
      throw new AppError("upload_invalid_type", validation.message);
    }

    throw new Error(validation.message);
  }

  const safeName = sanitizeFilename(file.name);
  const storedName = `${randomUUID()}-${safeName}`;
  const storagePath = `${userId}/${storedName}`;
  const mimeType = validation.mimeType;
  assertOwnedStoragePath(userId, storagePath);

  const supabase = await getSupabaseUserClientForUser(userId);
  const { error } = await supabase.storage
    .from(SUPABASE_UPLOAD_BUCKET)
    .upload(storagePath, bytes, {
      contentType: mimeType,
      upsert: false,
    });

  if (error) {
    throw new AppError("upload_failed", undefined, {
      cause: error,
    });
  }

  let extractedText = "";

  if (canReadAsText(file)) {
    extractedText = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  } else {
    extractedText = `Uploaded file metadata: ${file.name} (${file.type || "application/octet-stream"}, ${bytes.byteLength} bytes).`;
  }

  logServerInfo("upload.file.persisted", {
    user_id: userId,
    section,
    bucket_name: SUPABASE_UPLOAD_BUCKET,
    mime_type: mimeType,
    byte_size: bytes.byteLength,
    source_type: canReadAsText(file) ? "text_like" : "binary_like",
  });

  return {
    bucketName: SUPABASE_UPLOAD_BUCKET,
    originalName: file.name,
    storedName,
    mimeType,
    byteSize: bytes.byteLength,
    storagePath,
    extractedText,
    snippet: takeSnippet(extractedText, 320),
  };
}

export async function removePersistedUpload(userId: string, storagePath: string) {
  assertOwnedStoragePath(userId, storagePath);

  const supabase = await getSupabaseUserClientForUser(userId);
  const { error } = await supabase.storage
    .from(SUPABASE_UPLOAD_BUCKET)
    .remove([storagePath]);

  if (error) {
    throw new AppError("upload_failed", "The uploaded file could not be cleaned up safely.", {
      cause: error,
    });
  }
}
