import { beforeEach, describe, expect, it, vi } from "vitest";

const getCurrentUserMock = vi.hoisted(() => vi.fn());
const createRawEntryMock = vi.hoisted(() => vi.fn());
const saveUploadedFileMock = vi.hoisted(() => vi.fn());
const queueAutomaticExtractionForSectionMock = vi.hoisted(() => vi.fn());
const enforceUploadRateLimitMock = vi.hoisted(() => vi.fn());
const persistUploadMock = vi.hoisted(() => vi.fn());
const removePersistedUploadMock = vi.hoisted(() => vi.fn());
const logProductEventMock = vi.hoisted(() => vi.fn());
const logServerErrorMock = vi.hoisted(() => vi.fn());
const revalidatePathMock = vi.hoisted(() => vi.fn());

vi.mock("next/cache", () => ({
  revalidatePath: revalidatePathMock,
}));

vi.mock("@/lib/auth/auth", () => ({
  getCurrentUser: getCurrentUserMock,
}));

vi.mock("@/lib/data", () => ({
  createRawEntry: createRawEntryMock,
  saveUploadedFile: saveUploadedFileMock,
}));

vi.mock("@/lib/extraction/auto", () => ({
  queueAutomaticExtractionForSection: queueAutomaticExtractionForSectionMock,
}));

vi.mock("@/lib/guardrails.server", () => ({
  enforceUploadRateLimit: enforceUploadRateLimitMock,
}));

vi.mock("@/lib/uploads", () => ({
  persistUpload: persistUploadMock,
  removePersistedUpload: removePersistedUploadMock,
}));

vi.mock("@/lib/observability", () => ({
  logProductEvent: logProductEventMock,
  logServerError: logServerErrorMock,
}));

describe("POST /app/entries/upload", () => {
  beforeEach(() => {
    getCurrentUserMock.mockReset();
    createRawEntryMock.mockReset();
    saveUploadedFileMock.mockReset();
    queueAutomaticExtractionForSectionMock.mockReset();
    enforceUploadRateLimitMock.mockReset();
    persistUploadMock.mockReset();
    removePersistedUploadMock.mockReset();
    logProductEventMock.mockReset();
    logServerErrorMock.mockReset();
    revalidatePathMock.mockReset();

    getCurrentUserMock.mockResolvedValue({
      id: "user-1",
    });
    persistUploadMock.mockResolvedValue({
      bucketName: "uclone-raw-uploads",
      originalName: "values.md",
      storedName: "stored-values.md",
      mimeType: "text/markdown",
      byteSize: 88,
      storagePath: "user-1/stored-values.md",
      extractedText:
        "I value direct feedback, thoughtful collaboration, and careful review.",
      snippet: "I value direct feedback.",
    });
    saveUploadedFileMock.mockResolvedValue({
      id: "file-1",
    });
    createRawEntryMock.mockResolvedValue({
      id: "entry-1",
    });
    queueAutomaticExtractionForSectionMock.mockResolvedValue({
      jobId: "job-1",
      status: "pending",
      candidatesCreated: 0,
      disposition: "queued",
    });
  });

  it("keeps upload save in-app and starts automatic extraction after a valid upload", async () => {
    const formData = new FormData();
    formData.set("section", "values");
    formData.set("title", "Values upload");
    formData.set(
      "file",
      new File(["# Values\n\nI value direct feedback."], "values.md", {
        type: "text/markdown",
      }),
    );

    const request = new Request("http://localhost:3200/app/entries/upload", {
      method: "POST",
      body: formData,
      headers: {
        accept: "application/json",
        "x-uclone-in-app-mutation": "1",
      },
    });

    const { POST } = await import("./route");
    const response = await POST(request);

    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
    await expect(response.json()).resolves.toMatchObject({
      ok: true,
      notice: {
        kind: "success",
        context: "upload",
        section: "values",
      },
      extraction: {
        jobId: "job-1",
        status: "pending",
        disposition: "queued",
      },
    });
    expect(persistUploadMock).toHaveBeenCalledWith(
      "user-1",
      "values",
      expect.any(File),
    );
    expect(createRawEntryMock).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "user-1",
        section: "values",
        inputMethod: "upload",
        title: "Values upload",
        uploadedFileId: "file-1",
      }),
    );
    expect(queueAutomaticExtractionForSectionMock).toHaveBeenCalledWith({
      userId: "user-1",
      section: "values",
    });
    expect(revalidatePathMock).toHaveBeenCalledWith("/app/review");
  });

  it("does not roll back a persisted upload when only automatic extraction queueing fails", async () => {
    queueAutomaticExtractionForSectionMock.mockRejectedValue(
      new Error("extraction queue unavailable"),
    );

    const formData = new FormData();
    formData.set("section", "values");
    formData.set("title", "Values upload");
    formData.set(
      "file",
      new File(["# Values\n\nI value direct feedback."], "values.md", {
        type: "text/markdown",
      }),
    );

    const request = new Request("http://localhost:3200/app/entries/upload", {
      method: "POST",
      body: formData,
      headers: {
        accept: "application/json",
        "x-uclone-in-app-mutation": "1",
      },
    });

    const { POST } = await import("./route");
    const response = await POST(request);

    expect(response.status).toBe(202);
    await expect(response.json()).resolves.toMatchObject({
      ok: false,
      notice: {
        kind: "error",
        context: "upload",
        section: "values",
      },
    });
    expect(createRawEntryMock).toHaveBeenCalledTimes(1);
    expect(removePersistedUploadMock).not.toHaveBeenCalled();
    expect(logServerErrorMock).toHaveBeenCalledWith(
      "extraction.auto_queue_failed",
      expect.objectContaining({
        entry_id: "entry-1",
        file_id: "file-1",
        section: "values",
      }),
    );
  });
});
