import { beforeEach, describe, expect, it, vi } from "vitest";

const getCurrentUserMock = vi.hoisted(() => vi.fn());
const createRawEntryMock = vi.hoisted(() => vi.fn());
const queueAutomaticExtractionForSectionMock = vi.hoisted(() => vi.fn());
const enforceTextEntryRateLimitMock = vi.hoisted(() => vi.fn());
const logProductEventMock = vi.hoisted(() => vi.fn());
const revalidatePathMock = vi.hoisted(() => vi.fn());

vi.mock("next/cache", () => ({
  revalidatePath: revalidatePathMock,
}));

vi.mock("@/lib/auth/auth", () => ({
  getCurrentUser: getCurrentUserMock,
}));

vi.mock("@/lib/data", () => ({
  createRawEntry: createRawEntryMock,
}));

vi.mock("@/lib/extraction/auto", () => ({
  queueAutomaticExtractionForSection: queueAutomaticExtractionForSectionMock,
}));

vi.mock("@/lib/guardrails.server", () => ({
  enforceTextEntryRateLimit: enforceTextEntryRateLimitMock,
}));

vi.mock("@/lib/observability", () => ({
  logProductEvent: logProductEventMock,
}));

describe("POST /app/entries/text", () => {
  beforeEach(() => {
    getCurrentUserMock.mockReset();
    createRawEntryMock.mockReset();
    queueAutomaticExtractionForSectionMock.mockReset();
    enforceTextEntryRateLimitMock.mockReset();
    logProductEventMock.mockReset();
    revalidatePathMock.mockReset();

    getCurrentUserMock.mockResolvedValue({
      id: "user-1",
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

  it("keeps text-entry save in-app and starts automatic extraction", async () => {
    const formData = new FormData();
    formData.set("section", "values");
    formData.set("title", "Working style");
    formData.set("inputMethod", "write");
    formData.set(
      "content",
      "I value direct feedback and thoughtful collaboration in my work.",
    );

    const request = new Request("http://localhost:3200/app/entries/text", {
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
        context: "text-entry",
        section: "values",
      },
      extraction: {
        jobId: "job-1",
        status: "pending",
        disposition: "queued",
      },
    });
    expect(createRawEntryMock).toHaveBeenCalledWith({
      userId: "user-1",
      section: "values",
      inputMethod: "write",
      title: "Working style",
      contentText: "I value direct feedback and thoughtful collaboration in my work.",
    });
    expect(queueAutomaticExtractionForSectionMock).toHaveBeenCalledWith({
      userId: "user-1",
      section: "values",
    });
    expect(logProductEventMock).toHaveBeenCalledWith("raw_entry_created", {
      user_id: "user-1",
      entry_id: "entry-1",
      section: "values",
      input_method: "write",
      source_type: "text",
    });
    expect(revalidatePathMock).toHaveBeenCalledWith("/app");
    expect(revalidatePathMock).toHaveBeenCalledWith("/app/entries");
    expect(revalidatePathMock).toHaveBeenCalledWith("/app/review");
  });

  it("keeps the no-JS fallback anchored to the submitted section", async () => {
    const formData = new FormData();
    formData.set("section", "values");
    formData.set("title", "Working style");
    formData.set("inputMethod", "write");
    formData.set(
      "content",
      "I value direct feedback and thoughtful collaboration in my work.",
    );

    const request = new Request("http://localhost:3200/app/entries/text", {
      method: "POST",
      body: formData,
    });

    const { POST } = await import("./route");
    const response = await POST(request);
    const location = response.headers.get("location") ?? "";

    expect(response.status).toBe(303);
    expect(location).toContain("/app/entries?");
    expect(location).toContain("noticeContext=text-entry");
    expect(location).toContain("noticeSection=values");
    expect(location).toContain("#section-values");
  });
});
