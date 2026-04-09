"use client";

import { useSearchParams } from "next/navigation";

import { cn } from "@/lib/utils";

export function NoticeBanner() {
  const searchParams = useSearchParams();
  const notice = searchParams.get("notice");
  const kind = searchParams.get("noticeType") ?? "success";

  if (!notice) {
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
      {notice}
    </div>
  );
}
