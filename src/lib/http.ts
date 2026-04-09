import { NextResponse } from "next/server";

import { buildNoticeHref } from "@/lib/utils";

export function redirectWithNotice(
  request: Request,
  pathname: string,
  message: string,
  kind: "success" | "error" = "success",
) {
  return NextResponse.redirect(
    new URL(buildNoticeHref(pathname, message, kind), request.url),
  );
}
