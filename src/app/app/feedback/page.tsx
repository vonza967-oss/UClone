import Link from "next/link";

const FEEDBACK_PROMPTS = [
  "Where did you hesitate or need founder help?",
  "Could you tell raw entries, candidates, approved memory, and profile apart?",
  "Did the evidence links and confidence notes give you enough trust to decide?",
  "What felt too dense, too slow, or unclear during review?",
  "Did the profile feel clearly limited to approved memory only?",
] as const;

export default function AlphaFeedbackPage() {
  const configuredFeedbackUrl = process.env.NEXT_PUBLIC_ALPHA_FEEDBACK_URL;

  return (
    <div className="space-y-6">
      <section className="rounded-[2rem] border border-stone-300/80 bg-white/90 p-6 shadow-sm">
        <p className="font-mono text-xs uppercase tracking-[0.3em] text-stone-500">
          Private alpha feedback
        </p>
        <h2 className="mt-3 font-display text-4xl text-stone-950">
          Submit feedback while the core loop is still fresh.
        </h2>
        <p className="mt-4 max-w-3xl text-stone-700">
          Private alpha feedback is captured in the configured external form. Use it
          after a tester completes sign in, source entry, upload, extraction, review,
          and profile inspection.
        </p>
        {!configuredFeedbackUrl ? (
          <div className="mt-5 rounded-[1.25rem] border border-red-200 bg-red-50 px-4 py-3 text-sm leading-6 text-red-900">
            Feedback capture is not configured. Set NEXT_PUBLIC_ALPHA_FEEDBACK_URL
            before running private alpha sessions.
          </div>
        ) : null}

        <div className="mt-6 flex flex-wrap gap-3">
          {configuredFeedbackUrl ? (
            <Link
              href={configuredFeedbackUrl}
              target="_blank"
              rel="noreferrer"
              className="rounded-full bg-stone-950 px-5 py-3 text-sm font-semibold text-white transition hover:bg-stone-800"
            >
              Open feedback link
            </Link>
          ) : null}
          <Link
            href="/app"
            className="rounded-full border border-stone-300 px-5 py-3 text-sm font-semibold text-stone-700 transition hover:border-stone-950 hover:text-stone-950"
          >
            Return to overview
          </Link>
        </div>
      </section>

      <section className="rounded-[2rem] border border-stone-300/80 bg-white/90 p-6 shadow-sm">
        <div className="grid gap-6 lg:grid-cols-[0.85fr_1.15fr]">
          <div>
            <p className="font-mono text-xs uppercase tracking-[0.3em] text-stone-500">
              Session notes
            </p>
            <h3 className="mt-2 font-display text-2xl text-stone-950">
              Five prompts for the feedback form
            </h3>
            <p className="mt-3 text-sm leading-7 text-stone-700">
              Keep answers short and concrete. One quote or screen name is more useful
              than a broad impression.
            </p>
          </div>

          <ol className="space-y-3 text-sm leading-6 text-stone-700">
            {FEEDBACK_PROMPTS.map((prompt, index) => (
              <li
                key={prompt}
                className="rounded-[1.25rem] border border-stone-200 bg-stone-50/80 px-4 py-3"
              >
                <span className="font-semibold text-stone-950">{index + 1}. </span>
                {prompt}
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="rounded-[2rem] border border-[rgba(181,91,62,0.24)] bg-[rgba(255,245,240,0.92)] p-6 shadow-sm">
        <p className="font-semibold text-stone-950">Operator note template</p>
        <p className="mt-2 text-sm leading-6 text-stone-700">
          This template is for the operator&apos;s private session notes only. It is not
          the alpha feedback capture path.
        </p>
        <pre className="mt-4 overflow-x-auto rounded-[1.25rem] border border-[rgba(181,91,62,0.18)] bg-white/90 p-4 text-sm leading-7 text-stone-700">
{`Tester:
Date:
Device/browser:

Completed tasks:
- Sign in with pre-provisioned account:
- Add raw entry:
- Upload supported file:
- Automatic extraction:
- Review candidate:
- Open profile and source links:

Moments of confusion:

Trust/evidence notes:

Confidence wording notes:

Profile clarity notes:

Would they use it again for one more pass? Why or why not?`}
        </pre>
      </section>
    </div>
  );
}
