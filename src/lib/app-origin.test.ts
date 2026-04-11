import { describe, expect, it } from "vitest";

import { getAppOrigin, getAppUrl } from "@/lib/app-origin";

describe("app origin resolution", () => {
  it("prefers forwarded public origin over Render's internal request URL", () => {
    const request = new Request("http://localhost:10000/app", {
      headers: {
        "x-forwarded-host": "uclone.onrender.com",
        "x-forwarded-proto": "https",
      },
    });

    expect(getAppOrigin(request, { NODE_ENV: "production" })).toBe(
      "https://uclone.onrender.com",
    );
    expect(getAppUrl(request, "/login", { NODE_ENV: "production" }).href).toBe(
      "https://uclone.onrender.com/login",
    );
  });

  it("falls back to Render's external URL before explicit app URL env vars", () => {
    const request = new Request("http://localhost:10000/app");

    expect(
      getAppOrigin(request, {
        NODE_ENV: "production",
        RENDER_EXTERNAL_URL: "https://render-public.example.org",
        APP_URL: "https://configured-app.example.org",
        PUBLIC_APP_URL: "https://public-app.example.org",
      }),
    ).toBe("https://render-public.example.org");
  });

  it("falls back to explicit app URL env vars when forwarded and Render origins are unavailable", () => {
    const request = new Request("http://localhost:10000/app");

    expect(
      getAppOrigin(request, {
        NODE_ENV: "production",
        APP_URL: "https://configured-app.example.org",
      }),
    ).toBe("https://configured-app.example.org");
  });

  it("never resolves localhost or placeholders as a production app origin", () => {
    const request = new Request("http://localhost:10000/app");

    expect(() =>
      getAppOrigin(request, {
        NODE_ENV: "production",
        RENDER_EXTERNAL_URL: "http://localhost:10000",
        APP_URL: "https://your-app.onrender.com",
      }),
    ).toThrow(/safe public app origin/);
  });
});
