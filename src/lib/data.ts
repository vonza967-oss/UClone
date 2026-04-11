import "server-only";

import { and, asc, desc, eq, inArray, isNull, lte, or } from "drizzle-orm";
import { randomUUID } from "node:crypto";

import {
  LOW_CONFIDENCE_THRESHOLD,
  type InputMethod,
  type Section,
} from "@/lib/constants";
import { DEMO_REVIEW_LABELS } from "@/lib/demo";
import * as supabaseData from "@/lib/data-supabase";
import { getDb } from "@/lib/db/client";
import { shouldUseSupabaseDataApi } from "@/lib/db/runtime";
import {
  enqueueApprovedMemoryEmbeddingJob,
  enqueueCandidateEmbeddingJob,
  refreshCandidateSimilaritySuggestions,
} from "@/lib/embeddings/jobs";
import {
  type ApprovedMemoryRow,
  type ExtractionJobRow,
  type MemoryCandidateRow,
  type ProfileSnapshotRow,
  type RawEntryRow,
  type UploadedFileRow,
  approvedMemories,
  embeddingJobs,
  extractionJobs,
  memoryCandidates,
  profileSnapshots,
  rawEntries,
  uploadedFiles,
} from "@/lib/db/schema";
import {
  extractMemoryCandidates,
  getExtractionPipelineModel,
} from "@/lib/extraction/service";
import {
  buildExtractionFailureState,
  buildExtractionResultSummary,
  EXTRACTION_JOB_STALE_MS,
  EXTRACTION_MAX_JOBS_PER_RUN,
  isExtractionJobStale,
  logExtractionJobStatus,
  type ExtractionJobSubmissionResult,
} from "@/lib/extraction/jobs-shared";
import {
  AppError,
  withDbQueryError,
  withDbWriteError,
} from "@/lib/errors";
import {
  buildCandidateDeduplicationKey,
  buildCandidateIdempotencyKey,
  buildSourceSignature,
  findContradictingMemoryIds,
  findMergeTargetMemory,
  getCandidateSignal,
  hashValue,
  type CandidateReviewFlag,
} from "@/lib/memory-analysis";
import {
  logProductEvent,
  logServerError,
  logServerInfo,
} from "@/lib/observability";
import { buildProfileSnapshot } from "@/lib/profile";
import { buildProfileSignature } from "@/lib/profile-deterministic";
import type { StructuredMemoryCandidate } from "@/lib/schemas";
import { toFactsFromTextarea, unique } from "@/lib/utils";

function buildEntryContentHash(input: {
  section: Section;
  inputMethod: InputMethod;
  title: string;
  contentText: string;
}) {
  return hashValue(
    JSON.stringify({
      section: input.section,
      inputMethod: input.inputMethod,
      title: input.title.trim(),
      contentText: input.contentText.trim(),
    }),
  );
}

function assertOwnedStoragePath(userId: string, storagePath: string) {
  if (!storagePath.startsWith(`${userId}/`)) {
    throw new AppError("db_write_failed", "Uploaded files must stay inside the current user's storage path.");
  }
}

export async function createRawEntry(input: {
  userId: string;
  section: Section;
  inputMethod: InputMethod;
  title: string;
  contentText: string;
  uploadedFileId?: string | null;
  metadata?: Record<string, unknown>;
}): Promise<RawEntryRow> {
  if (shouldUseSupabaseDataApi()) {
    return supabaseData.createRawEntry(input);
  }

  const db = await getDb();
  const now = new Date();
  const uploadedFileId = input.uploadedFileId ?? null;

  if (uploadedFileId) {
    const uploadedFile = await withDbQueryError(
      () =>
        db.query.uploadedFiles.findFirst({
          where: and(
            eq(uploadedFiles.id, uploadedFileId),
            eq(uploadedFiles.userId, input.userId),
          ),
        }),
      {
        area: "raw_entries.verify_uploaded_file",
      },
    );

    if (!uploadedFile) {
      throw new AppError(
        "db_write_failed",
        "The uploaded file could not be linked to this account.",
      );
    }
  }

  const entry = {
    id: randomUUID(),
    userId: input.userId,
    section: input.section,
    inputMethod: input.inputMethod,
    title: input.title,
    contentText: input.contentText,
    contentHash: buildEntryContentHash(input),
    uploadedFileId,
    metadata: input.metadata ?? {},
    lastExtractedAt: null,
    createdAt: now,
    updatedAt: now,
  };

  await withDbWriteError(() => db.insert(rawEntries).values(entry), {
    area: "raw_entries.insert",
  });

  logServerInfo("raw_entry.created", {
    entry_id: entry.id,
    user_id: input.userId,
    section: input.section,
    input_method: input.inputMethod,
    uploaded_file_id: input.uploadedFileId ?? null,
    content_length: input.contentText.length,
  });

  return entry;
}

export async function saveUploadedFile(input: {
  userId: string;
  section: Section;
  bucketName: string;
  originalName: string;
  storedName: string;
  mimeType: string;
  byteSize: number;
  storagePath: string;
  extractedText: string;
}): Promise<UploadedFileRow> {
  if (shouldUseSupabaseDataApi()) {
    return supabaseData.saveUploadedFile(input);
  }

  const db = await getDb();
  assertOwnedStoragePath(input.userId, input.storagePath);

  const fileRecord = {
    id: randomUUID(),
    userId: input.userId,
    section: input.section,
    bucketName: input.bucketName,
    originalName: input.originalName,
    storedName: input.storedName,
    mimeType: input.mimeType,
    byteSize: input.byteSize,
    storagePath: input.storagePath,
    extractedText: input.extractedText,
    createdAt: new Date(),
  };

  await withDbWriteError(() => db.insert(uploadedFiles).values(fileRecord), {
    area: "uploaded_files.insert",
  });

  logServerInfo("upload.file_record.created", {
    file_id: fileRecord.id,
    user_id: input.userId,
    section: input.section,
    bucket_name: input.bucketName,
    mime_type: input.mimeType,
    byte_size: input.byteSize,
  });

  return fileRecord;
}

export async function resetUserData(input: { userId: string }) {
  if (shouldUseSupabaseDataApi()) {
    return supabaseData.resetUserData(input);
  }

  const db = await getDb();
  const [
    existingEntries,
    existingCandidates,
    existingApprovedMemories,
    existingExtractionJobs,
    existingProfileSnapshots,
    existingUploads,
    existingEmbeddingJobs,
  ] = await Promise.all([
    db.query.rawEntries.findMany({
      where: eq(rawEntries.userId, input.userId),
      columns: { id: true },
    }),
    db.query.memoryCandidates.findMany({
      where: eq(memoryCandidates.userId, input.userId),
      columns: { id: true },
    }),
    db.query.approvedMemories.findMany({
      where: eq(approvedMemories.userId, input.userId),
      columns: { id: true },
    }),
    db.query.extractionJobs.findMany({
      where: eq(extractionJobs.userId, input.userId),
      columns: { id: true },
    }),
    db.query.profileSnapshots.findMany({
      where: eq(profileSnapshots.userId, input.userId),
      columns: { id: true },
    }),
    db.query.uploadedFiles.findMany({
      where: eq(uploadedFiles.userId, input.userId),
      columns: { id: true },
    }),
    db.query.embeddingJobs.findMany({
      where: eq(embeddingJobs.userId, input.userId),
      columns: { id: true },
    }),
  ]);

  await withDbWriteError(async () => {
    await db.delete(profileSnapshots).where(eq(profileSnapshots.userId, input.userId));
    await db.delete(approvedMemories).where(eq(approvedMemories.userId, input.userId));
    await db.delete(memoryCandidates).where(eq(memoryCandidates.userId, input.userId));
    await db.delete(embeddingJobs).where(eq(embeddingJobs.userId, input.userId));
    await db.delete(extractionJobs).where(eq(extractionJobs.userId, input.userId));
    await db.delete(rawEntries).where(eq(rawEntries.userId, input.userId));
    await db.delete(uploadedFiles).where(eq(uploadedFiles.userId, input.userId));
  }, {
    area: "user_data.reset",
  });

  const summary = {
    deletedEntries: existingEntries.length,
    deletedCandidates: existingCandidates.length,
    deletedApprovedMemories: existingApprovedMemories.length,
    deletedExtractionJobs: existingExtractionJobs.length,
    deletedProfileSnapshots: existingProfileSnapshots.length,
    deletedUploads: existingUploads.length,
    deletedEmbeddingJobs: existingEmbeddingJobs.length,
    removedStorageObjects: 0,
  };

  logProductEvent("data_reset", {
    user_id: input.userId,
    ...summary,
  });

  return summary;
}

export async function listEntriesBySection(userId: string): Promise<RawEntryRow[]> {
  if (shouldUseSupabaseDataApi()) {
    return supabaseData.listEntriesBySection(userId);
  }

  const db = await getDb();
  const entries = await db.query.rawEntries.findMany({
    where: eq(rawEntries.userId, userId),
    orderBy: [desc(rawEntries.createdAt)],
  });

  return entries;
}

export async function listPendingCandidates(
  userId: string,
): Promise<MemoryCandidateRow[]> {
  if (shouldUseSupabaseDataApi()) {
    return supabaseData.listPendingCandidates(userId);
  }

  const db = await getDb();
  return db.query.memoryCandidates.findMany({
    where: and(
      eq(memoryCandidates.userId, userId),
      eq(memoryCandidates.status, "pending"),
    ),
    orderBy: [desc(memoryCandidates.createdAt)],
  });
}

export async function listApprovedMemories(
  userId: string,
): Promise<ApprovedMemoryRow[]> {
  if (shouldUseSupabaseDataApi()) {
    return supabaseData.listApprovedMemories(userId);
  }

  const db = await getDb();
  return db.query.approvedMemories.findMany({
    where: and(
      eq(approvedMemories.userId, userId),
      isNull(approvedMemories.deletedAt),
    ),
    orderBy: [desc(approvedMemories.createdAt)],
  });
}

export async function listRecentExtractionJobs(
  userId: string,
  limit = 6,
): Promise<ExtractionJobRow[]> {
  if (shouldUseSupabaseDataApi()) {
    return supabaseData.listRecentExtractionJobs(userId, limit);
  }

  const db = await getDb();
  return db.query.extractionJobs.findMany({
    where: eq(extractionJobs.userId, userId),
    orderBy: [desc(extractionJobs.createdAt)],
    limit,
  });
}

export async function seedDemoFlowForUser(userId: string) {
  const existingEntries = await listEntriesBySection(userId);
  const existingDemoEntries = existingEntries.filter(
    (entry) => entry.metadata.demoSeed === true,
  );

  if (existingDemoEntries.length > 0) {
    return {
      createdEntries: 0,
      approvedMemories: (await listApprovedMemories(userId)).length,
    };
  }

  const demoEntries: Array<{
    section: Section;
    title: string;
    inputMethod: InputMethod;
    contentText: string;
  }> = [
    {
      section: "identity",
      title: "Personal basics",
      inputMethod: "write",
      contentText:
        "I live in Budapest while building UClone Core, and I care deeply about privacy and user trust.",
    },
    {
      section: "values",
      title: "Working principles",
      inputMethod: "write",
      contentText:
        "I value honesty, thoughtful collaboration, clear expectations, and no hidden memory writes.",
    },
    {
      section: "communication",
      title: "Communication style",
      inputMethod: "paste",
      contentText:
        "I prefer direct feedback that stays respectful, concise, calm, and structured.",
    },
    {
      section: "work-study",
      title: "Current role",
      inputMethod: "write",
      contentText:
        "I lead product and engineering work on UClone Core, and I keep the review flow inspectable for first-time testers.",
    },
    {
      section: "goals",
      title: DEMO_REVIEW_LABELS.openQuestionCandidate,
      inputMethod: "write",
      contentText:
        "I might launch a private demo soon, but I still want one more pass on provenance and review UX before I commit.",
    },
    {
      section: "timeline",
      title: "Recent milestone",
      inputMethod: "write",
      contentText:
        "In April 2026 I started preparing UClone Core for a private demo focused on evidence-backed memory.",
    },
  ];

  for (const entry of demoEntries) {
    await createRawEntry({
      userId,
      ...entry,
      metadata: {
        demoSeed: true,
      },
    });
  }

  const sections = unique(demoEntries.map((entry) => entry.section));
  for (const section of sections) {
    await createExtractionJobForSection(userId, section);
  }
  await processPendingExtractionJobs();

  const firstPassCandidates = await listPendingCandidates(userId);
  for (const candidate of firstPassCandidates) {
    if (candidate.confidence < LOW_CONFIDENCE_THRESHOLD) {
      continue;
    }

    await approveCandidate({
      userId,
      candidateId: candidate.id,
      kind: candidate.kind,
      label: candidate.label,
      value: candidate.value,
      confidence: candidate.confidence,
    });
  }

  const uploadedFile = await saveUploadedFile({
    userId,
    section: "work-study",
    bucketName: "uclone-raw-uploads",
    originalName: "founder-brief.md",
    storedName: "founder-brief.md",
    mimeType: "text/markdown",
    byteSize: 428,
    storagePath: `${userId}/work-study/founder-brief.md`,
    extractedText:
      "I work on product direction, technical architecture, and demo preparation for UClone Core so the experience stays easy to review.",
  });

  await createRawEntry({
    userId,
    section: "work-study",
    inputMethod: "upload",
    title: DEMO_REVIEW_LABELS.mergeCandidate,
    contentText: uploadedFile.extractedText ?? "",
    uploadedFileId: uploadedFile.id,
    metadata: {
      demoSeed: true,
      bucketName: uploadedFile.bucketName,
      originalName: uploadedFile.originalName,
      mimeType: uploadedFile.mimeType,
      storagePath: uploadedFile.storagePath,
    },
  });

  await createExtractionJobForSection(userId, "work-study");
  await processPendingExtractionJobs();

  const approved = await listApprovedMemories(userId);
  await getOrCreateLatestProfileSnapshot(userId);

  return {
    createdEntries: demoEntries.length + 1,
    approvedMemories: approved.length,
  };
}

function toCandidateValues(
  userId: string,
  extractionJobId: string,
  section: Section,
  sourceSignature: string,
  candidate: StructuredMemoryCandidate,
  options: {
    mergeTargetMemoryId?: string | null;
    contradictionMemoryIds?: string[];
    reviewFlag?: CandidateReviewFlag;
  } = {},
) {
  const now = new Date();
  const signal = getCandidateSignal(candidate);
  const contradictionMemoryIds = options.contradictionMemoryIds ?? [];
  return {
    id: randomUUID(),
    userId,
    extractionJobId,
    section,
    status: "pending" as const,
    kind: candidate.kind,
    label: candidate.label,
    value: candidate.value,
    summary: candidate.value,
    facts: [candidate.value],
    evidence: candidate.evidence.map((item) => ({
      rawEntryId: item.raw_entry_id,
      snippet: item.source_excerpt,
      rationale: item.confidence_rationale,
    })),
    confidence: candidate.confidence,
    confidenceRationale: candidate.confidence_rationale,
    sourceEntryId: candidate.source_entry_id,
    sourceExcerpt: candidate.source_excerpt,
    signal,
    reviewFlag:
      options.reviewFlag ??
      candidate.review_flag_hint ??
      (contradictionMemoryIds.length > 0
        ? "contradiction"
        : signal !== "confirmed"
          ? "uncertain"
          : "standard"),
    deduplicationKey: buildCandidateDeduplicationKey(section, candidate),
    idempotencyKey: buildCandidateIdempotencyKey(
      sourceSignature,
      section,
      candidate,
    ),
    mergeTargetMemoryId: options.mergeTargetMemoryId ?? null,
    contradictionMemoryIds,
    needsUserConfirmation:
      candidate.needs_user_confirmation || signal !== "confirmed",
    sourceRecordIds: unique(candidate.evidence.map((item) => item.raw_entry_id)),
    reviewedAt: null,
    createdAt: now,
    updatedAt: now,
  };
}

function buildCandidateRowsFromExtraction(input: {
  userId: string;
  jobId: string;
  section: Section;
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

async function failExtractionJob(
  job: ExtractionJobRow,
  error: unknown,
  stage: string,
) {
  const db = await getDb();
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

  try {
    await withDbWriteError(
      () =>
        db
          .update(extractionJobs)
          .set({
            status: "failed",
            errorMessage: appError.message,
            failureDetails,
            completedAt: failedAt,
            updatedAt: failedAt,
          })
          .where(eq(extractionJobs.id, job.id)),
      {
        area: "extraction_jobs.fail",
        section: job.section,
        jobId: job.id,
      },
    );
  } catch (updateError) {
    logServerError("extraction.job_failure_recording.failed", {
      job_id: job.id,
      user_id: job.userId,
      section: job.section,
      error_code:
        updateError instanceof AppError ? updateError.code : "db_write_failed",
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
  const db = await getDb();
  const entries = job.rawEntryIds.length
    ? await withDbQueryError(
        () =>
          db.query.rawEntries.findMany({
            where: and(
              eq(rawEntries.userId, job.userId),
              inArray(rawEntries.id, job.rawEntryIds),
            ),
          }),
        {
          area: "raw_entries.load_for_job",
          section: job.section,
          jobId: job.id,
        },
      )
    : [];

  if (entries.length === 0) {
    const completedAt = new Date();
    await withDbWriteError(
      () =>
        db
          .update(extractionJobs)
          .set({
            status: "completed",
            candidateCount: 0,
            errorMessage: null,
            failureDetails: {},
            resultSummary: { message: "No new raw entries to extract." },
            completedAt,
            updatedAt: completedAt,
          })
          .where(eq(extractionJobs.id, job.id)),
      {
        area: "extraction_jobs.complete_empty",
        section: job.section,
        jobId: job.id,
      },
    );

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
      entries: entries.map((entry) => ({
        id: entry.id,
        title: entry.title,
        contentText: entry.contentText,
        inputMethod: entry.inputMethod,
      })),
    });

    const [approved, existingPending] = await Promise.all([
      listApprovedMemories(job.userId),
      listPendingCandidates(job.userId),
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
      await withDbWriteError(
        () =>
          db
            .insert(memoryCandidates)
            .values(candidateRows)
            .onConflictDoNothing({
              target: [
                memoryCandidates.userId,
                memoryCandidates.section,
                memoryCandidates.idempotencyKey,
              ],
            }),
        {
          area: "memory_candidates.insert",
          section: job.section,
          jobId: job.id,
        },
      );
    }

    const insertedCandidates = await withDbQueryError(
      () =>
        db.query.memoryCandidates.findMany({
          where: eq(memoryCandidates.extractionJobId, job.id),
        }),
      {
        area: "memory_candidates.load_inserted",
        section: job.section,
        jobId: job.id,
      },
    );

    for (const candidate of insertedCandidates) {
      await enqueueCandidateEmbeddingJob({
        userId: job.userId,
        candidateId: candidate.id,
      });
    }

    const completedAt = new Date();
    await withDbWriteError(
      () =>
        db
          .update(rawEntries)
          .set({
            lastExtractedAt: completedAt,
          })
          .where(
            and(
              eq(rawEntries.userId, job.userId),
              inArray(rawEntries.id, entries.map((entry) => entry.id)),
            ),
          ),
      {
        area: "raw_entries.mark_extracted",
        section: job.section,
        jobId: job.id,
      },
    );

    await withDbWriteError(
      () =>
        db
          .update(extractionJobs)
          .set({
            status: "completed",
            candidateCount: insertedCandidates.length,
            errorMessage: null,
            failureDetails: {},
            resultSummary: buildExtractionResultSummary(insertedCandidates),
            completedAt,
            updatedAt: completedAt,
          })
          .where(eq(extractionJobs.id, job.id)),
      {
        area: "extraction_jobs.complete",
        section: job.section,
        jobId: job.id,
      },
    );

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
  const db = await getDb();
  const staleBefore = new Date(now.getTime() - EXTRACTION_JOB_STALE_MS);
  const runnableJobs = await withDbQueryError(
    () =>
      db.query.extractionJobs.findMany({
        where: or(
          eq(extractionJobs.status, "pending"),
          and(
            eq(extractionJobs.status, "processing"),
            lte(extractionJobs.updatedAt, staleBefore),
          ),
        ),
        orderBy: [asc(extractionJobs.createdAt)],
        limit: EXTRACTION_MAX_JOBS_PER_RUN,
      }),
    {
      area: "extraction_jobs.load_runnable",
    },
  );

  for (const job of runnableJobs) {
    const retryCount = isExtractionJobStale(job, now)
      ? job.retryCount + 1
      : job.retryCount;
    const claimed = await withDbWriteError(
      () =>
        db
          .update(extractionJobs)
          .set({
            status: "processing",
            retryCount,
            startedAt: now,
            completedAt: null,
            updatedAt: now,
          })
          .where(
            and(
              eq(extractionJobs.id, job.id),
              or(
                eq(extractionJobs.status, "pending"),
                and(
                  eq(extractionJobs.status, "processing"),
                  lte(extractionJobs.updatedAt, staleBefore),
                ),
              ),
            ),
          )
          .returning(),
      {
        area: "extraction_jobs.claim",
        section: job.section,
        jobId: job.id,
      },
    );

    const claimedJob = claimed[0];

    if (!claimedJob) {
      continue;
    }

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

export async function processPendingExtractionJobs(input: {
  limit?: number;
} = {}) {
  if (shouldUseSupabaseDataApi()) {
    return supabaseData.processPendingExtractionJobs(input);
  }

  const limit = Math.min(input.limit ?? EXTRACTION_MAX_JOBS_PER_RUN, EXTRACTION_MAX_JOBS_PER_RUN);
  let processedJobs = 0;
  let candidatesCreated = 0;

  while (processedJobs < limit) {
    const claimedJob = await claimNextExtractionJob();

    if (!claimedJob) {
      break;
    }

    const result = await completeExtractionJob(claimedJob);
    processedJobs += 1;
    candidatesCreated += result.candidatesCreated;
  }

  return {
    processedJobs,
    candidatesCreated,
  };
}

export async function createExtractionJobForSection(
  userId: string,
  section: Section,
): Promise<ExtractionJobSubmissionResult> {
  if (shouldUseSupabaseDataApi()) {
    return supabaseData.createExtractionJobForSection(userId, section);
  }

  const db = await getDb();
  const entries = await withDbQueryError(
    () =>
      db.query.rawEntries.findMany({
        where: and(eq(rawEntries.userId, userId), eq(rawEntries.section, section)),
        orderBy: [desc(rawEntries.createdAt)],
      }),
    {
      area: "extraction_jobs.load_raw_entries",
      section,
    },
  );

  const pendingEntries = entries.filter(
    (entry) => !entry.lastExtractedAt || entry.updatedAt > entry.lastExtractedAt,
  );

  if (pendingEntries.length === 0) {
    return {
      jobId: null,
      status: "completed",
      candidatesCreated: 0,
      disposition: "noop",
    };
  }

  const sourceSignature = buildSourceSignature(pendingEntries);
  const existingJob = await withDbQueryError(
    () =>
      db.query.extractionJobs.findFirst({
        where: and(
          eq(extractionJobs.userId, userId),
          eq(extractionJobs.section, section),
          eq(extractionJobs.sourceSignature, sourceSignature),
        ),
      }),
    {
      area: "extraction_jobs.find_existing",
      section,
    },
  );
  const now = new Date();
  const extractionModel = getExtractionPipelineModel();

  if (existingJob) {
    if (existingJob.status === "failed") {
      await withDbWriteError(
        () =>
          db
            .update(extractionJobs)
            .set({
              status: "pending",
              model: extractionModel,
              rawEntryIds: pendingEntries.map((entry) => entry.id),
              retryCount: existingJob.retryCount + 1,
              errorMessage: null,
              failureDetails: {},
              resultSummary: {},
              startedAt: null,
              completedAt: null,
              updatedAt: now,
            })
            .where(eq(extractionJobs.id, existingJob.id)),
        {
          area: "extraction_jobs.requeue",
          section,
          jobId: existingJob.id,
        },
      );

      logExtractionJobStatus({
        jobId: existingJob.id,
        userId,
        section,
        status: "pending",
        model: extractionModel,
        rawEntryCount: pendingEntries.length,
        retryCount: existingJob.retryCount + 1,
      });

      return {
        jobId: existingJob.id,
        status: "pending",
        candidatesCreated: 0,
        disposition: "requeued",
      };
    }

    return {
      jobId: existingJob.id,
      status: existingJob.status,
      candidatesCreated: existingJob.candidateCount,
      disposition: "existing",
    };
  }

  const jobId = randomUUID();
  await withDbWriteError(
    () =>
      db.insert(extractionJobs).values({
        id: jobId,
        userId,
        section,
        status: "pending",
        model: extractionModel,
        sourceSignature,
        rawEntryIds: pendingEntries.map((entry) => entry.id),
        candidateCount: 0,
        retryCount: 0,
        errorMessage: null,
        failureDetails: {},
        resultSummary: {},
        startedAt: null,
        completedAt: null,
        createdAt: now,
        updatedAt: now,
      }),
    {
      area: "extraction_jobs.insert",
      section,
      jobId,
    },
  );

  logExtractionJobStatus({
    jobId,
    userId,
    section,
    status: "pending",
    model: extractionModel,
    rawEntryCount: pendingEntries.length,
    retryCount: 0,
  });

  return {
    jobId,
    status: "pending",
    candidatesCreated: 0,
    disposition: "queued",
  };
}

export async function approveCandidate(input: {
  userId: string;
  candidateId: string;
  kind: StructuredMemoryCandidate["kind"];
  label: string;
  value: string;
  confidence: number;
}) {
  if (shouldUseSupabaseDataApi()) {
    return supabaseData.approveCandidate(input);
  }

  const db = await getDb();
  const approval = await db.transaction(async (tx) => {
    const candidate = await tx.query.memoryCandidates.findFirst({
      where: and(
        eq(memoryCandidates.id, input.candidateId),
        eq(memoryCandidates.userId, input.userId),
      ),
    });

    if (!candidate) {
      throw new Error("Candidate not found.");
    }

    if (candidate.status !== "pending" && candidate.status !== "approved") {
      throw new Error("Candidate is no longer available for approval.");
    }

    const now = new Date();
    const confidenceRationale =
      input.confidence === candidate.confidence
        ? candidate.confidenceRationale
        : "Reviewer adjusted the confidence during approval.";

    await tx
      .update(memoryCandidates)
      .set({
        status: "approved",
        kind: input.kind,
        label: input.label,
        value: input.value,
        summary: input.value,
        facts: toFactsFromTextarea(input.value),
        confidence: input.confidence,
        confidenceRationale: confidenceRationale,
        signal: input.confidence < LOW_CONFIDENCE_THRESHOLD ? "tentative" : "confirmed",
        reviewFlag: input.confidence < LOW_CONFIDENCE_THRESHOLD ? "uncertain" : "standard",
        needsUserConfirmation: false,
        reviewedAt: now,
        updatedAt: now,
      })
      .where(eq(memoryCandidates.id, candidate.id));

    const existingApprovedMemory = await tx.query.approvedMemories.findFirst({
      where: and(
        eq(approvedMemories.userId, input.userId),
        eq(approvedMemories.memoryCandidateId, candidate.id),
      ),
    });

    if (existingApprovedMemory) {
      await tx
        .update(approvedMemories)
        .set({
          kind: input.kind,
          label: input.label,
          value: input.value,
          summary: input.value,
          facts: toFactsFromTextarea(input.value),
          confidence: input.confidence,
          confidenceRationale: confidenceRationale,
          needsUserConfirmation: false,
          deletedAt: null,
          updatedAt: now,
        })
        .where(eq(approvedMemories.id, existingApprovedMemory.id));

      return {
        candidate,
        memoryId: existingApprovedMemory.id,
        approvalMode: "restore_existing" as const,
      };
    }

    const memoryId = randomUUID();
    await tx.insert(approvedMemories).values({
      id: memoryId,
      userId: input.userId,
      memoryCandidateId: candidate.id,
      section: candidate.section,
      kind: input.kind,
      label: input.label,
      value: input.value,
      summary: input.value,
      facts: toFactsFromTextarea(input.value),
      evidence: candidate.evidence,
      confidence: input.confidence,
      confidenceRationale: confidenceRationale,
      sourceEntryId: candidate.sourceEntryId,
      sourceExcerpt: candidate.sourceExcerpt,
      needsUserConfirmation: false,
      sourceRecordIds: candidate.sourceRecordIds,
      deletedAt: null,
      createdAt: now,
      updatedAt: now,
    });

    return {
      candidate,
      memoryId,
      approvalMode: "new_memory" as const,
    };
  });

  await enqueueCandidateEmbeddingJob({
    userId: input.userId,
    candidateId: approval.candidate.id,
  });
  await enqueueApprovedMemoryEmbeddingJob({
    userId: input.userId,
    memoryId: approval.memoryId,
  });

  logProductEvent("candidate_approved", {
    user_id: input.userId,
    candidate_id: approval.candidate.id,
    section: approval.candidate.section,
    kind: input.kind,
    confidence: input.confidence,
    approval_mode: approval.approvalMode,
  });
}

export async function updatePendingCandidate(input: {
  userId: string;
  candidateId: string;
  kind: StructuredMemoryCandidate["kind"];
  label: string;
  value: string;
  confidence: number;
}) {
  if (shouldUseSupabaseDataApi()) {
    return supabaseData.updatePendingCandidate(input);
  }

  const db = await getDb();
  const now = new Date();
  const candidate = await db.query.memoryCandidates.findFirst({
    where: and(
      eq(memoryCandidates.id, input.candidateId),
      eq(memoryCandidates.userId, input.userId),
      eq(memoryCandidates.status, "pending"),
    ),
  });

  if (!candidate) {
    throw new Error("Candidate not found.");
  }

  await db
    .update(memoryCandidates)
    .set({
      kind: input.kind,
      label: input.label,
      value: input.value,
      summary: input.value,
      facts: toFactsFromTextarea(input.value),
      confidence: input.confidence,
      confidenceRationale:
        input.confidence === candidate.confidence
          ? candidate.confidenceRationale
          : "Reviewer adjusted the confidence during review.",
      signal: input.confidence < LOW_CONFIDENCE_THRESHOLD ? "tentative" : candidate.signal,
      reviewFlag: input.confidence < LOW_CONFIDENCE_THRESHOLD ? "uncertain" : candidate.reviewFlag,
      updatedAt: now,
    })
    .where(
      and(
        eq(memoryCandidates.id, input.candidateId),
        eq(memoryCandidates.userId, input.userId),
        eq(memoryCandidates.status, "pending"),
      ),
    );

  await enqueueCandidateEmbeddingJob({
    userId: input.userId,
    candidateId: input.candidateId,
  });
}

function uniqueEvidence(evidence: Array<Record<string, string>>) {
  const seen = new Set<string>();

  return evidence.filter((item) => {
    const signature = JSON.stringify(item);

    if (seen.has(signature)) {
      return false;
    }

    seen.add(signature);
    return true;
  });
}

function toProfileSnapshotInput(memories: ApprovedMemoryRow[]) {
  return memories.map((memory) => ({
    id: memory.id,
    section: memory.section,
    kind: memory.kind,
    label: memory.label,
    value: memory.value,
    confidence: memory.confidence,
    confidenceRationale: memory.confidenceRationale,
    updatedAt: memory.updatedAt,
  }));
}

export async function mergeCandidateIntoApprovedMemory(input: {
  userId: string;
  candidateId: string;
  targetMemoryId: string;
  kind: StructuredMemoryCandidate["kind"];
  label: string;
  value: string;
  confidence: number;
}) {
  if (shouldUseSupabaseDataApi()) {
    return supabaseData.mergeCandidateIntoApprovedMemory(input);
  }

  const db = await getDb();
  const merged = await db.transaction(async (tx) => {
    const [candidate, targetMemory] = await Promise.all([
      tx.query.memoryCandidates.findFirst({
        where: and(
          eq(memoryCandidates.id, input.candidateId),
          eq(memoryCandidates.userId, input.userId),
        ),
      }),
      tx.query.approvedMemories.findFirst({
        where: and(
          eq(approvedMemories.id, input.targetMemoryId),
          eq(approvedMemories.userId, input.userId),
          isNull(approvedMemories.deletedAt),
        ),
      }),
    ]);

    if (!candidate) {
      throw new Error("Candidate not found.");
    }

    if (candidate.status !== "pending" && candidate.status !== "approved") {
      throw new Error("Candidate is no longer available for merge.");
    }

    if (
      candidate.status === "approved" &&
      candidate.mergeTargetMemoryId &&
      candidate.mergeTargetMemoryId !== input.targetMemoryId
    ) {
      throw new Error("Candidate has already been merged into a different approved memory.");
    }

    if (!targetMemory) {
      throw new Error("Merge target not found.");
    }

    if (candidate.section !== targetMemory.section) {
      throw new Error("Candidates can only merge into approved memory from the same section.");
    }

    const now = new Date();
    const confidenceRationale =
      input.confidence === candidate.confidence
        ? candidate.confidenceRationale
        : "Reviewer adjusted the confidence during merge.";

    await tx
      .update(memoryCandidates)
      .set({
        status: "approved",
        kind: input.kind,
        label: input.label,
        value: input.value,
        summary: input.value,
        facts: toFactsFromTextarea(input.value),
        confidence: input.confidence,
        confidenceRationale: confidenceRationale,
        signal: input.confidence < LOW_CONFIDENCE_THRESHOLD ? "tentative" : "confirmed",
        reviewFlag: "duplicate",
        mergeTargetMemoryId: targetMemory.id,
        needsUserConfirmation: false,
        reviewedAt: now,
        updatedAt: now,
      })
      .where(eq(memoryCandidates.id, candidate.id));

    await tx
      .update(approvedMemories)
      .set({
        kind: input.kind,
        label: input.label,
        value: input.value,
        summary: input.value,
        facts: unique([
          ...targetMemory.facts,
          ...candidate.facts,
          ...toFactsFromTextarea(input.value),
        ]),
        evidence: uniqueEvidence([...targetMemory.evidence, ...candidate.evidence]),
        confidence: input.confidence,
        confidenceRationale: confidenceRationale,
        sourceExcerpt: targetMemory.sourceExcerpt,
        sourceRecordIds: unique([
          ...targetMemory.sourceRecordIds,
          ...candidate.sourceRecordIds,
        ]),
        updatedAt: now,
      })
      .where(eq(approvedMemories.id, targetMemory.id));

    return {
      candidate,
      targetMemoryId: targetMemory.id,
    };
  });

  await enqueueApprovedMemoryEmbeddingJob({
    userId: input.userId,
    memoryId: merged.targetMemoryId,
  });

  logProductEvent("candidate_approved", {
    user_id: input.userId,
    candidate_id: merged.candidate.id,
    target_memory_id: merged.targetMemoryId,
    section: merged.candidate.section,
    kind: input.kind,
    confidence: input.confidence,
    approval_mode: "merge",
  });
}

export async function rejectCandidate(input: { userId: string; candidateId: string }) {
  if (shouldUseSupabaseDataApi()) {
    return supabaseData.rejectCandidate(input);
  }

  const db = await getDb();
  const candidate = await db.query.memoryCandidates.findFirst({
    where: and(
      eq(memoryCandidates.id, input.candidateId),
      eq(memoryCandidates.userId, input.userId),
    ),
  });

  if (!candidate) {
    throw new Error("Candidate not found.");
  }

  await db
    .update(memoryCandidates)
    .set({
      status: "rejected",
      reviewedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(memoryCandidates.id, input.candidateId),
        eq(memoryCandidates.userId, input.userId),
      ),
    );
}

export async function updateApprovedMemory(input: {
  userId: string;
  memoryId: string;
  kind: StructuredMemoryCandidate["kind"];
  label: string;
  value: string;
  confidence: number;
}) {
  if (shouldUseSupabaseDataApi()) {
    return supabaseData.updateApprovedMemory(input);
  }

  const db = await getDb();
  const memory = await db.query.approvedMemories.findFirst({
    where: and(
      eq(approvedMemories.id, input.memoryId),
      eq(approvedMemories.userId, input.userId),
      isNull(approvedMemories.deletedAt),
    ),
  });

  if (!memory) {
    throw new Error("Approved memory not found.");
  }

  await db
    .update(approvedMemories)
    .set({
      kind: input.kind,
      label: input.label,
      value: input.value,
      summary: input.value,
      facts: toFactsFromTextarea(input.value),
      confidence: input.confidence,
      confidenceRationale:
        input.confidence === memory.confidence
          ? memory.confidenceRationale
          : "Reviewer adjusted the confidence on the approved memory.",
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(approvedMemories.id, input.memoryId),
        eq(approvedMemories.userId, input.userId),
      ),
    );

  await enqueueApprovedMemoryEmbeddingJob({
    userId: input.userId,
    memoryId: input.memoryId,
  });
}

export async function softDeleteApprovedMemory(input: { userId: string; memoryId: string }) {
  if (shouldUseSupabaseDataApi()) {
    return supabaseData.softDeleteApprovedMemory(input);
  }

  const db = await getDb();
  const memory = await db.query.approvedMemories.findFirst({
    where: and(
      eq(approvedMemories.id, input.memoryId),
      eq(approvedMemories.userId, input.userId),
      isNull(approvedMemories.deletedAt),
    ),
  });

  if (!memory) {
    throw new Error("Approved memory not found.");
  }

  await db
    .update(approvedMemories)
    .set({
      deletedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(approvedMemories.id, input.memoryId),
        eq(approvedMemories.userId, input.userId),
      ),
    );

  await refreshCandidateSimilaritySuggestions({
    userId: input.userId,
    section: memory.section,
  });
}

export async function getOrCreateLatestProfileSnapshot(
  userId: string,
): Promise<ProfileSnapshotRow> {
  if (shouldUseSupabaseDataApi()) {
    return supabaseData.getOrCreateLatestProfileSnapshot(userId);
  }

  const db = await getDb();
  const memories = await listApprovedMemories(userId);
  const profileInput = toProfileSnapshotInput(memories);
  const sourceSignature = buildProfileSignature(profileInput);

  const latestSnapshot = await db.query.profileSnapshots.findFirst({
    where: and(
      eq(profileSnapshots.userId, userId),
      eq(profileSnapshots.isLatest, true),
    ),
    orderBy: [desc(profileSnapshots.createdAt)],
  });

  if (latestSnapshot?.sourceSignature === sourceSignature) {
    return latestSnapshot;
  }

  const profile = await buildProfileSnapshot(profileInput);
  const snapshot = {
    id: randomUUID(),
    userId,
    version: latestSnapshot ? latestSnapshot.version + 1 : 1,
    sourceSignature: profile.sourceSignature,
    snapshot: profile,
    generatedFromMemoryIds: memories.map((memory) => memory.id),
    isLatest: true,
    createdAt: new Date(),
  };

  await db.transaction(async (tx) => {
    if (latestSnapshot) {
      await tx
        .update(profileSnapshots)
        .set({
          isLatest: false,
        })
        .where(eq(profileSnapshots.id, latestSnapshot.id));
    }

    await tx.insert(profileSnapshots).values(snapshot);
  });

  return snapshot;
}
