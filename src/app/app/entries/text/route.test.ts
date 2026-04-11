import { beforeEach, describe, expect, it, vi } from "vitest";

const getCurrentUserMock = vi.hoisted(() => vi.fn());
const createRawEntryMock = vi.hoisted(() => vi.fn());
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
    enforceTextEntryRateLimitMock.mockReset();
    logProductEventMock.mockReset();
    revalidatePathMock.mockReset();

    getCurrentUserMock.mockResolvedValue({
      id: "user-1",
    });
    createRawEntryMock.mockResolvedValue({
      id: "entry-1",
    });
  });

  it("keeps the text-entry success flow on a 303 redirect", async () => {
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

    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toContain(
      "/app/entries?notice=Working+style+was+saved+as+a+raw+entry.",
    );
    expect(createRawEntryMock).toHaveBeenCalledWith({
      userId: "user-1",
      section: "values",
      inputMethod: "write",
      title: "Working style",
      contentText: "I value direct feedback and thoughtful collaboration in my work.",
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
  });
});
