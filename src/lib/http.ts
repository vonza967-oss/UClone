import { NextResponse } from "next/server";

import { buildNoticeHref } from "@/lib/utils";

export function redirectWithNotice(
  request: Request,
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
  return NextResponse.redirect(
    new URL(buildNoticeHref(pathname, message, kind, options), request.url),
    303,
  );
}
