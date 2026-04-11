import { beforeEach, describe, expect, it, vi } from "vitest";

const signInUserMock = vi.hoisted(() => vi.fn());
const logProductEventMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/auth/auth", () => ({
  signInUser: signInUserMock,
}));

vi.mock("@/lib/observability", () => ({
  logProductEvent: logProductEventMock,
}));

describe("POST /login/sign-in", () => {
  beforeEach(() => {
    signInUserMock.mockReset();
    logProductEventMock.mockReset();
  });

  it("redirects sign-in failures back to login without leaking Render's internal localhost origin", async () => {
    signInUserMock.mockRejectedValue(new Error("Invalid login credentials"));

    const formData = new FormData();
    formData.set("email", "tester@example.com");
    formData.set("password", "wrong-password");

    const request = new Request("http://localhost:10000/login/sign-in", {
      method: "POST",
      body: formData,
      headers: {
        "x-forwarded-host": "uclone.onrender.com",
        "x-forwarded-proto": "https",
      },
    });

    const { POST } = await import("./route");
    const response = await POST(request);
    const location = response.headers.get("location") ?? "";

    expect(response.status).toBe(303);
    expect(location).toBe("/login?notice=Could+not+sign+in.&noticeType=error");
    expect(location).not.toContain("localhost");
    expect(location).not.toMatch(/^https?:/);
  });
});
