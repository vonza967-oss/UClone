import { describe, expect, it } from "vitest";

import {
  EXTRACTION_JOB_RATE_LIMIT,
  MAX_UPLOAD_BYTES,
  evaluateRateLimit,
  getExtractionSectionBackpressure,
  validateUpload,
} from "@/lib/guardrails";

describe("guardrails", () => {
  it("rejects oversized uploads with a clear validation message", () => {
    const result = validateUpload({
      name: "notes.txt",
      size: MAX_UPLOAD_BYTES + 1,
      type: "text/plain",
    });

    expect(result).toMatchObject({
      ok: false,
      code: "upload_too_large",
      message: expect.stringContaining("smaller"),
    });
  });

  it("rejects unsupported upload types", () => {
    const result = validateUpload({
      name: "notes.pdf",
      size: 1024,
      type: "application/pdf",
    });

    expect(result).toMatchObject({
      ok: false,
      code: "upload_invalid_type",
    });
  });

  it("rejects unsupported extensions even when the browser sends no MIME type", () => {
    const result = validateUpload({
      name: "notes.pdf",
      size: 1024,
      type: "",
    });

    expect(result).toMatchObject({
      ok: false,
      code: "upload_invalid_type",
    });
  });

  it("rejects binary content even when the extension looks allowed", () => {
    const result = validateUpload(
      {
        name: "notes.txt",
        size: 4,
        type: "text/plain",
      },
      new Uint8Array([0x68, 0x69, 0x00, 0x21]),
    );

    expect(result).toMatchObject({
      ok: false,
      code: "upload_invalid_type",
    });
  });

  it("rejects invalid JSON payloads for .json uploads", () => {
    const result = validateUpload(
      {
        name: "notes.json",
        size: 13,
        type: "application/json",
      },
      new TextEncoder().encode("{not json..."),
    );

    expect(result).toMatchObject({
      ok: false,
      code: "upload_invalid_type",
      message: expect.stringContaining("JSON"),
    });
  });

  it("accepts markdown uploads when the browser serializes them as application/octet-stream", () => {
    const result = validateUpload(
      {
        name: "notes.md",
        size: 29,
        type: "application/octet-stream",
      },
      new TextEncoder().encode("# Notes\n\nI value direct feedback."),
    );

    expect(result).toMatchObject({
      ok: true,
      extension: ".md",
      mimeType: "text/markdown",
    });
  });

  it("detects burst rate limits", () => {
    const now = new Date("2026-04-10T10:00:00.000Z");
    const timestamps = [
      new Date("2026-04-10T09:59:10.000Z"),
      new Date("2026-04-10T09:59:25.000Z"),
      new Date("2026-04-10T09:59:40.000Z"),
      new Date("2026-04-10T09:59:55.000Z"),
    ];

    const result = evaluateRateLimit(
      timestamps,
      EXTRACTION_JOB_RATE_LIMIT,
      now,
    );

    expect(result).toMatchObject({
      recentCount: 4,
    });
    expect(result?.retryAfterMs).toBeGreaterThan(0);
  });

  it("adds per-section extraction backpressure for recent jobs", () => {
    const now = new Date("2026-04-10T10:00:10.000Z");
    const result = getExtractionSectionBackpressure(
      "values",
      [
        {
          id: "job-1",
          section: "values",
          status: "completed",
          createdAt: new Date("2026-04-10T10:00:00.000Z"),
          completedAt: new Date("2026-04-10T10:00:05.000Z"),
        },
      ],
      now,
    );

    expect(result).toMatchObject({
      disabled: true,
      jobId: "job-1",
    });
    expect(result.message).toContain("Please wait");
  });
});
