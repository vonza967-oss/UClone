import { randomUUID } from "node:crypto";

import { NextResponse } from "next/server";

import { processPendingExtractionJobs } from "@/lib/data";
import { processPendingEmbeddingJobs } from "@/lib/embeddings/jobs";
import { getServerEnv } from "@/lib/env";
import { logServerError, logServerInfo } from "@/lib/observability";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function authorizeWorkerRequest(request: Request) {
  try {
    const secret = getServerEnv().CRON_SECRET;

    if (!secret) {
      if (process.env.NODE_ENV !== "production") {
        return { ok: true as const, mode: "development_bypass" as const };
      }

      return {
        ok: false as const,
        status: 503,
        error: "Worker authentication is not configured.",
      };
    }

    if (request.headers.get("authorization") === `Bearer ${secret}`) {
      return { ok: true as const, mode: "bearer" as const };
    }

    return {
      ok: false as const,
      status: 401,
      error: "Unauthorized",
    };
  } catch (error) {
    logServerError("worker.jobs.config_invalid", {
      error_name: error instanceof Error ? error.name : "Error",
      error_message: error instanceof Error ? error.message : "Invalid worker configuration.",
    });

    return {
      ok: false as const,
      status: 503,
      error: "Worker configuration is invalid.",
    };
  }
}

async function handleWorkerRequest(request: Request) {
  const authorization = authorizeWorkerRequest(request);

  if (!authorization.ok) {
    return NextResponse.json(
      {
        ok: false,
        error: authorization.error,
      },
      { status: authorization.status },
    );
  }

  const runId = randomUUID();
  const startedAt = new Date();

  logServerInfo("worker.jobs.started", {
    run_id: runId,
    auth_mode: authorization.mode,
  });

  try {
    const extraction = await processPendingExtractionJobs();
    const embeddings = await processPendingEmbeddingJobs();
    const completedAt = new Date();

    const payload = {
      runId,
      startedAt: startedAt.toISOString(),
      completedAt: completedAt.toISOString(),
      durationMs: completedAt.getTime() - startedAt.getTime(),
      extractionProcessedJobs: extraction.processedJobs,
      extractionCandidatesCreated: extraction.candidatesCreated,
      embeddingProcessedJobs: embeddings.processedJobs,
    };

    logServerInfo("worker.jobs.completed", payload);

    return NextResponse.json({
      ok: true,
      ...payload,
    });
  } catch (error) {
    logServerError("worker.jobs.failed", {
      run_id: runId,
      error_name: error instanceof Error ? error.name : "Error",
      error_message: error instanceof Error ? error.message : "Worker run failed.",
    });

    return NextResponse.json(
      {
        ok: false,
        runId,
        error: error instanceof Error ? error.message : "Worker run failed.",
      },
      { status: 500 },
    );
  }
}

export async function GET(request: Request) {
  return handleWorkerRequest(request);
}

export async function POST(request: Request) {
  return handleWorkerRequest(request);
}
