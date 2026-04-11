import { randomUUID } from "node:crypto";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { buildNoticeHref } from "@/lib/utils";

const extractMemoryCandidatesMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/extraction/service", () => ({
  extractMemoryCandidates: extractMemoryCandidatesMock,
  getExtractionPipelineModel: () => "observability-test-model",
}));

describe("observability baseline", () => {
  const originalProvider = process.env.EXTRACTION_PROVIDER;
  const originalPgliteDataDir = process.env.PGLITE_DATA_DIR;
  const originalDatabaseUrl = process.env.DATABASE_URL;

  beforeEach(() => {
    extractMemoryCandidatesMock.mockReset();
    process.env.EXTRACTION_PROVIDER = "openai";
    process.env.PGLITE_DATA_DIR = "memory://";
    delete process.env.DATABASE_URL;
    vi.resetModules();
    (
      globalThis as typeof globalThis & {
        __ucloneDbPromise?: unknown;
      }
    ).__ucloneDbPromise = undefined;
  });

  afterEach(() => {
    process.env.EXTRACTION_PROVIDER = originalProvider;
    process.env.PGLITE_DATA_DIR = originalPgliteDataDir;
    process.env.DATABASE_URL = originalDatabaseUrl;
    (
      globalThis as typeof globalThis & {
        __ucloneDbPromise?: unknown;
      }
    ).__ucloneDbPromise = undefined;
    vi.restoreAllMocks();
  });

  it("keeps the private alpha funnel event names stable", async () => {
    const { PRODUCT_EVENT_NAMES } = await import("@/lib/observability");

    expect(PRODUCT_EVENT_NAMES).toEqual(
      expect.arrayContaining([
        "sign_in",
        "raw_entry_created",
        "upload_started",
        "upload_succeeded",
        "upload_failed",
        "extraction_completed",
        "candidate_approved",
        "profile_viewed",
      ]),
    );
  });

  it("records a safe extraction failure with job id and error code", async () => {
    const { AppError } = await import("@/lib/errors");
    extractMemoryCandidatesMock.mockRejectedValue(
      new AppError("openai_request_failed", undefined, {
        metadata: {
          requestId: "req_obs_123",
        },
      }),
    );

    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { getDb } = await import("@/lib/db/client");
    const { authUsers, extractionJobs, users } = await import("@/lib/db/schema");
    const {
      createExtractionJobForSection,
      createRawEntry,
      processPendingExtractionJobs,
    } = await import("@/lib/data");
    const db = await getDb();
    const userId = randomUUID();

    await db.insert(authUsers).values({ id: userId });
    await db.insert(users).values({
      id: userId,
      name: "Observability User",
      email: `observability-${userId}@example.com`,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    await createRawEntry({
      userId,
      section: "values",
      inputMethod: "write",
      title: "Working style",
      contentText: "I value clarity and evidence-backed decisions.",
    });

    const queued = await createExtractionJobForSection(userId, "values");

    expect(queued.status).toBe("pending");

    await expect(processPendingExtractionJobs()).rejects.toMatchObject({
      code: "openai_request_failed",
      message: "Extraction couldn't finish right now.",
    });

    const storedJobs = await db.select().from(extractionJobs);
    const failedJob = storedJobs[0];

    expect(failedJob?.status).toBe("failed");
    expect(failedJob?.errorMessage).toBe("Extraction couldn't finish right now.");
    expect(failedJob?.failureDetails).toMatchObject({
      errorCode: "openai_request_failed",
      requestId: "req_obs_123",
    });

    const parsedLogs = consoleErrorSpy.mock.calls.flatMap(([line]) => {
      if (typeof line !== "string") {
        return [];
      }

      return [JSON.parse(line) as Record<string, unknown>];
    });

    expect(parsedLogs).toContainEqual(
      expect.objectContaining({
        event: "extraction.job",
        job_id: failedJob?.id,
        error_code: "openai_request_failed",
      }),
    );
  });

  it("builds notice links with an optional job-details action", () => {
    expect(
      buildNoticeHref("/app/review", "Extraction failed.", "error", {
        actionHref: "/app?job=abc123#job-abc123",
        actionLabel: "View job details",
      }),
    ).toContain("noticeActionHref=%2Fapp%3Fjob%3Dabc123%23job-abc123");
  });
});
