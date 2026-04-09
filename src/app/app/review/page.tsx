import Link from "next/link";

import { EXTRACTION_KIND_OPTIONS } from "@/lib/constants";
import { requireCurrentUser } from "@/lib/auth/auth";
import { listApprovedMemories, listPendingCandidates } from "@/lib/data";
import { formatDateTime, sentenceCase, takeSnippet } from "@/lib/utils";

export default async function ReviewPage() {
  const user = await requireCurrentUser();
  const [candidates, approvedMemories] = await Promise.all([
    listPendingCandidates(user.id),
    listApprovedMemories(user.id),
  ]);

  return (
    <div className="space-y-6">
      <section className="rounded-[2rem] border border-stone-300/80 bg-white/90 p-6 shadow-sm">
        <div className="grid gap-6 lg:grid-cols-[1.2fr_0.8fr]">
          <div>
            <p className="font-mono text-xs uppercase tracking-[0.3em] text-stone-500">
              Review
            </p>
            <h2 className="mt-3 font-display text-4xl text-stone-950">
              Review every candidate before it becomes durable memory
            </h2>
            <p className="mt-4 max-w-3xl text-stone-700">
              Each proposal stays separate from approved memory until you approve
              it or merge it into an existing record. Edits on this screen stay
              traceable to the source entry that produced the candidate.
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-1 xl:grid-cols-3">
            {[
              { label: "Pending candidates", value: candidates.length },
              { label: "Approved memories", value: approvedMemories.length },
              {
                label: "Needs confirmation",
                value: candidates.filter((candidate) => candidate.needsUserConfirmation)
                  .length,
              },
            ].map((stat) => (
              <div
                key={stat.label}
                className="rounded-[1.5rem] border border-stone-200 bg-stone-50/80 p-4"
              >
                <p className="text-sm text-stone-500">{stat.label}</p>
                <p className="mt-2 font-display text-3xl text-stone-950">{stat.value}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {candidates.length === 0 ? (
        <section className="rounded-[2rem] border border-dashed border-stone-300 bg-white/70 p-10 text-center text-stone-600">
          No pending candidates right now. Run extraction from the entries page
          to generate reviewable memory candidates.
        </section>
      ) : (
        <div className="space-y-5">
          {candidates.map((candidate) => {
            const mergeTargets = approvedMemories.filter(
              (memory) => memory.section === candidate.section,
            );

            return (
              <section
                key={candidate.id}
                className="rounded-[2rem] border border-stone-300/80 bg-white/90 p-6 shadow-sm"
              >
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-stone-200 pb-5">
                  <div>
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="rounded-full bg-stone-950 px-3 py-1 text-xs uppercase tracking-[0.2em] text-white">
                        {sentenceCase(candidate.section)}
                      </span>
                      <span className="rounded-full bg-stone-100 px-3 py-1 text-xs uppercase tracking-[0.2em] text-stone-600">
                        {sentenceCase(candidate.kind)}
                      </span>
                      <span className="rounded-full bg-stone-100 px-3 py-1 text-xs uppercase tracking-[0.2em] text-stone-600">
                        {Math.round(candidate.confidence * 100)}% confidence
                      </span>
                      {candidate.needsUserConfirmation ? (
                        <span className="rounded-full bg-amber-100 px-3 py-1 text-xs uppercase tracking-[0.2em] text-amber-800">
                          Needs confirmation
                        </span>
                      ) : null}
                    </div>

                    <h3 className="mt-4 text-2xl font-semibold text-stone-950">
                      {candidate.label}
                    </h3>
                    <p className="mt-2 max-w-3xl text-sm leading-7 text-stone-700">
                      {candidate.value}
                    </p>
                  </div>

                  <p className="text-xs uppercase tracking-[0.2em] text-stone-500">
                    Proposed {formatDateTime(candidate.createdAt)}
                  </p>
                </div>

                <div className="mt-6 grid gap-6 xl:grid-cols-[1.2fr_0.8fr]">
                  <form action="/app/review/approve" method="post" className="space-y-5">
                    <input type="hidden" name="candidateId" value={candidate.id} />

                    <div className="grid gap-4 md:grid-cols-[0.9fr_1.1fr]">
                      <label className="block space-y-2">
                        <span className="text-sm text-stone-600">Kind</span>
                        <select
                          name="kind"
                          defaultValue={candidate.kind}
                          className="w-full rounded-2xl border border-stone-300 bg-white px-4 py-3 outline-none transition focus:border-stone-950"
                        >
                          {EXTRACTION_KIND_OPTIONS.map((kind) => (
                            <option key={kind} value={kind}>
                              {sentenceCase(kind)}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="block space-y-2">
                        <span className="text-sm text-stone-600">Label</span>
                        <input
                          name="label"
                          defaultValue={candidate.label}
                          required
                          className="w-full rounded-2xl border border-stone-300 bg-white px-4 py-3 outline-none transition focus:border-stone-950"
                        />
                      </label>
                    </div>

                    <label className="block space-y-2">
                      <span className="text-sm text-stone-600">Candidate</span>
                      <textarea
                        name="value"
                        defaultValue={candidate.value}
                        required
                        rows={5}
                        className="w-full rounded-2xl border border-stone-300 bg-white px-4 py-3 outline-none transition focus:border-stone-950"
                      />
                    </label>

                    <div className="grid gap-4 md:grid-cols-[0.55fr_1.45fr]">
                      <label className="block space-y-2">
                        <span className="text-sm text-stone-600">Confidence</span>
                        <input
                          name="confidence"
                          type="number"
                          step="0.01"
                          min="0"
                          max="1"
                          defaultValue={candidate.confidence.toFixed(2)}
                          required
                          className="w-full rounded-2xl border border-stone-300 bg-white px-4 py-3 outline-none transition focus:border-stone-950"
                        />
                      </label>

                      <label className="block space-y-2">
                        <span className="text-sm text-stone-600">Merge target</span>
                        <select
                          name="targetMemoryId"
                          defaultValue=""
                          className="w-full rounded-2xl border border-stone-300 bg-white px-4 py-3 outline-none transition focus:border-stone-950 disabled:bg-stone-100"
                          disabled={mergeTargets.length === 0}
                        >
                          <option value="">
                            {mergeTargets.length === 0
                              ? "No approved memories in this section yet"
                              : "Select an approved memory to merge into"}
                          </option>
                          {mergeTargets.map((memory) => (
                            <option key={memory.id} value={memory.id}>
                              {memory.label}: {takeSnippet(memory.value, 72)}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>

                    <div className="flex flex-wrap gap-3">
                      <button
                        type="submit"
                        className="rounded-full bg-[var(--accent)] px-5 py-3 text-sm font-semibold text-white transition hover:bg-[var(--accent-deep)]"
                      >
                        Approve
                      </button>
                      <button
                        type="submit"
                        formAction="/app/review/edit"
                        className="rounded-full border border-stone-300 px-5 py-3 text-sm font-semibold text-stone-700 transition hover:border-stone-950 hover:text-stone-950"
                      >
                        Save edits
                      </button>
                      <button
                        type="submit"
                        formAction="/app/review/merge"
                        disabled={mergeTargets.length === 0}
                        className="rounded-full border border-stone-300 px-5 py-3 text-sm font-semibold text-stone-700 transition hover:border-stone-950 hover:text-stone-950 disabled:cursor-not-allowed disabled:border-stone-200 disabled:text-stone-400"
                      >
                        Merge
                      </button>
                    </div>

                    <p className="text-sm text-stone-500">
                      Edit the fields above before approving or merging. Merge
                      keeps the current approved memory and adds this
                      candidate&apos;s evidence trail to it.
                    </p>
                  </form>

                  <aside className="space-y-4">
                    <div className="rounded-[1.5rem] border border-stone-200 bg-stone-50/80 p-5">
                      <p className="font-semibold text-stone-900">Source excerpt</p>
                      <p className="mt-3 text-sm leading-7 text-stone-700">
                        &ldquo;{candidate.sourceExcerpt}&rdquo;
                      </p>
                      <div className="mt-4 flex flex-wrap items-center gap-3 text-sm text-stone-600">
                        <span>Source entry</span>
                        <Link
                          href={`/app/entries#entry-${candidate.sourceEntryId}`}
                          className="rounded-full border border-stone-300 px-3 py-1.5 transition hover:border-stone-950 hover:text-stone-950"
                        >
                          View raw entry
                        </Link>
                      </div>
                    </div>

                    <div className="rounded-[1.5rem] border border-stone-200 bg-stone-50/80 p-5">
                      <div className="flex items-center justify-between gap-3">
                        <p className="font-semibold text-stone-900">Merge options</p>
                        <span className="rounded-full bg-white px-3 py-1 text-xs text-stone-600">
                          {mergeTargets.length}
                        </span>
                      </div>
                      {mergeTargets.length === 0 ? (
                        <p className="mt-3 text-sm leading-7 text-stone-600">
                          Approve a memory in this section first if you want to
                          consolidate related entries later.
                        </p>
                      ) : (
                        <ul className="mt-3 space-y-3">
                          {mergeTargets.slice(0, 3).map((memory) => (
                            <li
                              key={memory.id}
                              className="rounded-[1.2rem] border border-stone-200 bg-white p-4"
                            >
                              <p className="font-semibold text-stone-900">
                                {memory.label}
                              </p>
                              <p className="mt-2 text-sm leading-6 text-stone-700">
                                {takeSnippet(memory.value, 120)}
                              </p>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>

                    <form action="/app/review/reject" method="post">
                      <input type="hidden" name="candidateId" value={candidate.id} />
                      <button
                        type="submit"
                        className="w-full rounded-full border border-stone-300 px-4 py-3 text-sm font-semibold text-stone-700 transition hover:border-rose-400 hover:text-rose-700"
                      >
                        Reject
                      </button>
                    </form>
                  </aside>
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
