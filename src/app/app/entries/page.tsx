import { FormSubmitButton } from "@/components/form-submit-button";
import { ExtractionStatusPoller } from "@/components/extraction-status-poller";
import {
  RawTextEntryForm,
  UploadEntryForm,
} from "@/components/entries-mutation-forms";
import { InlineNotice } from "@/components/inline-notice";
import { requireCurrentUser } from "@/lib/auth/auth";
import {
  INPUT_METHOD_GUIDANCE,
  SECTION_DESCRIPTIONS,
  SECTION_INTAKE_GUIDANCE,
  SECTION_OPTIONS,
} from "@/lib/constants";
import type { ExtractionJobRow, RawEntryRow } from "@/lib/db/schema";
import { listEntriesBySection, listRecentExtractionJobs } from "@/lib/data";
import {
  MAX_UPLOAD_BYTES,
  UPLOAD_ACCEPT_ATTRIBUTE,
  formatByteSize,
  getExtractionSectionBackpressure,
} from "@/lib/guardrails";
import { formatDateTime, sentenceCase } from "@/lib/utils";

function getExtractionJobTone(status: ExtractionJobRow["status"]) {
  switch (status) {
    case "processing":
      return {
        badge: "bg-amber-100 text-amber-800",
        border: "border-amber-200 bg-amber-50/80",
      };
    case "failed":
      return {
        badge: "bg-rose-100 text-rose-800",
        border: "border-rose-200 bg-rose-50/80",
      };
    case "completed":
      return {
        badge: "bg-emerald-100 text-emerald-800",
        border: "border-emerald-200 bg-emerald-50/80",
      };
    default:
      return {
        badge: "bg-sky-100 text-sky-800",
        border: "border-sky-200 bg-sky-50/80",
      };
    }
}

function hasEntriesReadyForExtraction(sectionEntries: RawEntryRow[]) {
  return sectionEntries.some(
    (entry) => !entry.lastExtractedAt || entry.updatedAt > entry.lastExtractedAt,
  );
}

export default async function EntriesPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireCurrentUser();
  const resolvedSearchParams = searchParams ? await searchParams : {};
  const [entries, extractionJobs] = await Promise.all([
    listEntriesBySection(user.id),
    listRecentExtractionJobs(user.id, 18),
  ]);
  const now = new Date();
  const shouldPollExtractionStatus = extractionJobs.some(
    (job) => job.status === "pending" || job.status === "processing",
  );
  const sectionsWithEntries = SECTION_OPTIONS.filter((section) =>
    entries.some((entry) => entry.section === section),
  ).length;
  const sectionsReadyForExtraction = SECTION_OPTIONS.filter((section) =>
    hasEntriesReadyForExtraction(entries.filter((entry) => entry.section === section)),
  ).length;
  const scopedNotice =
    typeof resolvedSearchParams.notice === "string"
      ? {
          message: resolvedSearchParams.notice,
          kind: (resolvedSearchParams.noticeType === "error"
            ? "error"
            : "success") as "error" | "success",
          context:
            typeof resolvedSearchParams.noticeContext === "string"
              ? resolvedSearchParams.noticeContext
              : null,
          section:
            typeof resolvedSearchParams.noticeSection === "string"
              ? resolvedSearchParams.noticeSection
              : null,
          actionHref:
            typeof resolvedSearchParams.noticeActionHref === "string"
              ? resolvedSearchParams.noticeActionHref
              : null,
          actionLabel:
            typeof resolvedSearchParams.noticeActionLabel === "string"
              ? resolvedSearchParams.noticeActionLabel
              : null,
        }
      : null;

  return (
    <div className="space-y-6">
      <section className="rounded-[2rem] border border-stone-300/80 bg-white/90 p-6 shadow-sm">
        <div className="grid gap-6 lg:grid-cols-[1.15fr_0.85fr]">
          <div>
            <p className="font-mono text-xs uppercase tracking-[0.3em] text-stone-500">
              Ingestion
            </p>
            <h2 className="mt-3 font-display text-4xl text-stone-950">
              Add clear source material before you ask the system to understand it.
            </h2>
            <p className="mt-4 max-w-3xl text-stone-700">
              Every submission becomes a durable raw entry tied to a section, timestamp,
              and source trail. Keep the input specific enough that a reviewer can later
              decide whether an extracted memory should be trusted.
            </p>

            <div className="mt-6 grid gap-3 sm:grid-cols-3">
              {INPUT_METHOD_GUIDANCE.map((item) => (
                <div
                  key={item.id}
                  className="rounded-[1.4rem] border border-stone-200 bg-stone-50/80 px-4 py-4"
                >
                  <p className="font-semibold text-stone-900">{item.title}</p>
                  <p className="mt-2 text-sm leading-6 text-stone-700">{item.description}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1">
            <div className="rounded-[1.6rem] border border-[rgba(181,91,62,0.22)] bg-[rgba(255,245,240,0.92)] p-5">
              <p className="font-semibold text-stone-900">How to test this screen</p>
              <ol className="mt-3 space-y-2 text-sm leading-6 text-stone-700">
                <li>1. Pick one section and add a short, concrete source item.</li>
                <li>2. Watch extraction start automatically for that section.</li>
                <li>3. Open review to confirm the evidence trail makes sense.</li>
              </ol>
            </div>

            <div className="rounded-[1.6rem] border border-stone-200 bg-stone-50/80 p-5">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1">
                {[
                  { label: "Sections with source material", value: sectionsWithEntries },
                  { label: "Sections ready to extract", value: sectionsReadyForExtraction },
                ].map((stat) => (
                  <div
                    key={stat.label}
                    className="rounded-[1.2rem] border border-stone-200 bg-white px-4 py-4"
                  >
                    <p className="text-sm text-stone-500">{stat.label}</p>
                    <p className="mt-2 font-display text-3xl text-stone-950">{stat.value}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      <ExtractionStatusPoller enabled={shouldPollExtractionStatus} />

      <div className="grid gap-6">
        {SECTION_OPTIONS.map((section) => {
          const sectionEntries = entries.filter((entry) => entry.section === section);
          const latestJob = extractionJobs.find((job) => job.section === section) ?? null;
          const extractionBackpressure = getExtractionSectionBackpressure(
            section,
            extractionJobs,
            now,
          );
          const intakeGuide = SECTION_INTAKE_GUIDANCE[section];
          const readyForExtraction = hasEntriesReadyForExtraction(sectionEntries);

          return (
            <section
              key={section}
              id={`section-${section}`}
              className="rounded-[2rem] border border-stone-300/80 bg-white/90 p-6 shadow-sm"
            >
              <div className="grid gap-6 xl:grid-cols-[0.95fr_1.1fr_0.95fr]">
                <div>
                  <div className="flex flex-wrap items-center gap-3">
                    <p className="font-mono text-xs uppercase tracking-[0.3em] text-stone-500">
                      {section}
                    </p>
                    <span className="rounded-full bg-stone-100 px-3 py-1 text-xs uppercase tracking-[0.15em] text-stone-600">
                      {readyForExtraction ? "Ready to extract" : "Needs source review"}
                    </span>
                  </div>
                  <h3 className="mt-3 font-display text-3xl text-stone-950">
                    {sentenceCase(section)}
                  </h3>
                  <p className="mt-3 text-sm leading-7 text-stone-700">
                    {SECTION_DESCRIPTIONS[section]}
                  </p>

                  <div className="mt-5 rounded-[1.35rem] border border-stone-200 bg-stone-50/80 p-4">
                    <p className="text-sm font-semibold text-stone-900">What belongs here</p>
                    <p className="mt-2 text-sm leading-6 text-stone-700">
                      {intakeGuide.whatBelongs}
                    </p>
                    <p className="mt-3 text-sm leading-6 text-stone-700">
                      {intakeGuide.prompt}
                    </p>
                    <ul className="mt-3 space-y-2 text-sm leading-6 text-stone-600">
                      {intakeGuide.examples.map((example) => (
                        <li key={example}>• {example}</li>
                      ))}
                    </ul>
                  </div>

                  {latestJob ? (
                    <div
                      className={`mt-5 rounded-[1.25rem] border p-4 ${getExtractionJobTone(latestJob.status).border}`}
                    >
                      <div className="flex items-center justify-between gap-3">
                        <p className="text-sm font-semibold text-stone-900">
                          Latest extraction job
                        </p>
                        <span
                          className={`rounded-full px-3 py-1 text-xs uppercase tracking-[0.15em] ${getExtractionJobTone(latestJob.status).badge}`}
                        >
                          {latestJob.status}
                        </span>
                      </div>
                      <p className="mt-2 text-sm text-stone-700">
                        Queued {formatDateTime(latestJob.createdAt)}
                        {latestJob.status === "completed"
                          ? ` · ${latestJob.candidateCount} candidate${latestJob.candidateCount === 1 ? "" : "s"}`
                          : ""}
                      </p>
                      {latestJob.errorMessage ? (
                        <div className="mt-2 space-y-1 text-sm text-rose-700">
                          <p>{latestJob.errorMessage}</p>
                          {typeof latestJob.failureDetails.errorCode === "string" ? (
                            <p className="text-xs uppercase tracking-[0.15em] text-rose-700">
                              Error code {latestJob.failureDetails.errorCode}
                            </p>
                          ) : null}
                        </div>
                      ) : latestJob.status === "processing" ? (
                        <p className="mt-2 text-sm text-stone-700">
                          The durable worker is processing this section in the background.
                        </p>
                      ) : latestJob.status === "pending" ? (
                        <p className="mt-2 text-sm text-stone-700">
                          This section is queued and waiting for the background worker.
                        </p>
                      ) : latestJob.status === "completed" ? (
                        <p className="mt-2 text-sm text-stone-700">
                          Open review to inspect the extracted evidence before approving anything.
                        </p>
                      ) : null}
                    </div>
                  ) : null}

                  {scopedNotice &&
                  scopedNotice.section === section &&
                  scopedNotice.context === "extract" ? (
                    <InlineNotice
                      kind={scopedNotice.kind}
                      title="Extraction update"
                      message={scopedNotice.message}
                      actionHref={scopedNotice.actionHref}
                      actionLabel={scopedNotice.actionLabel}
                      className="mt-5"
                    />
                  ) : null}

                  {latestJob?.status === "failed" ? (
                    <form action="/app/extract" method="post" className="mt-5">
                      <input type="hidden" name="section" value={section} />
                      <FormSubmitButton
                        pendingLabel={`Retrying ${sentenceCase(section)}...`}
                        disabled={extractionBackpressure.disabled}
                        className="rounded-full bg-stone-950 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-stone-800"
                      >
                        Retry extraction for {sentenceCase(section)}
                      </FormSubmitButton>
                      {extractionBackpressure.message ? (
                        <p className="mt-2 text-sm text-stone-600">
                          {extractionBackpressure.message}
                        </p>
                      ) : (
                        <p className="mt-2 text-sm text-stone-600">
                          Automatic extraction hit a problem. Use this retry only after
                          checking the error above.
                        </p>
                      )}
                    </form>
                  ) : readyForExtraction ? (
                    <p className="mt-5 rounded-[1.2rem] border border-sky-200 bg-sky-50/80 px-4 py-3 text-sm text-sky-900">
                      New source material in this section will start extraction automatically
                      after a successful save.
                    </p>
                  ) : null}
                </div>

                <div className="grid gap-4 lg:grid-cols-2">
                  <RawTextEntryForm
                    section={section}
                    titlePlaceholder={intakeGuide.examples[0]}
                    contentPlaceholder={intakeGuide.prompt}
                    helperText="Good for direct notes, copied text, or small source excerpts you want to review later."
                    initialNotice={
                      scopedNotice &&
                      scopedNotice.section === section &&
                      scopedNotice.context === "text-entry"
                        ? {
                            ...scopedNotice,
                            context: "text-entry",
                          }
                        : null
                    }
                  />

                  <UploadEntryForm
                    section={section}
                    accept={UPLOAD_ACCEPT_ATTRIBUTE}
                    maxUploadLabel={formatByteSize(MAX_UPLOAD_BYTES)}
                    initialNotice={
                      scopedNotice &&
                      scopedNotice.section === section &&
                      scopedNotice.context === "upload"
                        ? {
                            ...scopedNotice,
                            context: "upload",
                          }
                        : null
                    }
                  />
                </div>

                <div className="rounded-[1.5rem] border border-stone-200 bg-stone-50/80 p-5">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <p className="font-semibold text-stone-900">Recent raw entries</p>
                      <p className="mt-1 text-sm text-stone-600">
                        These entries remain the evidence base for future extraction and review.
                      </p>
                    </div>
                    <span className="rounded-full bg-white px-3 py-1 text-xs text-stone-600">
                      {sectionEntries.length}
                    </span>
                  </div>

                  <div className="mt-4 space-y-3">
                    {sectionEntries.length === 0 ? (
                      <div className="rounded-[1.25rem] border border-dashed border-stone-300 bg-white px-4 py-5">
                        <p className="font-semibold text-stone-900">
                          No raw entries in {sentenceCase(section)} yet
                        </p>
                        <p className="mt-2 text-sm leading-6 text-stone-600">
                          Start with a short typed note or upload a supporting file so this section can
                          produce evidence-backed candidates.
                        </p>
                      </div>
                    ) : (
                      sectionEntries.map((entry) => (
                        <article
                          key={entry.id}
                          id={`entry-${entry.id}`}
                          className="scroll-mt-32 rounded-[1.25rem] border border-stone-200 bg-white p-4"
                        >
                          <div className="flex items-center justify-between gap-3">
                            <h4 className="font-semibold text-stone-900">{entry.title}</h4>
                            <span className="rounded-full bg-stone-100 px-3 py-1 text-xs uppercase tracking-[0.15em] text-stone-600">
                              {entry.inputMethod}
                            </span>
                          </div>
                          {entry.inputMethod === "upload" &&
                          typeof entry.metadata.originalName === "string" ? (
                            <p className="mt-2 text-sm text-stone-600">
                              Uploaded file:{" "}
                              <span className="font-medium text-stone-900">
                                {entry.metadata.originalName}
                              </span>
                            </p>
                          ) : null}
                          <p className="mt-2 line-clamp-4 text-sm leading-6 text-stone-700">
                            {entry.contentText}
                          </p>
                          <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-xs uppercase tracking-[0.15em] text-stone-500">
                            <p>{formatDateTime(entry.createdAt)}</p>
                            <p>
                              {!entry.lastExtractedAt || entry.updatedAt > entry.lastExtractedAt
                                ? "Awaiting extraction"
                                : "Already extracted"}
                            </p>
                          </div>
                        </article>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
