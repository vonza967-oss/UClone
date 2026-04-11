import "server-only";

import {
  EXTRACTION_JOB_RATE_LIMIT,
  TEXT_ENTRY_RATE_LIMIT,
  UPLOAD_RATE_LIMIT,
  evaluateRateLimit,
  formatRetryDelay,
  getExtractionSectionBackpressure,
} from "@/lib/guardrails";
import { listEntriesBySection, listRecentExtractionJobs } from "@/lib/data";
import { AppError } from "@/lib/errors";
import type { Section } from "@/lib/constants";
import { sentenceCase } from "@/lib/utils";

export async function enforceTextEntryRateLimit(userId: string) {
  const entries = await listEntriesBySection(userId);
  const rateLimit = evaluateRateLimit(
    entries
      .filter((entry) => entry.inputMethod === "write" || entry.inputMethod === "paste")
      .map((entry) => entry.createdAt),
    TEXT_ENTRY_RATE_LIMIT,
  );

  if (!rateLimit) {
    return;
  }

  throw new AppError(
    "rate_limited",
    `You're saving entries too quickly. Please wait ${formatRetryDelay(rateLimit.retryAfterMs)} and try again.`,
    {
      metadata: {
        retryAfterSeconds: Math.ceil(rateLimit.retryAfterMs / 1000),
      },
    },
  );
}

export async function enforceUploadRateLimit(userId: string) {
  const entries = await listEntriesBySection(userId);
  const rateLimit = evaluateRateLimit(
    entries
      .filter((entry) => entry.inputMethod === "upload")
      .map((entry) => entry.createdAt),
    UPLOAD_RATE_LIMIT,
  );

  if (!rateLimit) {
    return;
  }

  throw new AppError(
    "rate_limited",
    `You've uploaded several files quickly. Please wait ${formatRetryDelay(rateLimit.retryAfterMs)} and try again.`,
    {
      metadata: {
        retryAfterSeconds: Math.ceil(rateLimit.retryAfterMs / 1000),
      },
    },
  );
}

export async function enforceExtractionJobBackpressure(
  userId: string,
  section: Section,
) {
  const jobs = await listRecentExtractionJobs(userId);
  const sectionBackpressure = getExtractionSectionBackpressure(section, jobs);

  if (sectionBackpressure.disabled) {
    throw new AppError(
      "rate_limited",
      sectionBackpressure.message ??
        `Please wait before running ${sentenceCase(section)} extraction again.`,
      {
        metadata: {
          jobId: sectionBackpressure.jobId,
          retryAfterSeconds: Math.ceil(sectionBackpressure.retryAfterMs / 1000),
        },
      },
    );
  }

  const burstLimit = evaluateRateLimit(
    jobs.map((job) => job.createdAt),
    EXTRACTION_JOB_RATE_LIMIT,
  );

  if (!burstLimit) {
    return;
  }

  throw new AppError(
    "rate_limited",
    `You've started several extraction jobs in a short burst. Please wait ${formatRetryDelay(burstLimit.retryAfterMs)} before queueing more.`,
    {
      metadata: {
        retryAfterSeconds: Math.ceil(burstLimit.retryAfterMs / 1000),
      },
    },
  );
}
