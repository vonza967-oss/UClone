import { NextResponse } from "next/server";

import { buildNoticeHref } from "@/lib/utils";

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

export function assertAppRelativeHref(href: string) {
  if (!href.startsWith("/") || href.startsWith("//")) {
    throw new Error("App redirects must use app-relative paths.");
  }

  return href;
}

export function appRedirect(href: string, status = 303) {
  if (!REDIRECT_STATUSES.has(status)) {
    throw new RangeError("Invalid redirect status code.");
  }

  return new NextResponse(null, {
    status,
    headers: {
      Location: assertAppRelativeHref(href),
    },
  });
}

export function redirectWithNotice(
  _request: Request,
  pathname: string,
  message: string,
  kind: "success" | "error" = "success",
  options: {
    actionHref?: string;
    actionLabel?: string;
    context?: string;
    section?: string;
  } = {},
) {
  // These helpers are only used from POST route handlers, so redirect with
  // See Other and let the browser follow with a GET.
  return appRedirect(buildNoticeHref(pathname, message, kind, options), 303);
}
