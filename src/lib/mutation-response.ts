import { NextResponse } from "next/server";

import type { ExtractionStatus, Section } from "@/lib/constants";
import type { ExtractionJobDisposition } from "@/lib/extraction/jobs-shared";
import { buildNoticeHref } from "@/lib/utils";

export type InAppMutationResponse = {
  ok: boolean;
  notice: {
    message: string;
    kind: "success" | "error";
    context: string;
    section: string | null;
    actionHref?: string | null;
    actionLabel?: string | null;
  };
  extraction?: {
    jobId: string | null;
    status: ExtractionStatus;
    candidatesCreated: number;
    disposition: ExtractionJobDisposition;
  };
};

export function wantsInAppMutationResponse(request: Request) {
  return (
    request.headers.get("x-uclone-in-app-mutation") === "1" ||
    request.headers.get("accept")?.includes("application/json") === true
  );
}

export function mutationJson(
  body: InAppMutationResponse,
  init?: ResponseInit,
) {
  return NextResponse.json(body, init);
}

export function mutationRedirect(
  request: Request,
  pathname: string,
  response: InAppMutationResponse,
) {
  const notice = response.notice;

  return NextResponse.redirect(
    new URL(
      buildNoticeHref(pathname, notice.message, notice.kind, {
        context: notice.context,
        section: notice.section ?? undefined,
        actionHref: notice.actionHref ?? undefined,
        actionLabel: notice.actionLabel ?? undefined,
      }),
      request.url,
    ),
    303,
  );
}

export function sectionEntriesPath(section: Section | string | null | undefined) {
  return section ? `/app/entries#section-${section}` : "/app/entries";
}
