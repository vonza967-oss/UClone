import type { ExtractionJobRow } from "@/lib/db/schema";

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

export const ALLOWED_UPLOAD_MIME_TYPES = [
  "text/plain",
  "text/markdown",
  "text/csv",
  "application/json",
] as const;

export const ALLOWED_UPLOAD_EXTENSIONS = [
  ".txt",
  ".md",
  ".markdown",
  ".csv",
  ".json",
] as const;

const UPLOAD_EXTENSION_TO_MIME = {
  ".txt": "text/plain",
  ".md": "text/markdown",
  ".markdown": "text/markdown",
  ".csv": "text/csv",
  ".json": "application/json",
} as const;

const UPLOAD_EXTENSION_COMPATIBLE_MIME_TYPES = {
  ".txt": ["text/plain"],
  ".md": ["text/markdown", "text/plain"],
  ".markdown": ["text/markdown", "text/plain"],
  ".csv": ["text/csv", "text/plain"],
  ".json": ["application/json", "text/plain"],
} as const;

const BROWSER_DEFAULT_UPLOAD_MIME_TYPE = "application/octet-stream";

export const UPLOAD_ACCEPT_ATTRIBUTE = [
  ...ALLOWED_UPLOAD_EXTENSIONS,
  ...ALLOWED_UPLOAD_MIME_TYPES,
].join(",");

export const TEXT_ENTRY_RATE_LIMIT = {
  windowMs: 60_000,
  maxRequests: 6,
} as const;

export const UPLOAD_RATE_LIMIT = {
  windowMs: 60_000,
  maxRequests: 3,
} as const;

export const EXTRACTION_JOB_RATE_LIMIT = {
  windowMs: 60_000,
  maxRequests: 4,
} as const;

export const EXTRACTION_SECTION_COOLDOWN_MS = 15_000;

type RateLimitPolicy = {
  windowMs: number;
  maxRequests: number;
};

type UploadLike = {
  name: string;
  size: number;
  type?: string;
};

type UploadExtension = (typeof ALLOWED_UPLOAD_EXTENSIONS)[number];

type UploadValidationErrorCode =
  | "missing_file"
  | "upload_too_large"
  | "upload_invalid_type";

type UploadValidationFailure = {
  ok: false;
  code: UploadValidationErrorCode;
  message: string;
};

type UploadValidationSuccess = {
  ok: true;
  extension: UploadExtension;
  mimeType: (typeof ALLOWED_UPLOAD_MIME_TYPES)[number];
};

function isAllowedUploadExtension(value: string): value is UploadExtension {
  return ALLOWED_UPLOAD_EXTENSIONS.includes(
    value as (typeof ALLOWED_UPLOAD_EXTENSIONS)[number],
  );
}

function toUint8Array(value: ArrayBuffer | ArrayBufferView | Uint8Array) {
  if (value instanceof Uint8Array) {
    return value;
  }

  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  }

  return new Uint8Array(value);
}

function invalidUploadType(
  message = "Only UTF-8 TXT, Markdown, CSV, and JSON files are supported right now.",
): UploadValidationFailure {
  return {
    ok: false,
    code: "upload_invalid_type",
    message,
  };
}

function validateUploadContent(
  extension: UploadExtension,
  bytes: Uint8Array,
): UploadValidationFailure | null {
  if (bytes.some((value) => value === 0)) {
    return invalidUploadType();
  }

  for (const value of bytes) {
    const isAsciiControl =
      value < 32 && value !== 9 && value !== 10 && value !== 13;

    if (isAsciiControl) {
      return invalidUploadType();
    }
  }

  let decoded = "";

  try {
    decoded = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return invalidUploadType();
  }

  if (extension === ".json") {
    try {
      JSON.parse(decoded);
    } catch {
      return invalidUploadType("JSON uploads must contain valid UTF-8 JSON.");
    }
  }

  return null;
}

function normalizeFileExtension(name: string) {
  const lowerName = name.trim().toLowerCase();
  const lastDotIndex = lowerName.lastIndexOf(".");

  if (lastDotIndex < 0) {
    return "";
  }

  return lowerName.slice(lastDotIndex);
}

export function formatByteSize(bytes: number) {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(0)} MB`;
  }

  if (bytes >= 1024) {
    return `${Math.ceil(bytes / 1024)} KB`;
  }

  return `${bytes} B`;
}

export function formatRetryDelay(milliseconds: number) {
  const totalSeconds = Math.max(1, Math.ceil(milliseconds / 1000));

  if (totalSeconds < 60) {
    return `${totalSeconds} second${totalSeconds === 1 ? "" : "s"}`;
  }

  const totalMinutes = Math.ceil(totalSeconds / 60);
  return `${totalMinutes} minute${totalMinutes === 1 ? "" : "s"}`;
}

export function getUploadMimeType(file: UploadLike) {
  const extension = normalizeFileExtension(file.name);
  return isAllowedUploadExtension(extension)
    ? UPLOAD_EXTENSION_TO_MIME[extension]
    : "application/octet-stream";
}

export function validateUpload(
  file: UploadLike,
  content?: ArrayBuffer | ArrayBufferView | Uint8Array,
): UploadValidationFailure | UploadValidationSuccess {
  if (file.size <= 0) {
    return {
      ok: false as const,
      code: "missing_file",
      message: "Please choose a file to upload.",
    };
  }

  if (file.size > MAX_UPLOAD_BYTES) {
    return {
      ok: false as const,
      code: "upload_too_large",
      message: `Files must be ${formatByteSize(MAX_UPLOAD_BYTES)} or smaller.`,
    };
  }

  const extension = normalizeFileExtension(file.name);
  const mimeType = file.type?.trim().toLowerCase();

  if (!isAllowedUploadExtension(extension)) {
    return invalidUploadType();
  }

  if (
    mimeType &&
    mimeType !== BROWSER_DEFAULT_UPLOAD_MIME_TYPE &&
    !(UPLOAD_EXTENSION_COMPATIBLE_MIME_TYPES[extension] as readonly string[]).includes(
      mimeType,
    )
  ) {
    return invalidUploadType();
  }

  if (content) {
    const contentValidationError = validateUploadContent(
      extension,
      toUint8Array(content),
    );

    if (contentValidationError) {
      return contentValidationError;
    }
  }

  return {
    ok: true as const,
    extension,
    mimeType: UPLOAD_EXTENSION_TO_MIME[extension],
  };
}

export function evaluateRateLimit(
  timestamps: Date[],
  policy: RateLimitPolicy,
  now: Date = new Date(),
) {
  const windowStart = now.getTime() - policy.windowMs;
  const recent = timestamps
    .map((value) => value.getTime())
    .filter((value) => value >= windowStart)
    .sort((left, right) => left - right);

  if (recent.length < policy.maxRequests) {
    return null;
  }

  const retryAfterMs = recent[recent.length - policy.maxRequests] + policy.windowMs - now.getTime();

  return {
    retryAfterMs: Math.max(1, retryAfterMs),
    recentCount: recent.length,
  };
}

export function getExtractionSectionBackpressure(
  section: ExtractionJobRow["section"],
  jobs: Array<
    Pick<ExtractionJobRow, "id" | "section" | "status" | "createdAt" | "completedAt">
  >,
  now: Date = new Date(),
) {
  const sectionJobs = jobs
    .filter((job) => job.section === section)
    .sort((left, right) => right.createdAt.getTime() - left.createdAt.getTime());

  const activeJob = sectionJobs.find(
    (job) => job.status === "pending" || job.status === "processing",
  );

  if (activeJob) {
    return {
      disabled: true,
      jobId: activeJob.id,
      retryAfterMs: EXTRACTION_SECTION_COOLDOWN_MS,
      message: "Extraction is already running for this section.",
    };
  }

  const latestJob = sectionJobs[0];

  if (!latestJob) {
    return {
      disabled: false,
      jobId: null,
      retryAfterMs: 0,
      message: null,
    };
  }

  if (latestJob.status === "failed") {
    return {
      disabled: false,
      jobId: latestJob.id,
      retryAfterMs: 0,
      message: "The last extraction failed. You can retry this section now.",
    };
  }

  const availableAt =
    latestJob.createdAt.getTime() + EXTRACTION_SECTION_COOLDOWN_MS;
  const retryAfterMs = availableAt - now.getTime();

  if (retryAfterMs > 0) {
    return {
      disabled: true,
      jobId: latestJob.id,
      retryAfterMs,
      message: `Please wait ${formatRetryDelay(retryAfterMs)} before running this section again.`,
    };
  }

  return {
    disabled: false,
    jobId: null,
    retryAfterMs: 0,
    message: null,
  };
}
