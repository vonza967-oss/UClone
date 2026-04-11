import Link from "next/link";

import { cn } from "@/lib/utils";

export function InlineNotice({
  kind = "info",
  title,
  message,
  actionHref,
  actionLabel,
  className,
}: {
  kind?: "error" | "success" | "info";
  title?: string;
  message: string;
  actionHref?: string | null;
  actionLabel?: string | null;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "rounded-[1.35rem] border px-4 py-3 text-sm shadow-sm",
        kind === "error"
          ? "border-rose-300 bg-rose-50 text-rose-900"
          : kind === "success"
            ? "border-emerald-300 bg-emerald-50 text-emerald-900"
            : "border-stone-300 bg-white text-stone-700",
        className,
      )}
    >
      {title ? <p className="font-semibold">{title}</p> : null}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className={title ? "mt-1" : ""}>{message}</p>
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
