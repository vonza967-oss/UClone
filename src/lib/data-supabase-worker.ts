import "server-only";

import type {
  ApprovedMemoryRow,
  ExtractionJobRow,
  MemoryCandidateRow,
  RawEntryRow,
} from "@/lib/db/schema";
import {
  extractMemoryCandidates,
} from "@/lib/extraction/service";
import {
  buildExtractionFailureState,
  buildExtractionResultSummary,
  EXTRACTION_JOB_STALE_MS,
  EXTRACTION_MAX_JOBS_PER_RUN,
  logExtractionJobStatus,
} from "@/lib/extraction/jobs-shared";
import { AppError } from "@/lib/errors";
import {
  buildCandidateDeduplicationKey,
  findContradictingMemoryIds,
  findMergeTargetMemory,
  getCandidateSignal,
  type CandidateReviewFlag,
} from "@/lib/memory-analysis";
import { logProductEvent, logServerError } from "@/lib/observability";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { toIsoString } from "@/lib/db/runtime";
import type { StructuredMemoryCandidate } from "@/lib/schemas";
import {
  mapApprovedMemoryRow,
  enqueueCandidateEmbeddingJobSafely,
  mapExtractionJobRow,
  mapMemoryCandidateRow,
  mapRawEntryRow,
  toCandidateValues,
} from "@/lib/data-supabase";

// Supabase REST stays intentionally untyped here because this repo does not
// generate database API types; we recover strong types at the mapper boundary.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function getSupabaseDataClient(): any {
  return getSupabaseAdminClient();
}

async function listApprovedMemoriesForWorker(userId: string) {
  const supabase = getSupabaseDataClient();
  const { data, error } = await supabase
    .from("approved_memories")
    .select("*")
    .eq("user_id", userId)
    .is("deleted_at", null)
    .order("created_at", { ascending: false });

  if (error) {
    throw new AppError("db_query_failed", undefined, {
      cause: error,
      metadata: {
        area: "approved_memories.load_for_worker",
        userId,
      },
    });
  }

  return (data ?? []).map((row: Record<string, unknown>) => mapApprovedMemoryRow(row));
}

async function listPendingCandidatesForWorker(userId: string) {
  const supabase = getSupabaseDataClient();
  const { data, error } = await supabase
    .from("memory_candidates")
    .select("*")
    .eq("user_id", userId)
    .eq("status", "pending")
    .order("created_at", { ascending: false });

  if (error) {
    throw new AppError("db_query_failed", undefined, {
      cause: error,
      metadata: {
        area: "memory_candidates.load_pending_for_worker",
        userId,
      },
    });
  }

  return (data ?? []).map((row: Record<string, unknown>) => mapMemoryCandidateRow(row));
}

function buildCandidateRowsFromExtraction(input: {
  userId: string;
  jobId: string;
  section: ExtractionJobRow["section"];
  sourceSignature: string;
  extractionCandidates: StructuredMemoryCandidate[];
  approved: ApprovedMemoryRow[];
  existingPending: MemoryCandidateRow[];
}) {
  const seenKeys = new Set<string>();

  return input.extractionCandidates.flatMap((candidate) => {
    const deduplicationKey = buildCandidateDeduplicationKey(input.section, candidate);

    if (seenKeys.has(deduplicationKey)) {
      return [];
    }

    seenKeys.add(deduplicationKey);

    const existsAlready =
      input.existingPending.some(
        (item) =>
          item.section === input.section &&
          item.status === "pending" &&
          item.deduplicationKey === deduplicationKey,
      ) ||
      input.approved.some(
        (item) =>
          item.section === input.section &&
          buildCandidateDeduplicationKey(input.section, item) === deduplicationKey,
      );

    if (existsAlready) {
      return [];
    }

    const mergeTarget = findMergeTargetMemory(
      input.section,
      candidate,
      input.approved,
    );
    const contradictionMemoryIds = findContradictingMemoryIds(
      input.section,
      candidate,
      input.approved,
    );
    const signal = getCandidateSignal(candidate);
    const reviewFlag: CandidateReviewFlag =
      candidate.review_flag_hint === "contradiction" || contradictionMemoryIds.length > 0
        ? "contradiction"
        : candidate.review_flag_hint === "duplicate" || mergeTarget
          ? "duplicate"
          : candidate.review_flag_hint === "uncertain" || signal !== "confirmed"
            ? "uncertain"
            : "standard";

    return [
      toCandidateValues(
        input.userId,
        input.jobId,
        input.section,
        input.sourceSignature,
        candidate,
        {
          mergeTargetMemoryId: mergeTarget?.id ?? null,
          contradictionMemoryIds,
          reviewFlag,
        },
      ),
    ];
  });
}

async function failExtractionJob(job: ExtractionJobRow, error: unknown, stage: string) {
  const supabase = getSupabaseDataClient();
  const { appError, errorCode, errorMetadata, failedAt, failureDetails } =
    buildExtractionFailureState({
      error,
      job,
      stage,
    });

  logServerError("extraction.job_failure", {
    job_id: job.id,
    user_id: job.userId,
    section: job.section,
    retry_count: job.retryCount,
    source_signature: job.sourceSignature,
    raw_entry_ids: job.rawEntryIds,
    stage,
    error_code: errorCode,
    request_id:
      typeof errorMetadata.requestId === "string"
        ? errorMetadata.requestId
        : null,
  });

  logExtractionJobStatus({
    jobId: job.id,
    userId: job.userId,
    section: job.section,
    status: "failed",
    model: job.model,
    rawEntryCount: job.rawEntryIds.length,
    retryCount: job.retryCount,
    errorCode,
  });

  const { error: failureUpdateError } = await supabase
    .from("extraction_jobs")
    .update({
      status: "failed",
      error_message: appError.message,
      failure_details: failureDetails,
      completed_at: toIsoString(failedAt),
      updated_at: toIsoString(failedAt),
    })
    .eq("id", job.id);

  if (failureUpdateError) {
    logServerError("extraction.job_failure_recording.failed", {
      job_id: job.id,
      user_id: job.userId,
      section: job.section,
      error_code: "db_write_failed",
    });
  }

  return new AppError(errorCode, appError.message, {
    cause: appError,
    metadata: {
      ...errorMetadata,
      jobId: job.id,
    },
  });
}

async function completeExtractionJob(job: ExtractionJobRow) {
  const supabase = getSupabaseDataClient();
  const entries: RawEntryRow[] = job.rawEntryIds.length > 0
    ? await (async () => {
        const { data, error } = await supabase
          .from("raw_entries")
          .select("*")
          .eq("user_id", job.userId)
          .in("id", job.rawEntryIds);

        if (error) {
          throw new AppError("db_query_failed", undefined, {
            cause: error,
            metadata: {
              area: "raw_entries.load_for_job",
              section: job.section,
              jobId: job.id,
            },
          });
        }

        return (data ?? []).map((row: Record<string, unknown>) => mapRawEntryRow(row));
      })()
    : [];

  if (entries.length === 0) {
    const completedAt = new Date();
    const { error } = await supabase
      .from("extraction_jobs")
      .update({
        status: "completed",
        candidate_count: 0,
        error_message: null,
        failure_details: {},
        result_summary: { message: "No new raw entries to extract." },
        completed_at: toIsoString(completedAt),
        updated_at: toIsoString(completedAt),
      })
      .eq("id", job.id);

    if (error) {
      throw new AppError("db_write_failed", undefined, {
        cause: error,
        metadata: {
          area: "extraction_jobs.complete_empty",
          section: job.section,
          jobId: job.id,
        },
      });
    }

    logExtractionJobStatus({
      jobId: job.id,
      userId: job.userId,
      section: job.section,
      status: "completed",
      model: job.model,
      rawEntryCount: 0,
      candidateCount: 0,
      retryCount: job.retryCount,
    });

    logProductEvent("extraction_completed", {
      user_id: job.userId,
      section: job.section,
      job_id: job.id,
      candidate_count: 0,
      raw_entry_count: 0,
      extraction_model: job.model,
    });

    return {
      jobId: job.id,
      candidatesCreated: 0,
    };
  }

  try {
    const extraction = await extractMemoryCandidates({
      section: job.section,
      entries: entries.map((entry: RawEntryRow) => ({
        id: entry.id,
        title: entry.title,
        contentText: entry.contentText,
        inputMethod: entry.inputMethod,
      })),
    });

    const [approved, existingPending] = await Promise.all([
      listApprovedMemoriesForWorker(job.userId),
      listPendingCandidatesForWorker(job.userId),
    ]);
    const candidateRows = buildCandidateRowsFromExtraction({
      userId: job.userId,
      jobId: job.id,
      section: job.section,
      sourceSignature: job.sourceSignature,
      extractionCandidates: extraction.candidates,
      approved,
      existingPending,
    });

    if (candidateRows.length > 0) {
      const { error } = await supabase.from("memory_candidates").upsert(candidateRows, {
        onConflict: "user_id,section,idempotency_key",
        ignoreDuplicates: true,
      });

      if (error) {
        throw new AppError("db_write_failed", undefined, {
          cause: error,
          metadata: {
            area: "memory_candidates.insert",
            section: job.section,
            jobId: job.id,
          },
        });
      }
    }

    const { data: insertedCandidateData, error: insertedCandidateError } = await supabase
      .from("memory_candidates")
      .select("*")
      .eq("extraction_job_id", job.id);

    if (insertedCandidateError) {
      throw new AppError("db_query_failed", undefined, {
        cause: insertedCandidateError,
        metadata: {
          area: "memory_candidates.load_inserted",
          section: job.section,
          jobId: job.id,
        },
      });
    }

    const insertedCandidates = (insertedCandidateData ?? []).map(
      (row: Record<string, unknown>) => mapMemoryCandidateRow(row),
    );

    for (const candidate of insertedCandidates) {
      await enqueueCandidateEmbeddingJobSafely({
        userId: job.userId,
        candidateId: candidate.id,
      });
    }

    const completedAt = new Date();
    const { error: rawEntryUpdateError } = await supabase
      .from("raw_entries")
      .update({
        last_extracted_at: toIsoString(completedAt),
      })
      .eq("user_id", job.userId)
      .in("id", entries.map((entry: RawEntryRow) => entry.id));

    if (rawEntryUpdateError) {
      throw new AppError("db_write_failed", undefined, {
        cause: rawEntryUpdateError,
        metadata: {
          area: "raw_entries.mark_extracted",
          section: job.section,
          jobId: job.id,
        },
      });
    }

    const { error: finalizeError } = await supabase
      .from("extraction_jobs")
      .update({
        status: "completed",
        candidate_count: insertedCandidates.length,
        error_message: null,
        failure_details: {},
        result_summary: buildExtractionResultSummary(insertedCandidates),
        completed_at: toIsoString(completedAt),
        updated_at: toIsoString(completedAt),
      })
      .eq("id", job.id);

    if (finalizeError) {
      throw new AppError("db_write_failed", undefined, {
        cause: finalizeError,
        metadata: {
          area: "extraction_jobs.complete",
          section: job.section,
          jobId: job.id,
        },
      });
    }

    logExtractionJobStatus({
      jobId: job.id,
      userId: job.userId,
      section: job.section,
      status: "completed",
      model: job.model,
      rawEntryCount: entries.length,
      candidateCount: insertedCandidates.length,
      retryCount: job.retryCount,
    });

    logProductEvent("extraction_completed", {
      user_id: job.userId,
      section: job.section,
      job_id: job.id,
      candidate_count: insertedCandidates.length,
      raw_entry_count: entries.length,
      extraction_model: job.model,
    });

    return {
      jobId: job.id,
      candidatesCreated: insertedCandidates.length,
    };
  } catch (error) {
    throw await failExtractionJob(job, error, "process_job");
  }
}

async function claimNextExtractionJob(now: Date = new Date()) {
  const supabase = getSupabaseDataClient();
  const staleBefore = new Date(now.getTime() - EXTRACTION_JOB_STALE_MS);
  const queries = [
    supabase
      .from("extraction_jobs")
      .select("*")
      .eq("status", "pending")
      .order("created_at", { ascending: true })
      .limit(EXTRACTION_MAX_JOBS_PER_RUN),
    supabase
      .from("extraction_jobs")
      .select("*")
      .eq("status", "processing")
      .lte("updated_at", toIsoString(staleBefore))
      .order("created_at", { ascending: true })
      .limit(EXTRACTION_MAX_JOBS_PER_RUN),
  ] as const;

  const runnableJobs: ExtractionJobRow[] = [];

  for (const query of queries) {
    const { data, error } = await query;

    if (error) {
      throw new AppError("db_query_failed", undefined, {
        cause: error,
        metadata: {
          area: "extraction_jobs.load_runnable",
        },
      });
    }

    runnableJobs.push(
      ...(data ?? []).map((row: Record<string, unknown>) => mapExtractionJobRow(row)),
    );

    if (runnableJobs.length > 0) {
      break;
    }
  }

  for (const job of runnableJobs) {
    const retryCount =
      job.status === "processing" ? job.retryCount + 1 : job.retryCount;
    const { data: claimedData, error: claimError } = await supabase
      .from("extraction_jobs")
      .update({
        status: "processing",
        retry_count: retryCount,
        started_at: toIsoString(now),
        completed_at: null,
        updated_at: toIsoString(now),
      })
      .eq("id", job.id)
      .eq("status", job.status)
      .lte(
        "updated_at",
        job.status === "processing" ? toIsoString(staleBefore) : toIsoString(now),
      )
      .select("*")
      .maybeSingle();

    if (claimError) {
      throw new AppError("db_write_failed", undefined, {
        cause: claimError,
        metadata: {
          area: "extraction_jobs.claim",
          section: job.section,
          jobId: job.id,
        },
      });
    }

    if (!claimedData) {
      continue;
    }

    const claimedJob = mapExtractionJobRow(claimedData);
    logExtractionJobStatus({
      jobId: claimedJob.id,
      userId: claimedJob.userId,
      section: claimedJob.section,
      status: "processing",
      model: claimedJob.model,
      rawEntryCount: claimedJob.rawEntryIds.length,
      retryCount: claimedJob.retryCount,
    });

    return claimedJob;
  }

  return null;
}

export async function processPendingExtractionJobs(input: { limit?: number } = {}) {
  const limit = Math.min(input.limit ?? EXTRACTION_MAX_JOBS_PER_RUN, EXTRACTION_MAX_JOBS_PER_RUN);
  let processedJobs = 0;
  let candidatesCreated = 0;

  while (processedJobs < limit) {
    const job = await claimNextExtractionJob();

    if (!job) {
      break;
    }

    const result = await completeExtractionJob(job);
    processedJobs += 1;
    candidatesCreated += result.candidatesCreated;
  }

  return {
    processedJobs,
    candidatesCreated,
  };
}
