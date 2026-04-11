import "server-only";

import { randomUUID } from "node:crypto";

import {
  getErrorCode,
  getErrorMetadata,
} from "@/lib/errors";
import { logServerError } from "@/lib/observability";

export function logSafeActionError(
  event: string,
  error: unknown,
  metadata: Record<string, unknown> = {},
) {
  const runId = randomUUID();

  logServerError(event, {
    run_id: runId,
    error_code: getErrorCode(error),
    error_name: error instanceof Error ? error.name : "Error",
    error_message: error instanceof Error ? error.message : String(error),
    error_stack: error instanceof Error ? error.stack : undefined,
    ...getErrorMetadata(error),
    ...metadata,
  });

  return runId;
}
