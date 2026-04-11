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
});
