import Link from "next/link";

import { requireCurrentUser } from "@/lib/auth/auth";
import {
  getOrCreateLatestProfileSnapshot,
  listApprovedMemories,
  listEntriesBySection,
  listPendingCandidates,
  listRecentExtractionJobs,
} from "@/lib/data";
import { SECTION_OPTIONS } from "@/lib/constants";
import { formatDateTime, sentenceCase } from "@/lib/utils";

export default async function OverviewPage() {
  const user = await requireCurrentUser();

  const [entries, pendingCandidates, approved, extractionJobs, profileSnapshot] =
    await Promise.all([
      listEntriesBySection(user.id),
      listPendingCandidates(user.id),
      listApprovedMemories(user.id),
      listRecentExtractionJobs(user.id),
      getOrCreateLatestProfileSnapshot(user.id),
    ]);

  const sectionCoverage = SECTION_OPTIONS.map((section) => ({
    section,
    entryCount: entries.filter((entry) => entry.section === section).length,
    approvedCount: approved.filter((memory) => memory.section === section).length,
  }));

  return (
    <div className="space-y-6">
      <section className="rounded-[2rem] border border-stone-300/80 bg-white/90 p-6 shadow-[0_20px_70px_rgba(80,56,20,0.08)]">
        <div className="grid gap-6 lg:grid-cols-[1.4fr_0.9fr]">
          <div>
            <p className="font-mono text-xs uppercase tracking-[0.3em] text-stone-500">
              Overview
            </p>
            <h2 className="mt-3 font-display text-4xl text-stone-950">
              Memory workbench for {user.name}
            </h2>
            <p className="mt-4 max-w-2xl text-stone-700">
              UClone Core only understands the user. Raw entries flow into
              extraction jobs, candidates stay pending until reviewed, and the
              profile snapshot updates from approved memory only.
            </p>

            <div className="mt-6 flex flex-wrap gap-3">
              <Link
                href="/app/entries"
                className="rounded-full bg-stone-950 px-5 py-3 text-sm font-semibold text-white transition hover:bg-stone-800"
              >
                Add entries
              </Link>
              <Link
                href="/app/review"
                className="rounded-full border border-stone-300 px-5 py-3 text-sm font-semibold text-stone-700 transition hover:border-stone-950 hover:text-stone-950"
              >
                Review candidates
              </Link>
            </div>
          </div>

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
              Snapshot version {profileSnapshot.version}
            </p>
          </div>
        </div>
      </section>

      <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {[
          { label: "Raw entries", value: entries.length },
          { label: "Pending review", value: pendingCandidates.length },
          { label: "Approved memories", value: approved.length },
          { label: "Extraction jobs", value: extractionJobs.length },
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

      <section className="grid gap-6 lg:grid-cols-[1.2fr_0.8fr]">
        <div className="rounded-[2rem] border border-stone-300/80 bg-white/90 p-6 shadow-sm">
          <div className="flex items-center justify-between">
            <div>
              <p className="font-mono text-xs uppercase tracking-[0.3em] text-stone-500">
                Section coverage
              </p>
              <h3 className="mt-2 font-display text-2xl text-stone-950">
                Raw input vs approved memory
              </h3>
            </div>
            <Link href="/app/entries" className="text-sm text-stone-500 underline-offset-4 hover:underline">
              Manage entries
            </Link>
          </div>

          <div className="mt-5 grid gap-3 md:grid-cols-2">
            {sectionCoverage.map((section) => (
              <div
                key={section.section}
                className="rounded-[1.5rem] border border-stone-200 bg-stone-50/80 p-4"
              >
                <div className="flex items-center justify-between">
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
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-[2rem] border border-stone-300/80 bg-white/90 p-6 shadow-sm">
          <p className="font-mono text-xs uppercase tracking-[0.3em] text-stone-500">
            Recent extraction jobs
          </p>
          <div className="mt-4 space-y-3">
            {extractionJobs.length === 0 ? (
              <p className="text-sm text-stone-600">No jobs have run yet.</p>
            ) : (
              extractionJobs.map((job) => (
                <div
                  key={job.id}
                  className="rounded-[1.4rem] border border-stone-200 bg-stone-50/80 p-4"
                >
                  <div className="flex items-center justify-between gap-3">
                    <p className="font-semibold text-stone-900">
                      {sentenceCase(job.section)}
                    </p>
                    <span className="rounded-full bg-white px-3 py-1 text-xs uppercase tracking-[0.15em] text-stone-600">
                      {job.status}
                    </span>
                  </div>
                  <p className="mt-2 text-sm text-stone-600">
                    {job.candidateCount} candidates · {formatDateTime(job.createdAt)}
                  </p>
                </div>
              ))
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
