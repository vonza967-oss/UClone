import type { ExtractionStatus, Section } from "@/lib/constants";
import type { ExtractionJobRow, MemoryCandidateRow } from "@/lib/db/schema";
import {
  AppError,
  getErrorCode,
  getErrorMetadata,
  toAppError,
} from "@/lib/errors";
import { logServerError, logServerInfo } from "@/lib/observability";

export const EXTRACTION_MAX_JOBS_PER_RUN = 4;
export const EXTRACTION_JOB_STALE_MS = 10 * 60_000;

export type ExtractionJobDisposition =
  | "queued"
  | "requeued"
  | "existing"
  | "noop";

export type ExtractionJobSubmissionResult = {
  jobId: string | null;
  status: ExtractionStatus;
  candidatesCreated: number;
  disposition: ExtractionJobDisposition;
};

export function logExtractionJobStatus(input: {
  jobId: string;
  userId: string;
  section: Section;
  status: ExtractionStatus;
  model: string;
  rawEntryCount: number;
  candidateCount?: number;
  retryCount?: number;
  errorCode?: string;
}) {
  const payload = {
    job_id: input.jobId,
    user_id: input.userId,
    section: input.section,
    status: input.status,
    model: input.model,
    raw_entry_count: input.rawEntryCount,
    candidate_count: input.candidateCount ?? null,
    retry_count: input.retryCount ?? null,
    error_code: input.errorCode,
  };

  if (input.status === "failed") {
    logServerError("extraction.job", payload);
    return;
  }

  logServerInfo("extraction.job", payload);
}

export function buildExtractionResultSummary(
  candidates: Array<Pick<MemoryCandidateRow, "reviewFlag">>,
) {
  return {
    candidatesCreated: candidates.length,
    duplicateSuggestions: candidates.filter(
      (candidate) => candidate.reviewFlag === "duplicate",
    ).length,
    contradictionFlags: candidates.filter(
      (candidate) => candidate.reviewFlag === "contradiction",
    ).length,
    uncertainCandidates: candidates.filter(
      (candidate) => candidate.reviewFlag === "uncertain",
    ).length,
  };
}

export function buildExtractionFailureState(input: {
  error: unknown;
  job: Pick<
    ExtractionJobRow,
    "id" | "section" | "sourceSignature" | "rawEntryIds" | "retryCount"
  > & {
    userId: string;
  };
  stage: string;
  now?: Date;
}) {
  const appError =
    input.error instanceof AppError
      ? input.error
      : toAppError(input.error, "extraction_failed", {
          metadata: {
            jobId: input.job.id,
          },
        });
  const errorCode = getErrorCode(appError);
  const errorMetadata = getErrorMetadata(appError);
  const failedAt = input.now ?? new Date();
  const cause =
    input.error instanceof Error
      ? {
          causeName: input.error.name,
          causeMessage: input.error.message,
        }
      : {
          causeName: "Error",
          causeMessage: null,
        };

  return {
    appError,
    errorCode,
    errorMetadata,
    failedAt,
    failureDetails: {
      section: input.job.section,
      sourceSignature: input.job.sourceSignature,
      rawEntryIds: input.job.rawEntryIds,
      retryCount: input.job.retryCount,
      stage: input.stage,
      errorCode,
      requestId:
        typeof errorMetadata.requestId === "string"
          ? errorMetadata.requestId
          : null,
      timestamp: failedAt.toISOString(),
      ...cause,
    },
  };
}

export function isExtractionJobStale(
  job: Pick<ExtractionJobRow, "status" | "updatedAt" | "startedAt">,
  now: Date = new Date(),
) {
  if (job.status !== "processing") {
    return false;
  }

  const referenceTime = job.updatedAt ?? job.startedAt;

  if (!referenceTime) {
    return true;
  }

  return now.getTime() - referenceTime.getTime() >= EXTRACTION_JOB_STALE_MS;
}
