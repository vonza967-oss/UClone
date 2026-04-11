import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const registerUserMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/auth/auth", () => ({
  registerUser: registerUserMock,
}));

describe("POST /login/register", () => {
  beforeEach(() => {
    registerUserMock.mockReset();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("allows production public signup through Supabase with safe forwarded redirect and CAPTCHA token", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_AUTH_CAPTCHA_PROVIDER", "hcaptcha");
    vi.stubEnv("NEXT_PUBLIC_AUTH_CAPTCHA_SITE_KEY", "10000000-ffff-ffff-ffff-000000000001");

    registerUserMock.mockResolvedValue({
      user: null,
      requiresEmailConfirmation: true,
    });

    const formData = new FormData();
    formData.set("name", "Public Tester");
    formData.set("email", "public@example.com");
    formData.set("password", "public-password");
    formData.set("h-captcha-response", "captcha-token");

    const request = new Request("http://localhost:10000/login/register", {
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
    expect(location).toBe(
      "/login?notice=Account+created.+Check+your+email+to+confirm+it%2C+then+sign+in.&noticeType=success",
    );
    expect(registerUserMock).toHaveBeenCalledWith({
      name: "Public Tester",
      email: "public@example.com",
      password: "public-password",
      captchaToken: "captcha-token",
      emailRedirectTo:
        "https://uclone.onrender.com/login?notice=Email+confirmed.+Sign+in+to+continue.",
    });
  });

  it("redirects directly into the app when Supabase returns a signup session", async () => {
    registerUserMock.mockResolvedValue({
      user: { id: "user-1" },
      requiresEmailConfirmation: false,
    });

    const formData = new FormData();
    formData.set("name", "Public Tester");
    formData.set("email", "public@example.com");
    formData.set("password", "public-password");

    const request = new Request("http://localhost:3200/login/register", {
      method: "POST",
      body: formData,
    });

    const { POST } = await import("./route");
    const response = await POST(request);

    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe(
      "/app?notice=Account+created+and+signed+in.&noticeType=success",
    );
  });

  it("fails safely when CAPTCHA is configured but the signup token is missing", async () => {
    vi.stubEnv("NEXT_PUBLIC_AUTH_CAPTCHA_PROVIDER", "turnstile");
    vi.stubEnv("NEXT_PUBLIC_AUTH_CAPTCHA_SITE_KEY", "0x4AAAAAA-public-test-key");

    const formData = new FormData();
    formData.set("name", "Public Tester");
    formData.set("email", "public@example.com");
    formData.set("password", "public-password");

    const request = new Request("http://localhost:3200/login/register", {
      method: "POST",
      body: formData,
    });

    const { POST } = await import("./route");
    const response = await POST(request);

    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe(
      "/login?notice=Please+complete+the+CAPTCHA+challenge+and+try+again.&noticeType=error",
    );
    expect(registerUserMock).not.toHaveBeenCalled();
  });

  it("does not leak internal signup failures to the user-facing notice", async () => {
    registerUserMock.mockRejectedValue(new Error("relation public.users does not exist"));

    const formData = new FormData();
    formData.set("name", "Public Tester");
    formData.set("email", "public@example.com");
    formData.set("password", "public-password");

    const request = new Request("http://localhost:3200/login/register", {
      method: "POST",
      body: formData,
    });

    const { POST } = await import("./route");
    const response = await POST(request);

    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe(
      "/login?notice=Could+not+create+the+account.&noticeType=error",
    );
  });
});
