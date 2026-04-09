import path from "node:path";
import { mkdir, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";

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

export async function persistUpload(userId: string, file: File) {
  const bytes = Buffer.from(await file.arrayBuffer());
  const safeName = sanitizeFilename(file.name);
  const storedName = `${randomUUID()}-${safeName}`;
  const userDir = path.join(process.cwd(), "storage", "uploads", userId);
  const storagePath = path.join(userDir, storedName);

  await mkdir(userDir, { recursive: true });
  await writeFile(storagePath, bytes);

  let extractedText = "";

  if (canReadAsText(file)) {
    extractedText = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  } else {
    extractedText = `Uploaded file metadata: ${file.name} (${file.type || "application/octet-stream"}, ${bytes.byteLength} bytes).`;
  }

  return {
    originalName: file.name,
    storedName,
    mimeType: file.type || "application/octet-stream",
    byteSize: bytes.byteLength,
    storagePath,
    extractedText,
    snippet: takeSnippet(extractedText, 320),
  };
}
