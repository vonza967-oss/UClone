import { describe, expect, it, vi, beforeEach } from "vitest";

const uploadMock = vi.hoisted(() => vi.fn());
const removeMock = vi.hoisted(() => vi.fn());
const getSupabaseUserClientForUserMock = vi.hoisted(() => vi.fn());
const getSupabaseAdminClientMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/supabase/user", () => ({
  getSupabaseUserClientForUser: getSupabaseUserClientForUserMock,
}));

vi.mock("@/lib/supabase/admin", () => ({
  getSupabaseAdminClient: getSupabaseAdminClientMock,
}));

vi.mock("@/lib/observability", () => ({
  logServerInfo: vi.fn(),
}));

describe("persistUpload", () => {
  beforeEach(() => {
    uploadMock.mockReset();
    removeMock.mockReset();
    getSupabaseAdminClientMock.mockReset();
    getSupabaseUserClientForUserMock.mockReset();
    getSupabaseUserClientForUserMock.mockResolvedValue({
      storage: {
        from: () => ({
          upload: uploadMock,
          remove: removeMock,
        }),
      },
    });
    uploadMock.mockResolvedValue({ error: null });
    removeMock.mockResolvedValue({ error: null });
  });

  it("rejects unsupported files before any storage write happens", async () => {
    const { persistUpload } = await import("@/lib/uploads");

    await expect(
      persistUpload(
        "user-1",
        "vault",
        new File(["binary-looking text"], "evil.exe", { type: "text/plain" }),
      ),
    ).rejects.toMatchObject({
      code: "upload_invalid_type",
    });

    expect(getSupabaseUserClientForUserMock).not.toHaveBeenCalled();
    expect(uploadMock).not.toHaveBeenCalled();
    expect(getSupabaseAdminClientMock).not.toHaveBeenCalled();
  });

  it("accepts valid text uploads with an empty MIME type and uses the user storage client", async () => {
    const { persistUpload } = await import("@/lib/uploads");

    const result = await persistUpload(
      "user-1",
      "vault",
      new File(["safe upload content"], "notes.txt", { type: "" }),
    );

    expect(result.mimeType).toBe("text/plain");
    expect(getSupabaseUserClientForUserMock).toHaveBeenCalledWith("user-1");
    expect(uploadMock).toHaveBeenCalledTimes(1);
    expect(getSupabaseAdminClientMock).not.toHaveBeenCalled();
  });

  it("accepts browser markdown uploads that arrive with application/octet-stream", async () => {
    const { persistUpload } = await import("@/lib/uploads");

    const result = await persistUpload(
      "user-1",
      "values",
      new File(["# Notes\n\nI value direct feedback."], "notes.md", {
        type: "application/octet-stream",
      }),
    );

    expect(result.mimeType).toBe("text/markdown");
    expect(result.extractedText).toContain("direct feedback");
    expect(uploadMock).toHaveBeenCalledTimes(1);
  });

  it("rejects binary payloads disguised as supported text files", async () => {
    const { persistUpload } = await import("@/lib/uploads");

    const disguisedBinary = new File(
      [new Uint8Array([0x68, 0x69, 0x00, 0x21])],
      "notes.txt",
      { type: "text/plain" },
    );

    await expect(persistUpload("user-1", "vault", disguisedBinary)).rejects.toMatchObject({
      code: "upload_invalid_type",
    });

    expect(uploadMock).not.toHaveBeenCalled();
  });
});
