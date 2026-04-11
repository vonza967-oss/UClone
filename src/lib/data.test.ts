import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import { describe, expect, it, beforeEach, afterEach } from "vitest";

import { getDb } from "@/lib/db/client";
import {
  authUsers,
  approvedMemories,
  extractionJobs,
  memoryCandidates,
  rawEntries,
  users,
} from "@/lib/db/schema";
import {
  createExtractionJobForSection,
  createRawEntry,
  processPendingExtractionJobs,
} from "@/lib/data";

describe("extraction pipeline persistence", () => {
  const originalProvider = process.env.EXTRACTION_PROVIDER;
  const originalPgliteDataDir = process.env.PGLITE_DATA_DIR;
  const originalDatabaseUrl = process.env.DATABASE_URL;

  beforeEach(async () => {
    process.env.EXTRACTION_PROVIDER = "mock";
    process.env.PGLITE_DATA_DIR = "memory://";
    delete process.env.DATABASE_URL;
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
  });

  it("writes schema-valid extracted items as pending candidates without auto-approval", async () => {
    const db = await getDb();
    const userId = randomUUID();

    await db.insert(authUsers).values({
      id: userId,
    });

    await db.insert(users).values({
      id: userId,
      name: "Test User",
      email: `test-${userId}@example.com`,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    await createRawEntry({
      userId,
      section: "values",
      inputMethod: "write",
      title: "Working style",
      contentText:
        "I value honesty and thoughtful collaboration. I prefer direct feedback when it is respectful.",
    });

    const result = await createExtractionJobForSection(userId, "values");
    const processing = await processPendingExtractionJobs();

    const storedCandidates = await db.select().from(memoryCandidates);
    const storedApprovedMemories = await db.select().from(approvedMemories);
    const storedJobs = await db.select().from(extractionJobs);

    expect(result.status).toBe("pending");
    expect(processing.candidatesCreated).toBeGreaterThan(0);
    expect(storedCandidates.length).toBe(processing.candidatesCreated);
    expect(storedApprovedMemories).toHaveLength(0);
    expect(storedJobs[0]?.candidateCount).toBe(processing.candidatesCreated);
    expect(storedCandidates[0]).toMatchObject({
      status: "pending",
      label: expect.any(String),
      value: expect.any(String),
      kind: expect.stringMatching(
        /fact|preference|goal|person|relationship|project|event|habit|value|boundary|tone_pattern|uncertainty/,
      ),
      confidenceRationale: expect.any(String),
      sourceEntryId: expect.any(String),
      sourceExcerpt: expect.any(String),
      deduplicationKey: expect.any(String),
      idempotencyKey: expect.any(String),
    });
    expect(typeof storedCandidates[0]?.needsUserConfirmation).toBe("boolean");
    expect(typeof storedCandidates[0]?.signal).toBe("string");
    expect(storedCandidates[0]?.evidence[0]?.rationale).toBeTruthy();
  });

  it("keeps duplicate candidates cleaner and surfaces open questions for conflicting evidence", async () => {
    const db = await getDb();
    const userId = randomUUID();

    await db.insert(authUsers).values({ id: userId });
    await db.insert(users).values({
      id: userId,
      name: "Conflict User",
      email: `conflict-${userId}@example.com`,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    await createRawEntry({
      userId,
      section: "identity",
      inputMethod: "write",
      title: "Basics",
      contentText: "I live in Budapest. I live in Budapest. I live in London.",
    });

    await createExtractionJobForSection(userId, "identity");
    await processPendingExtractionJobs();

    const storedCandidates = await db.select().from(memoryCandidates);

    expect(storedCandidates.filter((candidate) => candidate.signal === "open_question").length).toBeGreaterThan(0);
    expect(
      storedCandidates.filter(
        (candidate) =>
          candidate.signal !== "open_question" && /Budapest/i.test(candidate.value),
      ).length,
    ).toBeLessThanOrEqual(1);
  });

  it("reuses the same extraction job signature instead of duplicating candidates on repeat submission", async () => {
    const db = await getDb();
    const userId = randomUUID();

    await db.insert(authUsers).values({ id: userId });
    await db.insert(users).values({
      id: userId,
      name: "Repeat User",
      email: `repeat-${userId}@example.com`,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    await createRawEntry({
      userId,
      section: "values",
      inputMethod: "write",
      title: "Principles",
      contentText: "I value honesty and direct collaboration.",
    });

    const firstRun = await createExtractionJobForSection(userId, "values");
    const secondRun = await createExtractionJobForSection(userId, "values");
    await processPendingExtractionJobs();

    const storedCandidates = await db.select().from(memoryCandidates);
    const storedJobs = await db.select().from(extractionJobs);

    expect(firstRun.disposition).toBe("queued");
    expect(secondRun.disposition).toBe("existing");
    expect(storedCandidates.length).toBeGreaterThan(0);
    expect(storedJobs).toHaveLength(1);
  });

  it("keeps retries idempotent when a failed job is re-run for the same source signature", async () => {
    const db = await getDb();
    const userId = randomUUID();

    await db.insert(authUsers).values({ id: userId });
    await db.insert(users).values({
      id: userId,
      name: "Retry User",
      email: `retry-${userId}@example.com`,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    await createRawEntry({
      userId,
      section: "values",
      inputMethod: "write",
      title: "Principles",
      contentText: "I value honesty and direct collaboration.",
    });

    const firstRun = await createExtractionJobForSection(userId, "values");
    await processPendingExtractionJobs();
    const initialCandidates = await db.select().from(memoryCandidates);
    const initialJobs = await db.select().from(extractionJobs);

    expect(firstRun.disposition).toBe("queued");
    expect(initialCandidates.length).toBeGreaterThan(0);

    await db
      .update(memoryCandidates)
      .set({
        status: "rejected",
        reviewedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(memoryCandidates.extractionJobId, initialJobs[0]!.id));

    await db
      .update(extractionJobs)
      .set({
        status: "failed",
        updatedAt: new Date(),
      })
      .where(eq(extractionJobs.id, initialJobs[0]!.id));

    await db
      .update(rawEntries)
      .set({
        lastExtractedAt: null,
      })
      .where(eq(rawEntries.userId, userId));

    const retryRun = await createExtractionJobForSection(userId, "values");
    await processPendingExtractionJobs();
    const storedCandidates = await db.select().from(memoryCandidates);

    expect(retryRun.disposition).toBe("requeued");
    expect(storedCandidates).toHaveLength(initialCandidates.length);
  });
});
