"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";

import { cn } from "@/lib/utils";

export function NoticeBanner() {
  const searchParams = useSearchParams();
  const notice = searchParams.get("notice");
  const noticeContext = searchParams.get("noticeContext");
  const kind = searchParams.get("noticeType") ?? "success";
  const actionHref = searchParams.get("noticeActionHref");
  const actionLabel = searchParams.get("noticeActionLabel");

  if (!notice || noticeContext) {
    return null;
  }

  return (
    <div
      className={cn(
        "rounded-2xl border px-4 py-3 text-sm shadow-sm",
        kind === "error"
          ? "border-rose-300 bg-rose-50 text-rose-900"
          : "border-emerald-300 bg-emerald-50 text-emerald-900",
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span>{notice}</span>
        {actionHref && actionLabel ? (
          <Link
            href={actionHref}
            className="font-semibold underline underline-offset-4"
          >
            {actionLabel}
          </Link>
        ) : null}
      </div>
    </div>
  );
}
