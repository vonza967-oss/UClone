import Link from "next/link";
import type { ReactNode } from "react";

import { NoticeBanner } from "@/components/notice-banner";
import { APP_NAME, NAV_ITEMS } from "@/lib/constants";
import { cn } from "@/lib/utils";

type AppShellProps = {
  userName: string;
  pathname: string;
  children: ReactNode;
};

export function AppShell({ userName, pathname, children }: AppShellProps) {
  const feedbackHref =
    process.env.NEXT_PUBLIC_ALPHA_FEEDBACK_URL ?? "/app/feedback";
  const isExternalFeedbackLink = feedbackHref.startsWith("http");

  return (
    <div className="min-h-screen bg-[radial-gradient(circle_at_top,_rgba(255,245,230,0.9),_rgba(247,241,231,0.95)_40%,_#f2ede3_100%)] text-stone-950">
      <div className="mx-auto flex min-h-screen max-w-7xl flex-col px-4 py-6 sm:px-6 lg:px-8">
        <header className="rounded-[2rem] border border-stone-300/80 bg-white/85 px-5 py-4 shadow-[0_20px_60px_rgba(80,56,20,0.08)] backdrop-blur">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <p className="font-mono text-xs uppercase tracking-[0.3em] text-stone-500">
                Understanding only
              </p>
              <h1 className="font-display text-2xl text-stone-950">{APP_NAME}</h1>
            </div>

            <div className="flex flex-col gap-3 lg:items-end">
              <div className="flex flex-wrap items-center gap-2">
                {NAV_ITEMS.map((item) => (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={cn(
                      "rounded-full px-4 py-2 text-sm transition",
                      pathname === item.href
                        ? "bg-stone-950 text-stone-50"
                        : "bg-stone-100 text-stone-700 hover:bg-stone-200",
                    )}
                  >
                    {item.label}
                  </Link>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-3 text-sm text-stone-600">
                <span>Signed in as {userName}</span>
                <Link
                  href={feedbackHref}
                  target={isExternalFeedbackLink ? "_blank" : undefined}
                  rel={isExternalFeedbackLink ? "noreferrer" : undefined}
                  className="rounded-full border border-[rgba(181,91,62,0.28)] px-3 py-1.5 font-semibold text-[var(--accent-deep)] transition hover:bg-[rgba(181,91,62,0.08)]"
                >
                  Alpha feedback
                </Link>
                <form action="/logout" method="post">
                  <button
                    type="submit"
                    className="rounded-full border border-stone-300 px-3 py-1.5 text-stone-700 transition hover:border-stone-950 hover:text-stone-950"
                  >
                    Log out
                  </button>
                </form>
              </div>
            </div>
          </div>
        </header>

        <main className="flex-1 py-6">
          <div className="space-y-4">
            <NoticeBanner />
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
