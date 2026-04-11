import "server-only";

type LogLevel = "info" | "error";

export const PRODUCT_EVENT_NAMES = [
  "sign_in",
  "raw_entry_created",
  "upload_started",
  "upload_succeeded",
  "upload_failed",
  "extraction_completed",
  "candidate_approved",
  "profile_viewed",
  "data_reset",
] as const;

export type ProductEventName = (typeof PRODUCT_EVENT_NAMES)[number];

function normalizeLogValue(value: unknown): unknown {
  if (value === undefined) {
    return undefined;
  }

  if (value instanceof Date) {
    return value.toISOString();
  }

  if (Array.isArray(value)) {
    return value.map((item) => normalizeLogValue(item));
  }

  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        .map(([key, item]) => [key, normalizeLogValue(item)])
        .filter((entry) => entry[1] !== undefined),
    );
  }

  return value;
}

function writeStructuredLog(
  level: LogLevel,
  event: string,
  payload: Record<string, unknown> = {},
) {
  const normalizedPayload = normalizeLogValue(payload);
  const line = JSON.stringify({
    timestamp: new Date().toISOString(),
    level,
    service: "uclone-core",
    event,
    ...(normalizedPayload && typeof normalizedPayload === "object"
      ? normalizedPayload
      : {}),
  });

  if (level === "error") {
    console.error(line);
    return;
  }

  console.info(line);
}

export function logServerInfo(event: string, payload?: Record<string, unknown>) {
  writeStructuredLog("info", event, payload);
}

export function logServerError(event: string, payload?: Record<string, unknown>) {
  writeStructuredLog("error", event, payload);
}

export function logProductEvent(
  event: ProductEventName,
  payload?: Record<string, unknown>,
) {
  writeStructuredLog("info", `product.${event}`, payload);
}
