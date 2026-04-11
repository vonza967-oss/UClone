"use client";

import { useFormStatus } from "react-dom";

import { cn } from "@/lib/utils";

export function FormPendingState({
  message,
  className,
}: {
  message: string;
  className?: string;
}) {
  const { pending } = useFormStatus();

  if (!pending) {
    return null;
  }

  return (
    <div
      aria-live="polite"
      className={cn(
        "rounded-[1.2rem] border border-stone-300 bg-white px-4 py-3 text-sm text-stone-700",
        className,
      )}
    >
      <div className="flex items-center gap-3">
        <span className="size-2 animate-pulse rounded-full bg-[var(--accent)]" />
        <span>{message}</span>
      </div>
    </div>
  );
}
