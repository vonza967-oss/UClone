import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const processPendingExtractionJobsMock = vi.hoisted(() => vi.fn());
const processPendingEmbeddingJobsMock = vi.hoisted(() => vi.fn());
const getServerEnvMock = vi.hoisted(() => vi.fn());
const logServerErrorMock = vi.hoisted(() => vi.fn());
const logServerInfoMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/data", () => ({
  processPendingExtractionJobs: processPendingExtractionJobsMock,
}));

vi.mock("@/lib/embeddings/jobs", () => ({
  processPendingEmbeddingJobs: processPendingEmbeddingJobsMock,
}));

vi.mock("@/lib/env", () => ({
  getServerEnv: getServerEnvMock,
}));

vi.mock("@/lib/observability", () => ({
  logServerError: logServerErrorMock,
  logServerInfo: logServerInfoMock,
}));

describe("internal worker route", () => {
  beforeEach(() => {
    vi.resetModules();
    processPendingExtractionJobsMock.mockReset();
    processPendingEmbeddingJobsMock.mockReset();
    getServerEnvMock.mockReset();
    logServerErrorMock.mockReset();
    logServerInfoMock.mockReset();
    vi.stubEnv("NODE_ENV", "test");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("fails safely with 503 when worker configuration is invalid", async () => {
    getServerEnvMock.mockImplementation(() => {
      throw new Error("CRON_SECRET is missing.");
    });

    const { GET } = await import("@/app/api/internal/jobs/route");
    const response = await GET(new Request("https://uclone.local/api/internal/jobs"));

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({
      ok: false,
      error: "Worker configuration is invalid.",
    });
  });

  it("runs jobs when a valid bearer token is provided", async () => {
    getServerEnvMock.mockReturnValue({
      CRON_SECRET: "worker-secret-1234",
    });
    processPendingExtractionJobsMock.mockResolvedValue({
      processedJobs: 2,
      candidatesCreated: 5,
    });
    processPendingEmbeddingJobsMock.mockResolvedValue({
      processedJobs: 3,
    });

    const { POST } = await import("@/app/api/internal/jobs/route");
    const response = await POST(
      new Request("https://uclone.local/api/internal/jobs", {
        method: "POST",
        headers: {
          authorization: "Bearer worker-secret-1234",
        },
      }),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      ok: true,
      extractionProcessedJobs: 2,
      extractionCandidatesCreated: 5,
      embeddingProcessedJobs: 3,
    });
  });

  it("keeps worker failure responses stable while logging details", async () => {
    getServerEnvMock.mockReturnValue({
      CRON_SECRET: "worker-secret-1234",
    });
    processPendingExtractionJobsMock.mockRejectedValue(
      new Error("database relation internal_jobs does not exist"),
    );

    const { POST } = await import("@/app/api/internal/jobs/route");
    const response = await POST(
      new Request("https://uclone.local/api/internal/jobs", {
        method: "POST",
        headers: {
          authorization: "Bearer worker-secret-1234",
        },
      }),
    );

    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toMatchObject({
      ok: false,
      error: "Worker run failed. Check the server logs for this run id.",
    });
    expect(logServerErrorMock).toHaveBeenCalledWith(
      "worker.jobs.failed",
      expect.objectContaining({
        error_message: "database relation internal_jobs does not exist",
      }),
    );
  });
});
