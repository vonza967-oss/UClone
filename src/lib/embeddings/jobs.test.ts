import { randomUUID } from "node:crypto";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";

import { getDb } from "@/lib/db/client";
import { embeddingJobs, authUsers, memoryCandidates, users } from "@/lib/db/schema";
import {
  approveCandidate,
  createExtractionJobForSection,
  createRawEntry,
  listApprovedMemories,
  listPendingCandidates,
  processPendingExtractionJobs,
} from "@/lib/data";

const generateEmbeddingsForTextsMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/embeddings/service", async () => {
  const actual = await vi.importActual<typeof import("@/lib/embeddings/service")>(
    "@/lib/embeddings/service",
  );

  return {
    ...actual,
    generateEmbeddingsForTexts: generateEmbeddingsForTextsMock,
  };
});

describe("embedding jobs", () => {
  const originalProvider = process.env.EXTRACTION_PROVIDER;
  const originalPgliteDataDir = process.env.PGLITE_DATA_DIR;
  const originalDatabaseUrl = process.env.DATABASE_URL;

  beforeEach(() => {
    process.env.EXTRACTION_PROVIDER = "mock";
    process.env.PGLITE_DATA_DIR = "memory://";
    delete process.env.DATABASE_URL;
    generateEmbeddingsForTextsMock.mockReset();
    (
      globalThis as typeof globalThis & {
        __ucloneDbPromise?: unknown;
      }
    ).__ucloneDbPromise = undefined;
  });

  afterEach(() => {
    process.env.EXTRACTION_PROVIDER = originalProvider;
    process.env.PGLITE_DATA_DIR = originalPgliteDataDir;
    process.env.DATABASE_URL = originalDatabaseUrl;
    (
      globalThis as typeof globalThis & {
        __ucloneDbPromise?: unknown;
      }
    ).__ucloneDbPromise = undefined;
    vi.restoreAllMocks();
  });

  it("surfaces merge suggestions automatically for semantically similar memory", async () => {
    generateEmbeddingsForTextsMock.mockImplementation(async (texts: string[]) => {
      const { generateEmbeddingsForTexts } = await vi.importActual<
        typeof import("@/lib/embeddings/service")
      >("@/lib/embeddings/service");

      return generateEmbeddingsForTexts(texts);
    });

    const { processPendingEmbeddingJobs } = await import("@/lib/embeddings/jobs");
    const db = await getDb();
    const userId = randomUUID();

    await db.insert(authUsers).values({ id: userId });
    await db.insert(users).values({
      id: userId,
      name: "Embedding User",
      email: `embeddings-${userId}@example.com`,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    await createRawEntry({
      userId,
      section: "goals",
      inputMethod: "write",
      title: "Goal",
      contentText: "I want to launch a private demo soon for early testers.",
    });
    await createExtractionJobForSection(userId, "goals");
    await processPendingExtractionJobs();
    await processPendingEmbeddingJobs({ userId });

    const firstCandidate = (await listPendingCandidates(userId))[0]!;
    await approveCandidate({
      userId,
      candidateId: firstCandidate.id,
      kind: firstCandidate.kind,
      label: firstCandidate.label,
      value: firstCandidate.value,
      confidence: firstCandidate.confidence,
    });
    await processPendingEmbeddingJobs({ userId });

    const approved = await listApprovedMemories(userId);
    expect(approved).toHaveLength(1);

    await createRawEntry({
      userId,
      section: "goals",
      inputMethod: "write",
      title: "Refined goal",
      contentText: "I want to roll out a private demo soon for a small tester group.",
    });
    await createExtractionJobForSection(userId, "goals");
    await processPendingExtractionJobs();
    await processPendingEmbeddingJobs({ userId });

    const pending = await listPendingCandidates(userId);
    const suggestedCandidate = pending.find((candidate) =>
      candidate.similaritySuggestions.some(
        (suggestion) =>
          suggestion.targetType === "approved_memory" &&
          suggestion.targetId === approved[0]!.id,
      ),
    );

    expect(suggestedCandidate).toBeDefined();
    expect(suggestedCandidate?.mergeTargetMemoryId).toBe(approved[0]!.id);
    expect(
      suggestedCandidate?.similaritySuggestions.some(
        (suggestion) => suggestion.similarityScore >= 0.5,
      ),
    ).toBe(true);
  });

  it("marks embedding failures as visible but keeps review work non-blocking", async () => {
    generateEmbeddingsForTextsMock.mockRejectedValue(
      new Error("Embedding provider temporarily unavailable."),
    );

    const { processPendingEmbeddingJobs } = await import("@/lib/embeddings/jobs");
    const db = await getDb();
    const userId = randomUUID();

    await db.insert(authUsers).values({ id: userId });
    await db.insert(users).values({
      id: userId,
      name: "Embedding Failure User",
      email: `embedding-failure-${userId}@example.com`,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    await createRawEntry({
      userId,
      section: "values",
      inputMethod: "write",
      title: "Values",
      contentText: "I value direct feedback and evidence-backed decisions.",
    });
    await createExtractionJobForSection(userId, "values");
    await processPendingExtractionJobs();
    await processPendingEmbeddingJobs({ userId });

    const pending = await listPendingCandidates(userId);
    const candidate = pending[0]!;
    const jobs = await db.select().from(embeddingJobs);

    expect(candidate.embeddingStatus).toBe("failed");
    expect(candidate.embeddingErrorMessage).toContain("temporarily unavailable");
    expect(candidate.status).toBe("pending");
    expect(jobs[0]?.status === "pending" || jobs[0]?.status === "failed").toBe(true);

    await expect(
      approveCandidate({
        userId,
        candidateId: candidate.id,
        kind: candidate.kind,
        label: candidate.label,
        value: candidate.value,
        confidence: candidate.confidence,
      }),
    ).resolves.toBeUndefined();

    const storedCandidate = await db.query.memoryCandidates.findFirst({
      where: eq(memoryCandidates.id, candidate.id),
    });
    expect(storedCandidate).toBeDefined();
  });

  it("keeps similarity suggestions scoped to the same user", async () => {
    generateEmbeddingsForTextsMock.mockImplementation(async (texts: string[]) => {
      const { generateEmbeddingsForTexts } = await vi.importActual<
        typeof import("@/lib/embeddings/service")
      >("@/lib/embeddings/service");

      return generateEmbeddingsForTexts(texts);
    });

    const { processPendingEmbeddingJobs } = await import("@/lib/embeddings/jobs");
    const db = await getDb();
    const firstUserId = randomUUID();
    const secondUserId = randomUUID();

    for (const userId of [firstUserId, secondUserId]) {
      await db.insert(authUsers).values({ id: userId });
      await db.insert(users).values({
        id: userId,
        name: `Scoped ${userId}`,
        email: `scoped-${userId}@example.com`,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
    }

    await createRawEntry({
      userId: secondUserId,
      section: "goals",
      inputMethod: "write",
      title: "Other user goal",
      contentText: "I want to launch a private demo soon for external testers.",
    });
    await createExtractionJobForSection(secondUserId, "goals");
    await processPendingExtractionJobs();
    await processPendingEmbeddingJobs({ userId: secondUserId });
    const otherCandidate = (await listPendingCandidates(secondUserId))[0]!;
    await approveCandidate({
      userId: secondUserId,
      candidateId: otherCandidate.id,
      kind: otherCandidate.kind,
      label: otherCandidate.label,
      value: otherCandidate.value,
      confidence: otherCandidate.confidence,
    });
    await processPendingEmbeddingJobs({ userId: secondUserId });

    await createRawEntry({
      userId: firstUserId,
      section: "goals",
      inputMethod: "write",
      title: "Current user goal",
      contentText: "I want to launch a private demo soon for friendly testers.",
    });
    await createExtractionJobForSection(firstUserId, "goals");
    await processPendingExtractionJobs();
    await processPendingEmbeddingJobs({ userId: firstUserId });

    const firstUserPending = await listPendingCandidates(firstUserId);
    expect(
      firstUserPending.some((candidate) =>
        candidate.similaritySuggestions.some((suggestion) => suggestion.targetId === otherCandidate.id),
      ),
    ).toBe(false);
  });
});
