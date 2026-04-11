import Link from "next/link";
import { notFound } from "next/navigation";

import { runEvaluationHarness } from "@/lib/evaluation/harness";
import { formatDateTime, sentenceCase } from "@/lib/utils";

function ResultBadge({ passed }: { passed: boolean }) {
  return (
    <span
      className={
        passed
          ? "rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold uppercase tracking-[0.15em] text-emerald-800"
          : "rounded-full bg-rose-100 px-3 py-1 text-xs font-semibold uppercase tracking-[0.15em] text-rose-800"
      }
    >
      {passed ? "Pass" : "Fail"}
    </span>
  );
}

export default async function InternalEvaluationPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (process.env.NODE_ENV === "production") {
    notFound();
  }

  const resolvedSearchParams = searchParams ? await searchParams : {};
  const shouldRun = resolvedSearchParams.run === "1";
  const report = shouldRun ? await runEvaluationHarness() : null;

  return (
    <div className="space-y-6">
      <section className="rounded-[2rem] border border-stone-300/80 bg-white/90 p-6 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-3xl">
            <p className="font-mono text-xs uppercase tracking-[0.3em] text-stone-500">
              Internal
            </p>
            <h2 className="mt-3 font-display text-4xl text-stone-950">
              Offline evaluation harness
            </h2>
            <p className="mt-4 text-stone-700">
              Runs the curated extraction fixtures with the mock extractor and
              the deterministic profile snapshot builder. No OpenAI calls are
              made from this page.
            </p>
          </div>

          <div className="flex flex-wrap gap-3">
            <form action="/app/internal/evaluation" method="get">
              <input type="hidden" name="run" value="1" />
              <button
                type="submit"
                className="rounded-full bg-stone-950 px-5 py-3 text-sm font-semibold text-white transition hover:bg-stone-800"
              >
                Run evaluation set
              </button>
            </form>
            <Link
              href="/app/internal/evaluation"
              className="rounded-full border border-stone-300 px-5 py-3 text-sm font-semibold text-stone-700 transition hover:border-stone-950 hover:text-stone-950"
            >
              Clear results
            </Link>
          </div>
        </div>
      </section>

      {report ? (
        <>
          <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-[1.75rem] border border-stone-300/70 bg-white/85 p-5 shadow-sm">
              <p className="text-sm text-stone-500">Overall status</p>
              <div className="mt-3">
                <ResultBadge passed={report.passed} />
              </div>
            </div>
            <div className="rounded-[1.75rem] border border-stone-300/70 bg-white/85 p-5 shadow-sm">
              <p className="text-sm text-stone-500">Checks passed</p>
              <p className="mt-3 font-display text-4xl text-stone-950">
                {report.totals.passed}
              </p>
            </div>
            <div className="rounded-[1.75rem] border border-stone-300/70 bg-white/85 p-5 shadow-sm">
              <p className="text-sm text-stone-500">Checks failed</p>
              <p className="mt-3 font-display text-4xl text-stone-950">
                {report.totals.failed}
              </p>
            </div>
            <div className="rounded-[1.75rem] border border-stone-300/70 bg-white/85 p-5 shadow-sm">
              <p className="text-sm text-stone-500">Generated at</p>
              <p className="mt-3 text-sm text-stone-700">
                {formatDateTime(report.generatedAt)}
              </p>
            </div>
          </section>

          <section className="rounded-[2rem] border border-stone-300/80 bg-white/90 p-6 shadow-sm">
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="font-mono text-xs uppercase tracking-[0.3em] text-stone-500">
                  Extraction fixtures
                </p>
                <h3 className="mt-2 font-display text-2xl text-stone-950">
                  Recorded section regressions
                </h3>
              </div>
              <p className="text-sm text-stone-600">
                {report.extraction.length} fixtures
              </p>
            </div>

            <div className="mt-5 grid gap-4 xl:grid-cols-2">
              {report.extraction.map((fixture) => (
                <article
                  key={fixture.id}
                  className="rounded-[1.5rem] border border-stone-200 bg-stone-50/80 p-5"
                >
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <p className="text-xs uppercase tracking-[0.15em] text-stone-500">
                        {sentenceCase(fixture.section)}
                      </p>
                      <h4 className="mt-2 text-lg font-semibold text-stone-950">
                        {fixture.id}
                      </h4>
                    </div>
                    <ResultBadge passed={fixture.passed} />
                  </div>

                  <p className="mt-3 text-sm leading-6 text-stone-700">
                    {fixture.description}
                  </p>

                  <div className="mt-4 flex flex-wrap gap-2 text-xs">
                    <span className="rounded-full bg-white px-3 py-1 text-stone-600">
                      {fixture.candidateCount} candidates
                    </span>
                    <span className="rounded-full bg-white px-3 py-1 text-stone-600">
                      schema {fixture.schemaValid ? "ok" : "failed"}
                    </span>
                    <span className="rounded-full bg-white px-3 py-1 text-stone-600">
                      recorded {fixture.recordedOutputMatched ? "ok" : "mismatch"}
                    </span>
                  </div>

                  <div className="mt-4 space-y-2">
                    {fixture.actual.candidates.map((candidate, index) => (
                      <div
                        key={`${fixture.id}-${candidate.label}-${index}`}
                        className="rounded-[1rem] border border-stone-200 bg-white px-3 py-2"
                      >
                        <p className="text-sm font-medium text-stone-900">
                          {candidate.label}
                        </p>
                        <p className="mt-1 text-sm text-stone-600">{candidate.value}</p>
                      </div>
                    ))}
                  </div>

                  {fixture.details.length > 0 ? (
                    <div className="mt-4 space-y-2 rounded-[1rem] border border-rose-200 bg-rose-50/70 p-4 text-sm text-rose-700">
                      {fixture.details.map((detail) => (
                        <p key={detail}>{detail}</p>
                      ))}
                    </div>
                  ) : null}
                </article>
              ))}
            </div>
          </section>

          <section className="grid gap-4 xl:grid-cols-3">
            {[
              {
                id: report.merge.id,
                title: "Dedupe and merge",
                passed: report.merge.passed,
                details: report.merge.details,
              },
              {
                id: report.contradiction.id,
                title: "Contradiction detection",
                passed: report.contradiction.passed,
                details: report.contradiction.details,
              },
              {
                id: report.profile.id,
                title: "Profile snapshot",
                passed: report.profile.passed,
                details: report.profile.details,
              },
            ].map((suite) => (
              <article
                key={suite.id}
                className="rounded-[1.75rem] border border-stone-300/80 bg-white/90 p-5 shadow-sm"
              >
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <p className="font-mono text-xs uppercase tracking-[0.25em] text-stone-500">
                      Targeted check
                    </p>
                    <h3 className="mt-2 text-xl font-semibold text-stone-950">
                      {suite.title}
                    </h3>
                  </div>
                  <ResultBadge passed={suite.passed} />
                </div>

                <p className="mt-3 text-sm text-stone-600">{suite.id}</p>

                {suite.details.length > 0 ? (
                  <div className="mt-4 space-y-2 rounded-[1rem] border border-rose-200 bg-rose-50/70 p-4 text-sm text-rose-700">
                    {suite.details.map((detail) => (
                      <p key={detail}>{detail}</p>
                    ))}
                  </div>
                ) : (
                  <p className="mt-4 text-sm text-emerald-700">
                    Recorded behavior still matches the curated expectation.
                  </p>
                )}
              </article>
            ))}
          </section>
        </>
      ) : (
        <section className="rounded-[2rem] border border-[rgba(181,91,62,0.22)] bg-[rgba(255,245,240,0.92)] p-6 shadow-sm">
          <p className="font-mono text-xs uppercase tracking-[0.3em] text-stone-500">
            Ready
          </p>
          <h3 className="mt-2 font-display text-2xl text-stone-950">
            Run the curated fixture set
          </h3>
          <p className="mt-3 max-w-3xl text-sm leading-7 text-stone-700">
            This harness checks schema adherence, recorded extraction outputs,
            dedupe and merge behavior, contradiction detection, and
            deterministic profile snapshot generation.
          </p>
        </section>
      )}
    </div>
  );
}
