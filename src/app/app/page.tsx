import Link from "next/link";

import { FormPendingState } from "@/components/form-pending-state";
import { FormSubmitButton } from "@/components/form-submit-button";
import { requireCurrentUser } from "@/lib/auth/auth";
import {
  isTestDataResetEnabled,
  TEST_DATA_RESET_CONFIRMATION,
} from "@/lib/alpha";
import { SECTION_OPTIONS } from "@/lib/constants";
import type { ExtractionJobRow, RawEntryRow } from "@/lib/db/schema";
import { DEMO_WALKTHROUGH_STEPS } from "@/lib/demo";
import {
  getOrCreateLatestProfileSnapshot,
  listApprovedMemories,
  listEntriesBySection,
  listPendingCandidates,
  listRecentExtractionJobs,
} from "@/lib/data";
import { formatDateTime, sentenceCase } from "@/lib/utils";

function getExtractionJobTone(status: ExtractionJobRow["status"]) {
  switch (status) {
    case "processing":
      return "border-amber-200 bg-amber-50/80";
    case "failed":
      return "border-rose-200 bg-rose-50/80";
    case "completed":
      return "border-emerald-200 bg-emerald-50/80";
    default:
      return "border-sky-200 bg-sky-50/80";
  }
}

function hasSectionEntriesReadyForExtraction(entries: RawEntryRow[], section: string) {
  return entries.some(
    (entry) =>
      entry.section === section &&
      (!entry.lastExtractedAt || entry.updatedAt > entry.lastExtractedAt),
  );
}

function getStepStateLabel(done: boolean, pending: boolean) {
  if (done) {
    return "Done";
  }

  return pending ? "In progress" : "Next";
}

export default async function OverviewPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireCurrentUser();
  const resolvedSearchParams = searchParams ? await searchParams : {};
  const highlightedJobId =
    typeof resolvedSearchParams.job === "string" ? resolvedSearchParams.job : null;

  const [entries, pendingCandidates, approved, extractionJobs, profileSnapshot] =
    await Promise.all([
      listEntriesBySection(user.id),
      listPendingCandidates(user.id),
      listApprovedMemories(user.id),
      listRecentExtractionJobs(user.id, 12),
      getOrCreateLatestProfileSnapshot(user.id),
    ]);

  const sectionsReadyForExtraction = SECTION_OPTIONS.filter((section) =>
    hasSectionEntriesReadyForExtraction(entries, section),
  );
  const sectionCoverage = SECTION_OPTIONS.map((section) => ({
    section,
    entryCount: entries.filter((entry) => entry.section === section).length,
    approvedCount: approved.filter((memory) => memory.section === section).length,
    readyForExtraction: hasSectionEntriesReadyForExtraction(entries, section),
  }));

  const coreLoopSteps = [
    {
      title: "Add at least one raw entry",
      detail: entries.length
        ? `${entries.length} raw ${entries.length === 1 ? "entry is" : "entries are"} saved with source traceability.`
        : "Start in Entries with a short typed note or a small text-like upload.",
      done: entries.length > 0,
      pending: false,
      href: "/app/entries",
      cta: entries.length > 0 ? "Add more evidence" : "Open entries",
    },
    {
      title: "Run extraction",
      detail:
        sectionsReadyForExtraction.length > 0
          ? `${sectionsReadyForExtraction.length} ${sectionsReadyForExtraction.length === 1 ? "section is" : "sections are"} ready for extraction now.`
          : extractionJobs.length > 0
            ? "Existing extraction jobs are already on record for the current source material."
            : "Extraction turns raw source material into reviewable memory candidates.",
      done: extractionJobs.some((job) => job.status === "completed"),
      pending: extractionJobs.some(
        (job) => job.status === "pending" || job.status === "processing",
      ),
      href: "/app/entries",
      cta: sectionsReadyForExtraction.length > 0 ? "Queue extraction" : "Inspect extraction state",
    },
    {
      title: "Review candidates",
      detail:
        pendingCandidates.length > 0
          ? `${pendingCandidates.length} ${pendingCandidates.length === 1 ? "candidate needs" : "candidates need"} review before anything becomes durable memory.`
          : approved.length > 0
            ? "At least one candidate has already been reviewed and approved."
            : "Nothing becomes durable memory until a human review step happens here.",
      done: approved.length > 0,
      pending: pendingCandidates.length > 0,
      href: "/app/review",
      cta: pendingCandidates.length > 0 ? "Open review queue" : "Review screen",
    },
    {
      title: "Inspect the approved profile",
      detail:
        approved.length > 0
          ? `${approved.length} approved ${approved.length === 1 ? "memory is" : "memories are"} already shaping the latest profile snapshot.`
          : "The profile only becomes meaningful after approved memory exists.",
      done: approved.length > 0,
      pending: false,
      href: "/app/profile",
      cta: approved.length > 0 ? "Inspect approved evidence" : "Open profile",
    },
  ];

  const nextAction =
    entries.length === 0
      ? { href: "/app/entries", label: "Start by adding source material" }
      : pendingCandidates.length > 0
        ? { href: "/app/review", label: "Review pending candidates" }
        : approved.length > 0
          ? { href: "/app/profile", label: "Inspect the approved profile" }
          : { href: "/app/entries", label: "Queue your first extraction" };

  return (
    <div className="space-y-6">
      <section className="rounded-[2rem] border border-stone-300/80 bg-white/90 p-6 shadow-[0_20px_70px_rgba(80,56,20,0.08)]">
        <div className="grid gap-6 lg:grid-cols-[1.25fr_0.75fr]">
          <div>
            <p className="font-mono text-xs uppercase tracking-[0.3em] text-stone-500">
              Private alpha overview
            </p>
            <h2 className="mt-3 font-display text-4xl text-stone-950">
              The core loop is visible, traceable, and ready for a first-time tester.
            </h2>
            <p className="mt-4 max-w-3xl text-stone-700">
              UClone Core only understands the user. Raw entries stay as source records,
              extraction proposes candidates with evidence and confidence, review controls
              what becomes durable memory, and the profile is generated from approved
              memory only.
            </p>

            <div className="mt-6 grid gap-3 sm:grid-cols-3">
              {[
                "Every durable memory stays editable and deletable.",
                "Evidence links point back to the exact source trail.",
                "Nothing writes long-term memory without review.",
              ].map((item) => (
                <div
                  key={item}
                  className="rounded-[1.4rem] border border-stone-200 bg-stone-50/80 px-4 py-4 text-sm leading-6 text-stone-700"
                >
                  {item}
                </div>
              ))}
            </div>

            <div className="mt-6 flex flex-wrap gap-3">
              <Link
                href={nextAction.href}
                className="rounded-full bg-stone-950 px-5 py-3 text-sm font-semibold text-white transition hover:bg-stone-800"
              >
                {nextAction.label}
              </Link>
              <Link
                href="/app/profile"
                className="rounded-full border border-stone-300 px-5 py-3 text-sm font-semibold text-stone-700 transition hover:border-stone-950 hover:text-stone-950"
              >
                Inspect approved evidence
              </Link>
            </div>
          </div>

          <div className="space-y-4">
            <div className="rounded-[1.75rem] border border-[rgba(181,91,62,0.22)] bg-[rgba(255,245,240,0.92)] p-5">
              <p className="font-mono text-xs uppercase tracking-[0.3em] text-stone-500">
                Current profile
              </p>
              <p className="mt-3 text-lg font-semibold text-stone-950">
                {profileSnapshot.snapshot.headline}
              </p>
              <p className="mt-4 text-sm leading-7 text-stone-700">
                Spotlight: {profileSnapshot.snapshot.spotlight.join(" • ") || "No highlights yet."}
              </p>
              <p className="mt-4 text-xs uppercase tracking-[0.2em] text-stone-500">
                Snapshot version {profileSnapshot.version} · {formatDateTime(profileSnapshot.createdAt)}
              </p>
            </div>

            <div className="rounded-[1.75rem] border border-stone-200 bg-stone-50/80 p-5">
              <p className="font-semibold text-stone-900">What to expect in alpha</p>
              <ul className="mt-3 space-y-2 text-sm leading-6 text-stone-700">
                <li>Small text-like uploads work best for first-pass testing.</li>
                <li>Use review to approve, merge, edit, or reject every candidate.</li>
                <li>The profile becomes more useful as approved evidence accumulates.</li>
              </ul>
            </div>
          </div>
        </div>
      </section>

      <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {[
          { label: "Raw entries", value: entries.length },
          { label: "Ready to extract", value: sectionsReadyForExtraction.length },
          { label: "Pending review", value: pendingCandidates.length },
          { label: "Approved memories", value: approved.length },
        ].map((stat) => (
          <div
            key={stat.label}
            className="rounded-[1.75rem] border border-stone-300/70 bg-white/85 p-5 shadow-sm"
          >
            <p className="text-sm text-stone-500">{stat.label}</p>
            <p className="mt-3 font-display text-4xl text-stone-950">{stat.value}</p>
          </div>
        ))}
      </section>

      <section className="grid gap-6 lg:grid-cols-[1.05fr_0.95fr]">
        <div className="rounded-[2rem] border border-stone-300/80 bg-white/90 p-6 shadow-sm">
          <div className="flex items-end justify-between gap-4 border-b border-stone-200 pb-4">
            <div>
              <p className="font-mono text-xs uppercase tracking-[0.3em] text-stone-500">
                Guided first run
              </p>
              <h3 className="mt-2 font-display text-2xl text-stone-950">
                Four steps to complete the full loop
              </h3>
            </div>
            <Link
              href="/app/entries"
              className="text-sm text-stone-500 underline-offset-4 hover:underline"
            >
              Open entries
            </Link>
          </div>

          <div className="mt-5 grid gap-4">
            {coreLoopSteps.map((step, index) => (
              <article
                key={step.title}
                className="rounded-[1.4rem] border border-stone-200 bg-stone-50/80 p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="font-mono text-xs uppercase tracking-[0.25em] text-stone-500">
                      Step {index + 1}
                    </p>
                    <h4 className="mt-2 text-lg font-semibold text-stone-950">{step.title}</h4>
                  </div>
                  <span className="rounded-full bg-white px-3 py-1 text-xs uppercase tracking-[0.15em] text-stone-600">
                    {getStepStateLabel(step.done, step.pending)}
                  </span>
                </div>
                <p className="mt-3 text-sm leading-6 text-stone-700">{step.detail}</p>
                <Link
                  href={step.href}
                  className="mt-4 inline-flex text-sm font-semibold text-[var(--accent-deep)] underline-offset-4 hover:underline"
                >
                  {step.cta}
                </Link>
              </article>
            ))}
          </div>
        </div>

        <div className="rounded-[2rem] border border-stone-300/80 bg-white/90 p-6 shadow-sm">
          <div className="flex items-center justify-between">
            <div>
              <p className="font-mono text-xs uppercase tracking-[0.3em] text-stone-500">
                Section coverage
              </p>
              <h3 className="mt-2 font-display text-2xl text-stone-950">
                Raw input, extraction readiness, and approved memory
              </h3>
            </div>
            <Link
              href="/app/entries"
              className="text-sm text-stone-500 underline-offset-4 hover:underline"
            >
              Manage entries
            </Link>
          </div>

          <div className="mt-5 grid gap-3 md:grid-cols-2">
            {sectionCoverage.map((section) => (
              <div
                key={section.section}
                className="rounded-[1.5rem] border border-stone-200 bg-stone-50/80 p-4"
              >
                <div className="flex items-center justify-between gap-3">
                  <h4 className="font-semibold text-stone-900">
                    {sentenceCase(section.section)}
                  </h4>
                  <span className="rounded-full bg-white px-3 py-1 text-xs text-stone-600">
                    {section.entryCount} entries
                  </span>
                </div>
                <p className="mt-3 text-sm text-stone-600">
                  {section.approvedCount} approved memories
                </p>
                <p className="mt-2 text-sm text-stone-700">
                  {section.readyForExtraction
                    ? "New source material is ready for extraction."
                    : section.entryCount === 0
                      ? "This section still needs source material."
                      : "Current entries have already been extracted."}
                </p>
                <Link
                  href={`/app/entries#section-${section.section}`}
                  className="mt-4 inline-flex text-sm font-semibold text-[var(--accent-deep)] underline-offset-4 hover:underline"
                >
                  Open {sentenceCase(section.section)}
                </Link>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="grid gap-6 lg:grid-cols-[0.95fr_1.05fr]">
        <div className="space-y-6">
          {isTestDataResetEnabled() ? (
            <section className="rounded-[2rem] border border-rose-200 bg-rose-50/70 p-6 shadow-sm">
              <p className="font-mono text-xs uppercase tracking-[0.3em] text-rose-700">
                Tester cleanup
              </p>
              <h3 className="mt-2 font-display text-2xl text-stone-950">
                Reset this account&apos;s test data
              </h3>
              <p className="mt-3 text-sm leading-7 text-stone-700">
                This clears the current signed-in account&apos;s entries, extraction jobs,
                candidates, approved memories, snapshots, and uploaded test files. Use it
                when a tester wants a clean rerun without founder help.
              </p>
              <form action="/app/reset-data" method="post" className="mt-5 space-y-4">
                <label className="block space-y-2">
                  <span className="text-sm text-stone-700">
                    Type <strong>{TEST_DATA_RESET_CONFIRMATION}</strong> to confirm
                  </span>
                  <input
                    name="confirmation"
                    required
                    className="w-full rounded-2xl border border-rose-200 bg-white px-4 py-3 outline-none transition focus:border-rose-500"
                  />
                </label>

                <FormSubmitButton
                  pendingLabel="Resetting test data..."
                  className="rounded-full border border-rose-300 px-5 py-3 text-sm font-semibold text-rose-700 transition hover:bg-rose-100"
                >
                  Reset my data
                </FormSubmitButton>
                <FormPendingState message="Removing this account's current alpha data and uploaded test files." />
              </form>
            </section>
          ) : null}

          <section className="rounded-[2rem] border border-stone-300/80 bg-white/90 p-6 shadow-sm">
            <p className="font-mono text-xs uppercase tracking-[0.3em] text-stone-500">
              Alpha trust cues
            </p>
            <div className="mt-4 space-y-3">
              {[
                {
                  title: "Evidence-backed review",
                  body: "Every candidate keeps evidence snippets and source-entry links before approval.",
                },
                {
                  title: "Editable durable memory",
                  body: "Approved memories can be edited or deleted later from the profile dashboard.",
                },
                {
                  title: "Provenance stays visible",
                  body: "The profile dashboard links back to source entries so testers can audit the model.",
                },
              ].map((item) => (
                <div
                  key={item.title}
                  className="rounded-[1.35rem] border border-stone-200 bg-stone-50/80 p-4"
                >
                  <p className="font-semibold text-stone-900">{item.title}</p>
                  <p className="mt-2 text-sm leading-6 text-stone-700">{item.body}</p>
                </div>
              ))}
            </div>
          </section>
        </div>

        <div className="rounded-[2rem] border border-stone-300/80 bg-white/90 p-6 shadow-sm">
          <p className="font-mono text-xs uppercase tracking-[0.3em] text-stone-500">
            Recent extraction jobs
          </p>
          <div className="mt-4 space-y-3">
            {extractionJobs.length === 0 ? (
              <div className="rounded-[1.35rem] border border-dashed border-stone-300 bg-stone-50/60 px-4 py-5">
                <p className="font-semibold text-stone-900">No jobs have run yet</p>
                <p className="mt-2 text-sm leading-6 text-stone-700">
                  Add source material on the entries page, then run extraction for the
                  section you want to test first.
                </p>
              </div>
            ) : (
              extractionJobs.map((job) => (
                <div
                  key={job.id}
                  id={`job-${job.id}`}
                  className={
                    highlightedJobId === job.id
                      ? "rounded-[1.4rem] border border-stone-950 bg-white p-4"
                      : `rounded-[1.4rem] border p-4 ${getExtractionJobTone(job.status)}`
                  }
                  data-highlighted={highlightedJobId === job.id ? "true" : "false"}
                >
                  <div className="flex items-center justify-between gap-3">
                    <p className="font-semibold text-stone-900">
                      {sentenceCase(job.section)}
                    </p>
                    <span
                      className={
                        highlightedJobId === job.id
                          ? "rounded-full bg-stone-950 px-3 py-1 text-xs uppercase tracking-[0.15em] text-white"
                          : "rounded-full bg-white px-3 py-1 text-xs uppercase tracking-[0.15em] text-stone-600"
                      }
                    >
                      {job.status}
                    </span>
                  </div>
                  <p className="mt-2 text-sm text-stone-600">
                    {job.candidateCount} candidates · {formatDateTime(job.createdAt)}
                  </p>
                  {job.status === "pending" ? (
                    <p className="mt-2 text-sm text-stone-700">
                      Waiting for the durable worker.
                    </p>
                  ) : null}
                  {job.status === "processing" ? (
                    <p className="mt-2 text-sm text-stone-700">
                      Extraction is running in the background now.
                    </p>
                  ) : null}
                  {job.status === "completed" ? (
                    <p className="mt-2 text-sm text-stone-700">
                      Open review to approve, merge, edit, or reject the extracted candidates.
                    </p>
                  ) : null}
                  <p className="mt-2 text-xs uppercase tracking-[0.15em] text-stone-500">
                    Job {job.id.slice(0, 8)}
                  </p>
                  {job.errorMessage ? (
                    <div className="mt-2 space-y-1">
                      <p className="text-sm text-rose-700">{job.errorMessage}</p>
                      {typeof job.failureDetails.errorCode === "string" ? (
                        <p className="text-xs uppercase tracking-[0.15em] text-rose-700">
                          Error code {job.failureDetails.errorCode}
                        </p>
                      ) : null}
                      <form action="/app/extract" method="post" className="pt-1">
                        <input type="hidden" name="section" value={job.section} />
                        <button
                          type="submit"
                          className="rounded-full border border-rose-300 px-3 py-1.5 text-sm font-semibold text-rose-700 transition hover:bg-rose-100"
                        >
                          Retry this section
                        </button>
                      </form>
                    </div>
                  ) : null}
                </div>
              ))
            )}
          </div>
        </div>
      </section>

      {process.env.NODE_ENV !== "production" ? (
        <section className="rounded-[2rem] border border-[rgba(181,91,62,0.24)] bg-[rgba(255,245,240,0.92)] p-6 shadow-sm">
          <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[rgba(181,91,62,0.16)] pb-4">
            <div>
              <p className="font-mono text-xs uppercase tracking-[0.3em] text-stone-500">
                Demo walkthrough
              </p>
              <h3 className="mt-2 font-display text-2xl text-stone-950">
                Five clicks to show the full product loop
              </h3>
              <p className="mt-3 max-w-3xl text-sm leading-7 text-stone-700">
                This panel matches the seeded local demo account. A new tester should be
                able to finish the happy path in under five minutes.
              </p>
            </div>

            <Link
              href="/login"
              className="rounded-full border border-[var(--accent)] px-4 py-2.5 text-sm font-semibold text-[var(--accent-deep)] transition hover:bg-[rgba(181,91,62,0.08)]"
            >
              Demo login details
            </Link>
          </div>

          <div className="mt-5 grid gap-4 xl:grid-cols-5">
            {DEMO_WALKTHROUGH_STEPS.map((step, index) => (
              <article
                key={step.id}
                className="rounded-[1.5rem] border border-[rgba(181,91,62,0.18)] bg-white/85 p-4"
              >
                <p className="font-mono text-xs uppercase tracking-[0.25em] text-stone-500">
                  Step {index + 1}
                </p>
                <h4 className="mt-3 text-lg font-semibold text-stone-950">
                  {step.title}
                </h4>
                <p className="mt-3 text-sm leading-6 text-stone-700">{step.body}</p>
                <Link
                  href={step.href}
                  className="mt-4 inline-flex text-sm font-semibold text-[var(--accent-deep)] underline-offset-4 hover:underline"
                >
                  {step.cta}
                </Link>
              </article>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
