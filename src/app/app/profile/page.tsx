import Link from "next/link";

import {
  EXTRACTION_KIND_OPTIONS,
  LOW_CONFIDENCE_THRESHOLD,
} from "@/lib/constants";
import { requireCurrentUser } from "@/lib/auth/auth";
import {
  getOrCreateLatestProfileSnapshot,
  listApprovedMemories,
} from "@/lib/data";
import type { ApprovedMemoryRow } from "@/lib/db/schema";
import { findApprovedMemoryContradictions } from "@/lib/memory-analysis";
import { logProductEvent } from "@/lib/observability";
import { formatDateTime, sentenceCase, takeSnippet, unique } from "@/lib/utils";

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

  return unique([memory.sourceEntryId, ...memory.sourceRecordIds, ...evidenceEntryIds]);
}

function getConfidenceGuide(confidence: number) {
  if (confidence < LOW_CONFIDENCE_THRESHOLD) {
    return {
      label: "Needs validation",
      body: "Keep this separate from confirmed profile claims until a reviewer adds stronger evidence or adjusts the memory.",
    };
  }

  if (confidence < 0.85) {
    return {
      label: "Reviewable",
      body: "This approved memory has usable evidence, but the wording should stay close to the source snippets.",
    };
  }

  return {
    label: "Strongly supported",
    body: "This approved memory has high confidence and remains linked to the source records used to create it.",
  };
}

function MemoryEditorCard({
  memory,
  accent = "stone",
}: {
  memory: ApprovedMemoryRow;
  accent?: "stone" | "warm";
}) {
  const supportingEntryIds = getSupportingEntryIds(memory);
  const confidenceGuide = getConfidenceGuide(memory.confidence);

  return (
    <article
      id={`memory-${memory.id}`}
      className={
        accent === "warm"
          ? "scroll-mt-28 rounded-[1.5rem] border border-[rgba(181,91,62,0.22)] bg-white/90 p-5"
          : "scroll-mt-28 rounded-[1.5rem] border border-stone-200 bg-stone-50/80 p-5"
      }
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <span className="rounded-full bg-stone-950 px-3 py-1 text-xs uppercase tracking-[0.15em] text-white">
              {sentenceCase(memory.section)}
            </span>
            <span
              className={
                accent === "warm"
                  ? "rounded-full bg-[rgba(255,245,240,0.92)] px-3 py-1 text-xs uppercase tracking-[0.15em] text-[var(--accent-deep)]"
                  : "rounded-full bg-white px-3 py-1 text-xs uppercase tracking-[0.15em] text-stone-600"
              }
            >
              {sentenceCase(memory.kind)}
            </span>
            <span
              className={
                accent === "warm"
                  ? "rounded-full bg-[rgba(255,245,240,0.92)] px-3 py-1 text-xs uppercase tracking-[0.15em] text-[var(--accent-deep)]"
                  : "rounded-full bg-white px-3 py-1 text-xs uppercase tracking-[0.15em] text-stone-600"
              }
            >
              Confidence: {Math.round(memory.confidence * 100)}%
            </span>
            {memory.confidence < LOW_CONFIDENCE_THRESHOLD ? (
              <span className="rounded-full bg-amber-100 px-3 py-1 text-xs uppercase tracking-[0.15em] text-amber-800">
                Needs validation
              </span>
            ) : null}
          </div>
          <p className="mt-4 text-sm leading-6 text-stone-700">
            Durable memory stays editable, deletable, and linked back to source evidence.
          </p>
          <p className="mt-2 text-sm leading-6 text-stone-600">
            {confidenceGuide.label}: {confidenceGuide.body}
          </p>
        </div>

        <form action="/app/profile/delete-memory" method="post">
          <input type="hidden" name="memoryId" value={memory.id} />
          <button
            type="submit"
            className="rounded-full border border-stone-300 px-4 py-2.5 text-sm font-semibold text-stone-700 transition hover:border-rose-400 hover:text-rose-700"
          >
            Delete memory
          </button>
        </form>
      </div>

      <form action="/app/profile/update-memory" method="post" className="mt-4 space-y-4">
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

        <div className="grid gap-4 lg:grid-cols-[0.55fr_1.45fr]">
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

          <div
            className={
              accent === "warm"
                ? "rounded-[1.35rem] border border-[rgba(181,91,62,0.18)] bg-[rgba(255,245,240,0.72)] p-4"
                : "rounded-[1.35rem] border border-stone-200 bg-white p-4"
            }
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm font-semibold text-stone-900">Evidence and provenance</p>
              <span className="rounded-full bg-white px-3 py-1 text-xs text-stone-600">
                {memory.evidence.length} evidence item(s)
              </span>
            </div>
            <p className="mt-3 text-sm leading-7 text-stone-700">
              Primary excerpt: &ldquo;{memory.sourceExcerpt}&rdquo;
            </p>
            <p className="mt-3 text-sm leading-7 text-stone-700">
              {memory.confidenceRationale}
            </p>

            {memory.evidence.length > 0 ? (
              <ul className="mt-4 space-y-3">
                {memory.evidence.slice(0, 3).map((item, index) => (
                  <li
                    key={`${memory.id}-${item.rawEntryId ?? index}-${index}`}
                    className="rounded-[1rem] border border-stone-200 bg-white px-3 py-3"
                  >
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs uppercase tracking-[0.15em] text-stone-500">
                        Approved source evidence {index + 1}
                      </p>
                      {item.rawEntryId ? (
                        <Link
                          href={`/app/entries#entry-${item.rawEntryId}`}
                          className="rounded-full bg-stone-950 px-3 py-1 text-xs font-semibold text-white transition hover:bg-stone-800"
                        >
                          Open source {item.rawEntryId.slice(0, 8)}
                        </Link>
                      ) : null}
                    </div>
                    <p className="text-sm leading-6 text-stone-700">
                      &ldquo;{item.snippet ?? memory.sourceExcerpt}&rdquo;
                    </p>
                    {item.rationale ? (
                      <p className="mt-2 text-sm leading-6 text-stone-600">{item.rationale}</p>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : null}

            <p className="mt-4 text-xs uppercase tracking-[0.15em] text-stone-500">
              {supportingEntryIds.length} linked source record(s)
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              {supportingEntryIds.map((entryId) => (
                <Link
                  key={entryId}
                  href={`/app/entries#entry-${entryId}`}
                  className="rounded-full border border-stone-950 bg-white px-3 py-1.5 text-sm font-semibold text-stone-900 transition hover:bg-stone-950 hover:text-white"
                >
                  Open linked source {entryId.slice(0, 8)}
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
            Save memory edits
          </button>
        </div>
      </form>
    </article>
  );
}

export default async function ProfilePage() {
  const user = await requireCurrentUser();
  const [approvedMemory, snapshot] = await Promise.all([
    listApprovedMemories(user.id),
    getOrCreateLatestProfileSnapshot(user.id),
  ]);

  logProductEvent("profile_viewed", {
    user_id: user.id,
    profile_snapshot_id: snapshot.id,
    profile_snapshot_version: snapshot.version,
    approved_memory_count: approvedMemory.length,
  });

  const groupedMemories = PROFILE_GROUPS.map((group) => ({
    ...group,
    memories: approvedMemory.filter((memory) => getProfileGroup(memory) === group.id),
  }));
  const openQuestionsGroup = groupedMemories.find(
    (group) => group.id === "open-questions",
  ) ?? {
    ...PROFILE_GROUPS.find((group) => group.id === "open-questions")!,
    memories: [],
  };
  const primaryGroups = groupedMemories.filter((group) => group.id !== "open-questions");
  const populatedPrimaryGroups = primaryGroups.filter((group) => group.memories.length > 0);
  const snapshotContradictionAlerts = snapshot.snapshot.contradictionAlerts ?? [];
  const contradictionClusters = findApprovedMemoryContradictions(
    approvedMemory.map((memory) => ({
      id: memory.id,
      section: memory.section,
      kind: memory.kind,
      label: memory.label,
      value: memory.value,
      confidence: memory.confidence,
    })),
  );
  const embeddingFailures = approvedMemory.filter((memory) => memory.embeddingStatus === "failed");

  return (
    <div className="space-y-6">
      <section className="rounded-[2rem] border border-stone-300/80 bg-white/90 p-6 shadow-sm">
        <div className="grid gap-6 lg:grid-cols-[1.1fr_0.9fr]">
          <div>
            <p className="font-mono text-xs uppercase tracking-[0.3em] text-stone-500">
              Profile dashboard
            </p>
            <h2 className="mt-3 font-display text-4xl text-stone-950">
              Approved memory, organized for review, editing, and audit.
            </h2>
            <p className="mt-4 max-w-3xl text-stone-700">
              This dashboard is generated from approved memory only. Pending candidates never
              appear here, and every approved memory keeps evidence, source links, edit controls,
              and delete controls visible.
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

          <div className="space-y-4">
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

            <div className="rounded-[1.75rem] border border-stone-200 bg-stone-50/80 p-5">
              <p className="font-semibold text-stone-900">Trust cues on this page</p>
              <ul className="mt-3 space-y-2 text-sm leading-6 text-stone-700">
                <li>Approved memory only: no pending candidates appear here.</li>
                <li>Evidence and source-entry links are attached to every durable memory.</li>
                <li>Any contradiction cluster is surfaced separately for audit.</li>
              </ul>
            </div>
          </div>
        </div>
      </section>

      <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {[
          { label: "Approved memories", value: approvedMemory.length },
          { label: "Profile groups", value: populatedPrimaryGroups.length },
          { label: "Confirmed", value: snapshot.snapshot.confirmedCount },
          { label: "Unresolved", value: snapshot.snapshot.unresolvedCount },
          { label: "Contradiction clusters", value: contradictionClusters.length },
          { label: "Snapshot alerts", value: snapshotContradictionAlerts.length },
          { label: "Embedding issues", value: embeddingFailures.length },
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
          <p className="text-lg font-semibold text-stone-900">No approved memories yet</p>
          <p className="mt-3">
            Approve candidates from the review screen to make the profile dashboard meaningful.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <Link
              href="/app/review"
              className="rounded-full bg-stone-950 px-5 py-3 text-sm font-semibold text-white transition hover:bg-stone-800"
            >
              Open review
            </Link>
            <Link
              href="/app/entries"
              className="rounded-full border border-stone-300 px-5 py-3 text-sm font-semibold text-stone-700 transition hover:border-stone-950 hover:text-stone-950"
            >
              Add source material
            </Link>
          </div>
        </section>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[0.76fr_1.24fr]">
          <aside className="space-y-4">
            {embeddingFailures.length > 0 ? (
              <section className="rounded-[2rem] border border-rose-200 bg-rose-50/80 p-6 shadow-sm">
                <p className="font-mono text-xs uppercase tracking-[0.3em] text-rose-700">
                  Similarity status
                </p>
                <p className="mt-3 text-sm leading-7 text-rose-900">
                  {embeddingFailures.length} approved{" "}
                  {embeddingFailures.length === 1 ? "memory has" : "memories have"} pending or
                  failed embedding refresh work. Review and editing still work normally while the
                  background queue retries.
                </p>
              </section>
            ) : null}

            <section className="rounded-[2rem] border border-stone-300/80 bg-white/90 p-6 shadow-sm">
              <p className="font-mono text-xs uppercase tracking-[0.3em] text-stone-500">
                Group overview
              </p>
              <div className="mt-4 space-y-3">
                {primaryGroups.map((group) => (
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
                    <p className="mt-2 text-sm leading-6 text-stone-600">{group.description}</p>
                  </div>
                ))}
              </div>
            </section>

            <section className="rounded-[2rem] border border-[rgba(181,91,62,0.24)] bg-[rgba(255,245,240,0.92)] p-6 shadow-sm">
              <p className="font-mono text-xs uppercase tracking-[0.3em] text-stone-500">
                Open questions
              </p>
              <div className="mt-4 rounded-[1.4rem] border border-[rgba(181,91,62,0.16)] bg-white/80 p-4">
                <div className="flex items-center justify-between gap-3">
                  <p className="font-semibold text-stone-900">Needs validation or follow-up</p>
                  <span className="rounded-full bg-[rgba(255,245,240,0.92)] px-3 py-1 text-xs text-[var(--accent-deep)]">
                    {openQuestionsGroup.memories.length}
                  </span>
                </div>
                <p className="mt-2 text-sm leading-6 text-stone-700">
                  Lower-confidence or uncertainty memories stay separate so the profile can
                  show what is still unresolved.
                </p>
              </div>
            </section>

            <section className="rounded-[2rem] border border-rose-200/70 bg-rose-50/60 p-6 shadow-sm">
              <p className="font-mono text-xs uppercase tracking-[0.3em] text-stone-500">
                Contradictions
              </p>
              <div className="mt-4 rounded-[1.4rem] border border-rose-200/70 bg-white/85 p-4">
                <div className="flex items-center justify-between gap-3">
                  <p className="font-semibold text-stone-900">Approved memory conflict check</p>
                  <span className="rounded-full bg-rose-50 px-3 py-1 text-xs text-rose-700">
                    {contradictionClusters.length}
                  </span>
                </div>
                {contradictionClusters.length === 0 ? (
                  <p className="mt-2 text-sm leading-6 text-stone-700">
                    No contradiction clusters are currently visible across approved memories.
                  </p>
                ) : (
                  <ul className="mt-3 space-y-3">
                    {contradictionClusters.map((item) => (
                      <li
                        key={item.memoryIds.join("|")}
                        className="rounded-xl bg-rose-50/60 px-3 py-3"
                      >
                        <p className="font-semibold text-stone-900">{item.label}</p>
                        <p className="mt-2 text-sm leading-6 text-stone-700">
                          {takeSnippet(item.summary, 160)}
                        </p>
                        <div className="mt-3 flex flex-wrap gap-2">
                          {item.memoryIds.map((memoryId) => (
                            <Link
                              key={memoryId}
                              href={`/app/profile#memory-${memoryId}`}
                              className="rounded-full border border-rose-200 bg-white px-3 py-1.5 text-sm text-rose-700 transition hover:border-rose-400"
                            >
                              Open memory {memoryId.slice(0, 8)}
                            </Link>
                          ))}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>

            <section className="rounded-[2rem] border border-stone-300/80 bg-white/90 p-6 shadow-sm">
              <p className="font-mono text-xs uppercase tracking-[0.3em] text-stone-500">
                Snapshot split
              </p>
              <div className="mt-4 space-y-4">
                <div>
                  <p className="text-sm font-semibold text-stone-900">Confirmed knowledge</p>
                  <ul className="mt-2 space-y-2 text-sm leading-6 text-stone-700">
                    {(snapshot.snapshot.confirmedKnowledge.length === 0
                      ? ["No high-confidence approved memories yet."]
                      : snapshot.snapshot.confirmedKnowledge
                    ).map((item) => (
                      <li key={item} className="rounded-xl bg-stone-50 px-3 py-2">
                        {item}
                      </li>
                    ))}
                  </ul>
                </div>

                <div>
                  <p className="text-sm font-semibold text-stone-900">Unresolved gaps</p>
                  <ul className="mt-2 space-y-2 text-sm leading-6 text-stone-700">
                    {(snapshot.snapshot.unresolvedGaps.length === 0
                      ? ["No unresolved gaps are currently recorded."]
                      : snapshot.snapshot.unresolvedGaps
                    ).map((item) => (
                      <li key={item} className="rounded-xl bg-[rgba(255,245,240,0.92)] px-3 py-2">
                        {item}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </section>
          </aside>

          <div className="space-y-5">
            {openQuestionsGroup.memories.length > 0 ? (
              <section className="rounded-[2rem] border border-[rgba(181,91,62,0.24)] bg-[rgba(255,245,240,0.92)] p-6 shadow-sm">
                <div className="flex flex-wrap items-end justify-between gap-3 border-b border-[rgba(181,91,62,0.18)] pb-4">
                  <div>
                    <p className="font-mono text-xs uppercase tracking-[0.3em] text-stone-500">
                      {openQuestionsGroup.title}
                    </p>
                    <h3 className="mt-2 font-display text-2xl text-stone-950">
                      {openQuestionsGroup.memories.length}{" "}
                      {openQuestionsGroup.memories.length === 1 ? "memory" : "memories"} still
                      need confirmation
                    </h3>
                    <p className="mt-3 max-w-xl text-sm leading-6 text-stone-700">
                      These memories are approved but intentionally separated from the
                      confirmed profile so a reviewer can follow up on them quickly.
                    </p>
                  </div>
                </div>

                <div className="mt-5 space-y-4">
                  {openQuestionsGroup.memories.map((memory) => (
                    <MemoryEditorCard key={memory.id} memory={memory} accent="warm" />
                  ))}
                </div>
              </section>
            ) : null}

            {primaryGroups.map((group) => (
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
                    {group.memories.map((memory) => (
                      <MemoryEditorCard key={memory.id} memory={memory} />
                    ))}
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
