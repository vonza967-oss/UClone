import Link from "next/link";

import { EXTRACTION_KIND_OPTIONS } from "@/lib/constants";
import { requireCurrentUser } from "@/lib/auth/auth";
import {
  getOrCreateLatestProfileSnapshot,
  listApprovedMemories,
} from "@/lib/data";
import type { ApprovedMemoryRow } from "@/lib/db/schema";
import { formatDateTime, sentenceCase, unique } from "@/lib/utils";

const PROFILE_GROUPS = [
  {
    id: "who-you-are",
    title: "Who you are",
    description: "Identity, context, and stable facts about the user.",
  },
  {
    id: "communication-style",
    title: "Communication style",
    description: "How the user prefers to communicate and be understood.",
  },
  {
    id: "values",
    title: "Values",
    description: "Principles, boundaries, and what matters most.",
  },
  {
    id: "goals",
    title: "Goals",
    description: "Active ambitions, projects, and outcomes to work toward.",
  },
  {
    id: "people",
    title: "People",
    description: "Important relationships and recurring collaborators.",
  },
  {
    id: "timeline",
    title: "Timeline",
    description: "Events, transitions, and dated context.",
  },
  {
    id: "open-questions",
    title: "Open questions",
    description: "Uncertain or lower-confidence items that still need care.",
  },
] as const;

type ProfileGroupId = (typeof PROFILE_GROUPS)[number]["id"];

function getProfileGroup(memory: ApprovedMemoryRow): ProfileGroupId {
  if (memory.kind === "uncertainty" || memory.confidence < 0.65) {
    return "open-questions";
  }

  if (memory.section === "communication" || memory.kind === "tone_pattern") {
    return "communication-style";
  }

  if (memory.section === "values" || memory.kind === "value" || memory.kind === "boundary") {
    return "values";
  }

  if (memory.section === "goals" || memory.kind === "goal" || memory.kind === "project") {
    return "goals";
  }

  if (memory.section === "people" || memory.kind === "person" || memory.kind === "relationship") {
    return "people";
  }

  if (memory.section === "timeline" || memory.kind === "event") {
    return "timeline";
  }

  return "who-you-are";
}

function getSupportingEntryIds(memory: ApprovedMemoryRow) {
  const evidenceEntryIds = memory.evidence
    .map((item) => item.rawEntryId)
    .filter((entryId): entryId is string => Boolean(entryId));

  return unique([
    memory.sourceEntryId,
    ...memory.sourceRecordIds,
    ...evidenceEntryIds,
  ]);
}

export default async function ProfilePage() {
  const user = await requireCurrentUser();
  const [approvedMemory, snapshot] = await Promise.all([
    listApprovedMemories(user.id),
    getOrCreateLatestProfileSnapshot(user.id),
  ]);

  const groupedMemories = PROFILE_GROUPS.map((group) => ({
    ...group,
    memories: approvedMemory.filter((memory) => getProfileGroup(memory) === group.id),
  }));

  return (
    <div className="space-y-6">
      <section className="rounded-[2rem] border border-stone-300/80 bg-white/90 p-6 shadow-sm">
        <div className="grid gap-6 lg:grid-cols-[1.15fr_0.85fr]">
          <div>
            <p className="font-mono text-xs uppercase tracking-[0.3em] text-stone-500">
              Profile dashboard
            </p>
            <h2 className="mt-3 font-display text-4xl text-stone-950">
              Approved memory, organized for review and audit
            </h2>
            <p className="mt-4 max-w-3xl text-stone-700">
              This dashboard only uses approved memory. Each profile card keeps
              its evidence visible and links back to the raw entry trail that
              supports it.
            </p>

            <div className="mt-6 flex flex-wrap gap-3">
              <Link
                href="/app/review"
                className="rounded-full bg-stone-950 px-5 py-3 text-sm font-semibold text-white transition hover:bg-stone-800"
              >
                Review candidates
              </Link>
              <Link
                href="/app/entries"
                className="rounded-full border border-stone-300 px-5 py-3 text-sm font-semibold text-stone-700 transition hover:border-stone-950 hover:text-stone-950"
              >
                Inspect raw entries
              </Link>
            </div>
          </div>

          <div className="rounded-[1.75rem] border border-[rgba(181,91,62,0.22)] bg-[rgba(255,245,240,0.92)] p-5">
            <p className="font-semibold text-stone-900">Latest snapshot</p>
            <p className="mt-3 text-lg text-stone-900">{snapshot.snapshot.headline}</p>
            <p className="mt-3 text-sm leading-7 text-stone-700">
              {snapshot.snapshot.spotlight.join(" • ") || "No spotlight items yet."}
            </p>
            <p className="mt-4 text-xs uppercase tracking-[0.15em] text-stone-500">
              Version {snapshot.version} · {formatDateTime(snapshot.createdAt)}
            </p>
          </div>
        </div>
      </section>

      <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {[
          { label: "Approved memories", value: approvedMemory.length },
          { label: "Profile groups", value: groupedMemories.filter((group) => group.memories.length > 0).length },
          {
            label: "Open questions",
            value: groupedMemories.find((group) => group.id === "open-questions")?.memories.length ?? 0,
          },
          { label: "Snapshot version", value: snapshot.version },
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

      {approvedMemory.length === 0 ? (
        <section className="rounded-[2rem] border border-dashed border-stone-300 bg-white/70 p-10 text-center text-stone-600">
          No approved memories yet. Approve candidates from the review screen
          to make the profile dashboard meaningful.
        </section>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[0.72fr_1.28fr]">
          <aside className="space-y-4">
            <section className="rounded-[2rem] border border-stone-300/80 bg-white/90 p-6 shadow-sm">
              <p className="font-mono text-xs uppercase tracking-[0.3em] text-stone-500">
                Group overview
              </p>
              <div className="mt-4 space-y-3">
                {groupedMemories.map((group) => (
                  <div
                    key={group.id}
                    className="rounded-[1.4rem] border border-stone-200 bg-stone-50/80 p-4"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <p className="font-semibold text-stone-900">{group.title}</p>
                      <span className="rounded-full bg-white px-3 py-1 text-xs text-stone-600">
                        {group.memories.length}
                      </span>
                    </div>
                    <p className="mt-2 text-sm leading-6 text-stone-600">
                      {group.description}
                    </p>
                  </div>
                ))}
              </div>
            </section>
          </aside>

          <div className="space-y-5">
            {groupedMemories.map((group) => (
              <section
                key={group.id}
                className="rounded-[2rem] border border-stone-300/80 bg-white/90 p-6 shadow-sm"
              >
                <div className="flex flex-wrap items-end justify-between gap-3 border-b border-stone-200 pb-4">
                  <div>
                    <p className="font-mono text-xs uppercase tracking-[0.3em] text-stone-500">
                      {group.title}
                    </p>
                    <h3 className="mt-2 font-display text-2xl text-stone-950">
                      {group.memories.length === 0
                        ? `No entries in ${group.title.toLowerCase()}`
                        : `${group.memories.length} approved ${
                            group.memories.length === 1 ? "memory" : "memories"
                          }`}
                    </h3>
                  </div>
                  <p className="max-w-xl text-sm leading-6 text-stone-600">
                    {group.description}
                  </p>
                </div>

                {group.memories.length === 0 ? (
                  <p className="pt-5 text-sm text-stone-600">
                    No approved memories are currently grouped here.
                  </p>
                ) : (
                  <div className="mt-5 space-y-4">
                    {group.memories.map((memory) => {
                      const supportingEntryIds = getSupportingEntryIds(memory);

                      return (
                        <article
                          key={memory.id}
                          id={`memory-${memory.id}`}
                          className="rounded-[1.5rem] border border-stone-200 bg-stone-50/80 p-5"
                        >
                          <div className="flex flex-wrap items-center gap-3">
                            <span className="rounded-full bg-stone-950 px-3 py-1 text-xs uppercase tracking-[0.15em] text-white">
                              {sentenceCase(memory.section)}
                            </span>
                            <span className="rounded-full bg-white px-3 py-1 text-xs uppercase tracking-[0.15em] text-stone-600">
                              {sentenceCase(memory.kind)}
                            </span>
                            <span className="rounded-full bg-white px-3 py-1 text-xs uppercase tracking-[0.15em] text-stone-600">
                              {Math.round(memory.confidence * 100)}% confidence
                            </span>
                          </div>

                          <form
                            action="/app/profile/update-memory"
                            method="post"
                            className="mt-4 space-y-4"
                          >
                            <input type="hidden" name="memoryId" value={memory.id} />

                            <div className="grid gap-4 md:grid-cols-[0.8fr_1.2fr]">
                              <label className="block space-y-2">
                                <span className="text-sm text-stone-600">Kind</span>
                                <select
                                  name="kind"
                                  defaultValue={memory.kind}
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
                                  defaultValue={memory.label}
                                  required
                                  className="w-full rounded-2xl border border-stone-300 bg-white px-4 py-3 outline-none transition focus:border-stone-950"
                                />
                              </label>
                            </div>

                            <label className="block space-y-2">
                              <span className="text-sm text-stone-600">Memory</span>
                              <textarea
                                name="value"
                                defaultValue={memory.value}
                                rows={4}
                                required
                                className="w-full rounded-2xl border border-stone-300 bg-white px-4 py-3 outline-none transition focus:border-stone-950"
                              />
                            </label>

                            <div className="grid gap-4 lg:grid-cols-[0.58fr_1.42fr]">
                              <label className="block space-y-2">
                                <span className="text-sm text-stone-600">Confidence</span>
                                <input
                                  name="confidence"
                                  type="number"
                                  min="0"
                                  max="1"
                                  step="0.01"
                                  defaultValue={memory.confidence.toFixed(2)}
                                  required
                                  className="w-full rounded-2xl border border-stone-300 bg-white px-4 py-3 outline-none transition focus:border-stone-950"
                                />
                              </label>

                              <div className="rounded-[1.35rem] border border-stone-200 bg-white p-4">
                                <p className="text-sm font-semibold text-stone-900">
                                  Audit trail
                                </p>
                                <p className="mt-3 text-sm leading-7 text-stone-700">
                                  &ldquo;{memory.sourceExcerpt}&rdquo;
                                </p>
                                <div className="mt-4 flex flex-wrap gap-2">
                                  {supportingEntryIds.map((entryId) => (
                                    <Link
                                      key={entryId}
                                      href={`/app/entries#entry-${entryId}`}
                                      className="rounded-full border border-stone-300 px-3 py-1.5 text-sm text-stone-700 transition hover:border-stone-950 hover:text-stone-950"
                                    >
                                      Source {entryId.slice(0, 8)}
                                    </Link>
                                  ))}
                                </div>
                              </div>
                            </div>

                            <div className="flex flex-wrap gap-3">
                              <button
                                type="submit"
                                className="rounded-full bg-[var(--accent)] px-5 py-3 text-sm font-semibold text-white transition hover:bg-[var(--accent-deep)]"
                              >
                                Save changes
                              </button>
                            </div>
                          </form>

                          <form action="/app/profile/delete-memory" method="post" className="mt-4">
                            <input type="hidden" name="memoryId" value={memory.id} />
                            <button
                              type="submit"
                              className="rounded-full border border-stone-300 px-4 py-2.5 text-sm font-semibold text-stone-700 transition hover:border-rose-400 hover:text-rose-700"
                            >
                              Delete memory
                            </button>
                          </form>
                        </article>
                      );
                    })}
                  </div>
                )}
              </section>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
