import { describe, expect, it } from "vitest";

import { redirectWithNotice } from "@/lib/http";

describe("redirectWithNotice", () => {
  it("uses See Other redirects so POST handlers do not replay into app pages", () => {
    const response = redirectWithNotice(
      new Request("http://localhost:3200/app/entries/upload", {
        method: "POST",
      }),
      "/app/entries",
      "Upload complete.",
    );

    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toContain("/app/entries?notice=Upload+complete.");
  });

  it("uses app-relative locations instead of the request origin", () => {
    const response = redirectWithNotice(
      new Request("http://localhost:10000/login/sign-in", {
        method: "POST",
        headers: {
          "x-forwarded-host": "uclone.onrender.com",
          "x-forwarded-proto": "https",
        },
      }),
      "/login",
      "Could not sign in.",
      "error",
    );

    const location = response.headers.get("location") ?? "";

    expect(location).toBe("/login?notice=Could+not+sign+in.&noticeType=error");
    expect(location).not.toContain("localhost");
    expect(location).not.toMatch(/^https?:/);
  });
});
