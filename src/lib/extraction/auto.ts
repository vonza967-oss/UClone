import "server-only";

import { after } from "next/server";

import type { Section } from "@/lib/constants";
import {
  createExtractionJobForSection,
  processPendingExtractionJobs,
} from "@/lib/data";
import type { ExtractionJobSubmissionResult } from "@/lib/extraction/jobs-shared";
import { logServerError, logServerInfo } from "@/lib/observability";

export async function queueAutomaticExtractionForSection(input: {
  userId: string;
  section: Section;
}): Promise<ExtractionJobSubmissionResult> {
  const result = await createExtractionJobForSection(input.userId, input.section);

  if (result.jobId && result.status !== "completed") {
    after(async () => {
      try {
        const processed = await processPendingExtractionJobs();
        logServerInfo("extraction.auto_processed", {
          user_id: input.userId,
          section: input.section,
          job_id: result.jobId,
          processed_jobs: processed.processedJobs,
          candidates_created: processed.candidatesCreated,
        });
      } catch (error) {
        logServerError("extraction.auto_process_failed", {
          user_id: input.userId,
          section: input.section,
          job_id: result.jobId,
          error_name: error instanceof Error ? error.name : "Error",
          error_message:
            error instanceof Error
              ? error.message
              : "Automatic extraction processing failed.",
        });
      }
    });
  }

  return result;
}
