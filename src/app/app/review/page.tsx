import Link from "next/link";

import {
  EXTRACTION_KIND_OPTIONS,
  LOW_CONFIDENCE_THRESHOLD,
} from "@/lib/constants";
import { requireCurrentUser } from "@/lib/auth/auth";
import { listApprovedMemories, listPendingCandidates } from "@/lib/data";
import { formatDateTime, sentenceCase, takeSnippet } from "@/lib/utils";

type ReviewRecord = {
  id: string;
  label: string;
  value: string;
  evidence: Array<Record<string, string>>;
  sourceRecordIds: string[];
};

function formatSimilarityScore(score: number) {
  return `${Math.round(score * 100)}% similarity`;
}

function getConfidenceGuide(confidence: number, signal?: string) {
  if (signal === "open_question") {
    return {
      label: "Open question",
      body: "Treat this as unresolved until the source material is clearer or more evidence is added.",
    };
  }

  if (confidence < LOW_CONFIDENCE_THRESHOLD) {
    return {
      label: "Low confidence",
      body: "The extractor is uncertain. Read the source snippets before approving or merge only when the wording is clearly supported.",
    };
  }

  if (confidence < 0.85) {
    return {
      label: "Medium confidence",
      body: "The evidence looks usable, but the reviewer should still check that the wording does not overreach.",
    };
  }

  return {
    label: "High confidence",
    body: "The source evidence strongly supports the candidate, but approval is still the required memory write.",
  };
}

function getSuggestionEvidenceSnippets(
  candidate: ReviewRecord,
  target: ReviewRecord,
  sharedSourceRecordIds: string[],
) {
  if (sharedSourceRecordIds.length === 0) {
    return [];
  }

  const snippets = [
    ...candidate.evidence
      .filter((item) => sharedSourceRecordIds.includes(item.rawEntryId ?? ""))
      .map((item) => item.snippet)
      .filter((value): value is string => Boolean(value)),
    ...target.evidence
      .filter((item) => sharedSourceRecordIds.includes(item.rawEntryId ?? ""))
      .map((item) => item.snippet)
      .filter((value): value is string => Boolean(value)),
  ];

  return Array.from(new Set(snippets)).slice(0, 2);
}

export default async function ReviewPage() {
  const user = await requireCurrentUser();
  const [candidates, approvedMemories] = await Promise.all([
    listPendingCandidates(user.id),
    listApprovedMemories(user.id),
  ]);
  const approvedMemoryById = new Map(approvedMemories.map((memory) => [memory.id, memory]));
  const candidateById = new Map(candidates.map((candidate) => [candidate.id, candidate]));
  const needsConfirmation = candidates.filter((candidate) => candidate.needsUserConfirmation);
  const possibleDuplicates = candidates.filter((candidate) => candidate.reviewFlag === "duplicate");
  const possibleContradictions = candidates.filter(
    (candidate) => candidate.reviewFlag === "contradiction",
  );
  const readyToApprove = candidates.filter(
    (candidate) =>
      !candidate.needsUserConfirmation &&
      candidate.reviewFlag === "standard" &&
      candidate.confidence >= LOW_CONFIDENCE_THRESHOLD,
  );

  return (
    <div className="space-y-6">
      <section className="rounded-[2rem] border border-stone-300/80 bg-white/90 p-6 shadow-sm">
        <div className="grid gap-6 lg:grid-cols-[1.15fr_0.85fr]">
          <div>
            <p className="font-mono text-xs uppercase tracking-[0.3em] text-stone-500">
              Review
            </p>
            <h2 className="mt-3 font-display text-4xl text-stone-950">
              Review every candidate before it becomes durable memory.
            </h2>
            <p className="mt-4 max-w-3xl text-stone-700">
              This is the trust checkpoint. A tester should be able to read the extracted
              memory, inspect the supporting evidence, compare it with existing approved
              memory, and decide whether to approve, merge, edit, or reject it without live help.
            </p>

            <div className="mt-6 grid gap-3 sm:grid-cols-3">
              {[
                "Read the candidate first, then inspect its evidence trail.",
                "Merge when it clearly updates an existing approved memory.",
                "Reject anything vague, duplicated, or unsupported.",
              ].map((item) => (
                <div
                  key={item}
                  className="rounded-[1.35rem] border border-stone-200 bg-stone-50/80 px-4 py-4 text-sm leading-6 text-stone-700"
                >
                  {item}
                </div>
              ))}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
            {[
              { label: "Pending candidates", value: candidates.length },
              { label: "Needs confirmation", value: needsConfirmation.length },
              { label: "Possible duplicates", value: possibleDuplicates.length },
              { label: "Potential contradictions", value: possibleContradictions.length },
              { label: "Ready to approve", value: readyToApprove.length },
              {
                label: "Similarity issues",
                value: candidates.filter((candidate) => candidate.embeddingStatus === "failed")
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
          <p className="text-lg font-semibold text-stone-900">
            No pending candidates right now
          </p>
          <p className="mt-3">
            Add source material on the entries page. Extraction starts automatically,
            then candidates appear here for approval, merge, edit, or rejection.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <Link
              href="/app/entries"
              className="rounded-full bg-stone-950 px-5 py-3 text-sm font-semibold text-white transition hover:bg-stone-800"
            >
              Open entries
            </Link>
            <Link
              href="/app/profile"
              className="rounded-full border border-stone-300 px-5 py-3 text-sm font-semibold text-stone-700 transition hover:border-stone-950 hover:text-stone-950"
            >
              Inspect approved memory
            </Link>
          </div>
        </section>
      ) : (
        <>
          <section className="grid gap-4 lg:grid-cols-3">
            {[
              {
                title: "Needs confirmation first",
                count: needsConfirmation.length,
                body:
                  needsConfirmation.length > 0
                    ? "These candidates have lower confidence or an explicit confirmation flag."
                    : "No candidates are currently waiting on explicit confirmation.",
                target: needsConfirmation[0] ? `#candidate-${needsConfirmation[0].id}` : null,
              },
              {
                title: "Check for duplicates",
                count: possibleDuplicates.length,
                body:
                  possibleDuplicates.length > 0
                    ? "These candidates likely belong with an existing approved memory."
                    : "No high-similarity merge suggestions are currently flagged.",
                target: possibleDuplicates[0]
                  ? `#candidate-${possibleDuplicates[0].id}`
                  : null,
              },
              {
                title: "Resolve contradictions",
                count: possibleContradictions.length,
                body:
                  possibleContradictions.length > 0
                    ? "These candidates may conflict with approved memory or conflicting phrasing."
                    : "No explicit contradictions are currently flagged.",
                target: possibleContradictions[0]
                  ? `#candidate-${possibleContradictions[0].id}`
                  : null,
              },
            ].map((card) => (
              <article
                key={card.title}
                className="rounded-[1.7rem] border border-stone-200 bg-white/90 p-5 shadow-sm"
              >
                <div className="flex items-center justify-between gap-3">
                  <p className="font-semibold text-stone-900">{card.title}</p>
                  <span className="rounded-full bg-stone-100 px-3 py-1 text-xs uppercase tracking-[0.15em] text-stone-600">
                    {card.count}
                  </span>
                </div>
                <p className="mt-3 text-sm leading-6 text-stone-700">{card.body}</p>
                {card.target ? (
                  <Link
                    href={card.target}
                    className="mt-4 inline-flex text-sm font-semibold text-[var(--accent-deep)] underline-offset-4 hover:underline"
                  >
                    Jump to first item
                  </Link>
                ) : null}
              </article>
            ))}
          </section>

          <div className="space-y-5">
            {candidates.map((candidate) => {
              const mergeTargets = approvedMemories.filter(
                (memory) => memory.section === candidate.section,
              );
              const similaritySuggestions = candidate.similaritySuggestions.flatMap((suggestion) => {
                const target =
                  suggestion.targetType === "approved_memory"
                    ? approvedMemoryById.get(suggestion.targetId)
                    : candidateById.get(suggestion.targetId);

                if (!target) {
                  return [];
                }

                return [
                  {
                    ...suggestion,
                    target,
                    sharedEvidenceSnippets: getSuggestionEvidenceSnippets(
                      candidate,
                      target,
                      suggestion.sharedSourceRecordIds,
                    ),
                  },
                ];
              });
              const recommendedMergeSuggestion = similaritySuggestions.find(
                (suggestion) => suggestion.targetType === "approved_memory",
              );
              const recommendedMergeTarget =
                recommendedMergeSuggestion?.targetType === "approved_memory"
                  ? recommendedMergeSuggestion.target
                  : approvedMemories.find((memory) => memory.id === candidate.mergeTargetMemoryId);
              const contradictionTargets = approvedMemories.filter((memory) =>
                candidate.contradictionMemoryIds.includes(memory.id),
              );
              const confidenceGuide = getConfidenceGuide(
                candidate.confidence,
                candidate.signal,
              );

              return (
                <section
                  key={candidate.id}
                  id={`candidate-${candidate.id}`}
                  className="scroll-mt-28 rounded-[2rem] border border-stone-300/80 bg-white/90 p-6 shadow-sm"
                >
                  <div className="flex flex-wrap items-start justify-between gap-4 border-b border-stone-200 pb-5">
                    <div className="max-w-4xl">
                      <div className="flex flex-wrap items-center gap-3">
                        <span className="rounded-full bg-stone-950 px-3 py-1 text-xs uppercase tracking-[0.2em] text-white">
                          {sentenceCase(candidate.section)}
                        </span>
                        <span className="rounded-full bg-stone-100 px-3 py-1 text-xs uppercase tracking-[0.2em] text-stone-600">
                          {sentenceCase(candidate.kind)}
                        </span>
                        <span className="rounded-full bg-stone-100 px-3 py-1 text-xs uppercase tracking-[0.2em] text-stone-600">
                          Confidence: {Math.round(candidate.confidence * 100)}%
                        </span>
                        {candidate.needsUserConfirmation ? (
                          <span className="rounded-full bg-amber-100 px-3 py-1 text-xs uppercase tracking-[0.2em] text-amber-800">
                            Needs confirmation
                          </span>
                        ) : null}
                        {candidate.reviewFlag === "duplicate" ? (
                          <span className="rounded-full bg-sky-100 px-3 py-1 text-xs uppercase tracking-[0.2em] text-sky-800">
                            Similar memory found
                          </span>
                        ) : null}
                        {candidate.reviewFlag === "contradiction" ? (
                          <span className="rounded-full bg-rose-100 px-3 py-1 text-xs uppercase tracking-[0.2em] text-rose-800">
                            Potential contradiction
                          </span>
                        ) : null}
                        {candidate.confidence < LOW_CONFIDENCE_THRESHOLD ? (
                          <span className="rounded-full bg-amber-100 px-3 py-1 text-xs uppercase tracking-[0.2em] text-amber-800">
                            Low confidence
                          </span>
                        ) : null}
                        {candidate.embeddingStatus === "processing" ||
                        candidate.embeddingStatus === "pending" ? (
                          <span className="rounded-full bg-indigo-100 px-3 py-1 text-xs uppercase tracking-[0.2em] text-indigo-800">
                            Similarity indexing
                          </span>
                        ) : null}
                        {candidate.embeddingStatus === "failed" ? (
                          <span className="rounded-full bg-rose-100 px-3 py-1 text-xs uppercase tracking-[0.2em] text-rose-800">
                            Similarity unavailable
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

                    <div className="rounded-[1.3rem] border border-stone-200 bg-stone-50/80 px-4 py-3 text-sm text-stone-700">
                      <p className="font-semibold text-stone-900">Quick scan</p>
                      <p className="mt-2">{candidate.evidence.length} evidence item(s)</p>
                      <p className="mt-1">{candidate.sourceRecordIds.length} source record(s)</p>
                      <p className="mt-1">{similaritySuggestions.length} similarity suggestion(s)</p>
                      <p className="mt-1">{contradictionTargets.length} contradiction target(s)</p>
                      <p className="mt-3 text-xs uppercase tracking-[0.2em] text-stone-500">
                        Proposed {formatDateTime(candidate.createdAt)}
                      </p>
                    </div>
                  </div>

                  <div className="mt-6 grid gap-6 xl:grid-cols-[1.12fr_0.88fr]">
                    <form action="/app/review/approve" method="post" className="space-y-5">
                      <input type="hidden" name="candidateId" value={candidate.id} />

                      <div className="rounded-[1.5rem] border border-stone-200 bg-stone-50/80 p-5">
                        <p className="font-semibold text-stone-900">Reviewable draft</p>
                        <p className="mt-2 text-sm leading-6 text-stone-700">
                          Edit the draft if needed, then either approve it as a new durable memory
                          or merge it into an existing approved one.
                        </p>
                      </div>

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

                      <label className="block max-w-xs space-y-2">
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

                      <div className="grid gap-4 lg:grid-cols-2">
                        <section className="rounded-[1.5rem] border border-stone-200 bg-stone-50/80 p-5">
                          <p className="font-semibold text-stone-900">
                            Approve as new durable memory
                          </p>
                          <p className="mt-2 text-sm leading-6 text-stone-600">
                            Use this when the candidate should stay separate from your existing
                            approved memories.
                          </p>
                          <button
                            type="submit"
                            className="mt-4 rounded-full bg-[var(--accent)] px-5 py-3 text-sm font-semibold text-white transition hover:bg-[var(--accent-deep)]"
                          >
                            Approve as new memory
                          </button>
                        </section>

                        <section className="rounded-[1.5rem] border border-sky-200 bg-sky-50/70 p-5">
                          <div className="flex items-center justify-between gap-3">
                            <p className="font-semibold text-stone-900">Merge into approved memory</p>
                            {recommendedMergeTarget ? (
                              <span className="rounded-full bg-white px-3 py-1 text-xs uppercase tracking-[0.15em] text-sky-800">
                                Suggested
                              </span>
                            ) : null}
                          </div>
                          <p className="mt-2 text-sm leading-6 text-stone-600">
                            Use merge when this candidate adds detail or better evidence to an
                            approved memory that already exists.
                          </p>
                          <label className="mt-4 block space-y-2">
                            <span className="text-sm text-stone-600">Target memory</span>
                            <select
                              name="targetMemoryId"
                              defaultValue={candidate.mergeTargetMemoryId ?? ""}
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
                          {recommendedMergeTarget ? (
                            <div className="mt-4 rounded-[1.2rem] border border-sky-200 bg-white px-4 py-3 text-sm text-stone-700">
                              <div className="flex flex-wrap items-center justify-between gap-3">
                                <p className="font-semibold text-stone-900">Suggested target</p>
                                {recommendedMergeSuggestion ? (
                                  <span className="rounded-full bg-sky-50 px-3 py-1 text-xs uppercase tracking-[0.15em] text-sky-800">
                                    {formatSimilarityScore(
                                      recommendedMergeSuggestion.similarityScore,
                                    )}
                                  </span>
                                ) : null}
                              </div>
                              <p className="mt-2">
                                <strong>{recommendedMergeTarget.label}</strong>
                              </p>
                              <p className="mt-2 leading-6">
                                {takeSnippet(recommendedMergeTarget.value, 120)}
                              </p>
                              <div className="mt-3 rounded-[1rem] border border-stone-200 bg-stone-50 px-3 py-3">
                                <p className="text-xs uppercase tracking-[0.15em] text-stone-500">
                                  Shared evidence
                                </p>
                                {recommendedMergeSuggestion?.sharedEvidenceSnippets.length ? (
                                  <ul className="mt-2 space-y-2">
                                    {recommendedMergeSuggestion.sharedEvidenceSnippets.map(
                                      (snippet) => (
                                        <li key={snippet} className="text-sm leading-6 text-stone-700">
                                          &ldquo;{takeSnippet(snippet, 120)}&rdquo;
                                        </li>
                                      ),
                                    )}
                                  </ul>
                                ) : (
                                  <p className="mt-2 text-sm leading-6 text-stone-600">
                                    No overlapping source evidence is stored yet, so this suggestion
                                    is driven by semantic similarity in the normalized text.
                                  </p>
                                )}
                              </div>
                              <Link
                                href={`/app/profile#memory-${recommendedMergeTarget.id}`}
                                className="mt-4 inline-flex text-sm font-semibold text-sky-800 underline-offset-4 hover:underline"
                              >
                                Open target memory
                              </Link>
                            </div>
                          ) : null}
                          <button
                            type="submit"
                            formAction="/app/review/merge"
                            disabled={mergeTargets.length === 0}
                            className="mt-4 rounded-full border border-stone-950 px-5 py-3 text-sm font-semibold text-stone-950 transition hover:bg-stone-950 hover:text-white disabled:cursor-not-allowed disabled:border-stone-200 disabled:text-stone-400"
                          >
                            Merge into selected memory
                          </button>
                        </section>
                      </div>

                      <div className="flex flex-wrap gap-3">
                        <button
                          type="submit"
                          formAction="/app/review/edit"
                          className="rounded-full border border-stone-300 px-5 py-3 text-sm font-semibold text-stone-700 transition hover:border-stone-950 hover:text-stone-950"
                        >
                          Save edits
                        </button>
                      </div>

                      <p className="text-sm text-stone-500">
                        Edit the fields above before approving or merging. Merge preserves the
                        current approved memory while attaching this candidate&apos;s evidence trail to it.
                      </p>
                    </form>

                    <aside className="space-y-4">
                      <div className="rounded-[1.5rem] border border-stone-200 bg-stone-50/80 p-5">
                        <div className="flex items-center justify-between gap-3">
                          <p className="font-semibold text-stone-900">Evidence trail</p>
                          <span className="rounded-full bg-white px-3 py-1 text-xs text-stone-600">
                            {candidate.evidence.length}
                          </span>
                        </div>
                        <p className="mt-3 text-sm leading-6 text-stone-700">
                          These source snippets are the reason this candidate exists. Open the
                          linked raw entry when the wording needs a full-source check.
                        </p>
                        <ul className="mt-4 space-y-3">
                          {candidate.evidence.map((item, index) => (
                            <li
                              key={`${candidate.id}-${item.rawEntryId ?? index}-${index}`}
                              className="rounded-[1.2rem] border border-stone-200 bg-white p-4"
                            >
                              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                                <p className="text-xs uppercase tracking-[0.15em] text-stone-500">
                                  Source evidence {index + 1}
                                </p>
                                <span className="rounded-full bg-stone-100 px-3 py-1 text-xs text-stone-600">
                                  Entry {(item.rawEntryId ?? candidate.sourceEntryId).slice(0, 8)}
                                </span>
                              </div>
                              <p className="text-sm leading-6 text-stone-700">
                                &ldquo;{item.snippet ?? candidate.sourceExcerpt}&rdquo;
                              </p>
                              {item.rationale ? (
                                <p className="mt-2 text-sm leading-6 text-stone-600">
                                  {item.rationale}
                                </p>
                              ) : null}
                              <div className="mt-3 flex flex-wrap items-center gap-2">
                                <Link
                                  href={`/app/entries#entry-${item.rawEntryId ?? candidate.sourceEntryId}`}
                                  className="rounded-full bg-stone-950 px-3 py-1.5 text-sm font-semibold text-white transition hover:bg-stone-800"
                                >
                                  Open linked source
                                </Link>
                              </div>
                            </li>
                          ))}
                        </ul>
                      </div>

                      <div className="rounded-[1.5rem] border border-stone-200 bg-stone-50/80 p-5">
                        <div className="flex items-center justify-between gap-3">
                          <p className="font-semibold text-stone-900">Reliability</p>
                          <span className="rounded-full bg-white px-3 py-1 text-xs text-stone-600">
                            {confidenceGuide.label}
                          </span>
                        </div>
                        <p className="mt-3 text-sm leading-7 text-stone-700">
                          {confidenceGuide.body}
                        </p>
                        <div
                          aria-label={`Confidence ${Math.round(candidate.confidence * 100)} percent`}
                          className="mt-4 h-2 rounded-full bg-stone-200"
                        >
                          <div
                            className="h-2 rounded-full bg-[var(--accent)]"
                            style={{
                              width: `${Math.max(8, Math.round(candidate.confidence * 100))}%`,
                            }}
                          />
                        </div>
                        <div className="mt-4 rounded-[1.2rem] border border-stone-200 bg-white p-4">
                          <p className="text-xs uppercase tracking-[0.15em] text-stone-500">
                            Confidence rationale
                          </p>
                          <p className="mt-2 text-sm leading-6 text-stone-700">
                            {candidate.confidenceRationale}
                          </p>
                        </div>
                        {candidate.embeddingStatus === "failed" ? (
                          <div className="mt-4 rounded-[1.2rem] border border-rose-200 bg-rose-50 px-4 py-3">
                            <p className="text-xs uppercase tracking-[0.15em] text-rose-700">
                              Similarity status
                            </p>
                            <p className="mt-2 text-sm leading-6 text-rose-800">
                              {candidate.embeddingErrorMessage ??
                                "Similarity suggestions are temporarily unavailable, but you can still review this memory normally."}
                            </p>
                          </div>
                        ) : null}
                      </div>

                      <div className="rounded-[1.5rem] border border-stone-200 bg-stone-50/80 p-5">
                        <div className="flex items-center justify-between gap-3">
                          <p className="font-semibold text-stone-900">Conflict check</p>
                          <span className="rounded-full bg-white px-3 py-1 text-xs text-stone-600">
                            {contradictionTargets.length}
                          </span>
                        </div>
                        {contradictionTargets.length === 0 ? (
                          <p className="mt-3 text-sm leading-7 text-stone-600">
                            {candidate.reviewFlag === "contradiction"
                              ? "The extractor found conflicting phrasing in the source material, even though no approved memory target was matched automatically."
                              : "No conflicting approved memories were detected for this candidate."}
                          </p>
                        ) : (
                          <ul className="mt-3 space-y-3">
                            {contradictionTargets.map((memory) => (
                              <li
                                key={memory.id}
                                className="rounded-[1.2rem] border border-stone-200 bg-white p-4"
                              >
                                <p className="font-semibold text-stone-900">{memory.label}</p>
                                <p className="mt-2 text-sm leading-6 text-stone-700">
                                  {takeSnippet(memory.value, 120)}
                                </p>
                                <Link
                                  href={`/app/profile#memory-${memory.id}`}
                                  className="mt-3 inline-flex text-sm font-semibold text-rose-700 underline-offset-4 hover:underline"
                                >
                                  Open approved memory
                                </Link>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>

                      <div className="rounded-[1.5rem] border border-stone-200 bg-stone-50/80 p-5">
                        <div className="flex items-center justify-between gap-3">
                          <p className="font-semibold text-stone-900">Similarity check</p>
                          <span className="rounded-full bg-white px-3 py-1 text-xs text-stone-600">
                            {similaritySuggestions.length}
                          </span>
                        </div>
                        {similaritySuggestions.length === 0 ? (
                          <p className="mt-3 text-sm leading-7 text-stone-600">
                            {candidate.embeddingStatus === "failed"
                              ? "Similarity suggestions are unavailable for this candidate right now."
                              : candidate.embeddingStatus === "pending" ||
                                  candidate.embeddingStatus === "processing"
                                ? "The background embedding job is still computing similarity suggestions."
                                : "No strong semantic matches were found in this section yet."}
                          </p>
                        ) : (
                          <ul className="mt-3 space-y-3">
                            {similaritySuggestions.slice(0, 3).map((suggestion) => (
                              <li
                                key={`${candidate.id}-${suggestion.targetType}-${suggestion.targetId}`}
                                className={
                                  recommendedMergeTarget?.id === suggestion.target.id
                                    ? "rounded-[1.2rem] border border-sky-200 bg-white p-4"
                                    : "rounded-[1.2rem] border border-stone-200 bg-white p-4"
                                }
                              >
                                <div className="flex flex-wrap items-center justify-between gap-3">
                                  <p className="font-semibold text-stone-900">
                                    {suggestion.target.label}
                                  </p>
                                  <span className="rounded-full bg-stone-50 px-3 py-1 text-xs uppercase tracking-[0.15em] text-stone-700">
                                    {formatSimilarityScore(suggestion.similarityScore)}
                                  </span>
                                </div>
                                <p className="mt-2 text-sm leading-6 text-stone-700">
                                  {takeSnippet(suggestion.target.value, 120)}
                                </p>
                                <p className="mt-2 text-xs uppercase tracking-[0.15em] text-stone-500">
                                  {suggestion.targetType === "approved_memory"
                                    ? "Approved memory"
                                    : "Pending candidate"}
                                </p>
                                <p className="mt-2 text-sm leading-6 text-stone-600">
                                  {suggestion.sharedEvidenceSnippets.length > 0
                                    ? `Shared evidence: ${takeSnippet(
                                        suggestion.sharedEvidenceSnippets[0] ?? "",
                                        110,
                                      )}`
                                    : "Shared evidence: none yet in stored source overlap."}
                                </p>
                                <Link
                                  href={
                                    suggestion.targetType === "approved_memory"
                                      ? `/app/profile#memory-${suggestion.target.id}`
                                      : `#candidate-${suggestion.target.id}`
                                  }
                                  className="mt-3 inline-flex text-sm font-semibold text-stone-700 underline-offset-4 hover:underline"
                                >
                                  Open related record
                                </Link>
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
                          Reject candidate
                        </button>
                      </form>
                    </aside>
                  </div>
                </section>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
