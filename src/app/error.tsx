"use client";

import Link from "next/link";

type ErrorPageProps = {
  error: Error & { digest?: string };
  reset: () => void;
};

export default function ErrorPage({ error, reset }: ErrorPageProps) {
  return (
    <div className="min-h-screen bg-[radial-gradient(circle_at_top,_rgba(255,227,181,0.8),_rgba(245,239,229,0.95)_45%,_#efe8db_100%)] px-4 py-12">
      <div className="mx-auto max-w-3xl rounded-[2rem] border border-rose-300/80 bg-white/95 p-8 shadow-[0_24px_80px_rgba(80,56,20,0.12)]">
        <p className="font-mono text-xs uppercase tracking-[0.3em] text-rose-700">
          UClone Core error
        </p>
        <h1 className="mt-4 font-display text-4xl text-stone-950">
          A required part of the app failed to load.
        </h1>
        <p className="mt-4 text-base leading-7 text-stone-700">
          An unexpected error interrupted the current page. Please retry from the last
          trustworthy state.
        </p>
        {error.digest ? (
          <p className="mt-3 font-mono text-xs uppercase tracking-[0.18em] text-stone-500">
            Error reference {error.digest}
          </p>
        ) : null}
        <p className="mt-4 text-sm leading-6 text-stone-600">
          Retry first. If the error continues, return to overview and restart from the last
          trustworthy state in the core loop.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <button
            type="button"
            onClick={reset}
            className="rounded-full bg-stone-950 px-5 py-3 text-sm font-semibold text-white transition hover:bg-stone-800"
          >
            Retry
          </button>
          <Link
            href="/app"
            className="rounded-full border border-stone-300 px-5 py-3 text-sm font-semibold text-stone-700 transition hover:border-stone-950 hover:text-stone-950"
          >
            Return to overview
          </Link>
        </div>
      </div>
    </div>
  );
}
