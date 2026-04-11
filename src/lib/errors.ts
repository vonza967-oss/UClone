export type ErrorCode =
  | "auth_failed"
  | "captcha_failed"
  | "db_query_failed"
  | "db_write_failed"
  | "upload_failed"
  | "upload_too_large"
  | "upload_invalid_type"
  | "openai_request_failed"
  | "openai_response_invalid"
  | "extraction_failed"
  | "rate_limited"
  | "internal_error";

type AppErrorOptions = {
  cause?: unknown;
  metadata?: Record<string, unknown>;
};

const DEFAULT_MESSAGES: Record<ErrorCode, string> = {
  auth_failed: "We couldn't complete that authentication request.",
  captcha_failed: "Please complete the CAPTCHA challenge and try again.",
  db_query_failed: "We couldn't load the requested data.",
  db_write_failed: "We couldn't save that change.",
  upload_failed: "We couldn't finish the upload.",
  upload_too_large: "That file is too large.",
  upload_invalid_type: "That file type is not supported.",
  openai_request_failed: "Extraction couldn't finish right now.",
  openai_response_invalid: "Extraction couldn't finish right now.",
  extraction_failed: "Extraction couldn't finish right now.",
  rate_limited: "That action is happening too quickly. Please slow down and try again.",
  internal_error: "Something went wrong while handling that request.",
};

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly cause?: unknown;
  readonly metadata: Record<string, unknown>;

  constructor(code: ErrorCode, message = DEFAULT_MESSAGES[code], options: AppErrorOptions = {}) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.cause = options.cause;
    this.metadata = options.metadata ?? {};
  }
}

export function isAppError(error: unknown): error is AppError {
  return error instanceof AppError;
}

export function toAppError(
  error: unknown,
  code: ErrorCode,
  options: {
    message?: string;
    metadata?: Record<string, unknown>;
  } = {},
) {
  if (isAppError(error)) {
    return error;
  }

  return new AppError(code, options.message ?? DEFAULT_MESSAGES[code], {
    cause: error,
    metadata: options.metadata,
  });
}

export function getErrorCode(error: unknown) {
  return isAppError(error) ? error.code : "internal_error";
}

export function getErrorMetadata(error: unknown) {
  return isAppError(error) ? error.metadata : {};
}

export function getUserFacingMessage(error: unknown, fallback?: string) {
  if (isAppError(error)) {
    return error.message;
  }

  return fallback ?? DEFAULT_MESSAGES.internal_error;
}

export async function withDbQueryError<T>(
  operation: () => T,
  metadata?: Record<string, unknown>,
): Promise<Awaited<T>> {
  try {
    return await operation();
  } catch (error) {
    throw toAppError(error, "db_query_failed", { metadata });
  }
}

export async function withDbWriteError<T>(
  operation: () => T,
  metadata?: Record<string, unknown>,
): Promise<Awaited<T>> {
  try {
    return await operation();
  } catch (error) {
    throw toAppError(error, "db_write_failed", { metadata });
  }
}
