import { randomUUID } from "node:crypto";

import { describe, expect, it, beforeEach, afterEach } from "vitest";

import { getDb } from "@/lib/db/client";
import {
  approvedMemories,
  extractionJobs,
  memoryCandidates,
  users,
} from "@/lib/db/schema";
import {
  createExtractionJobForSection,
  createRawEntry,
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

    await db.insert(users).values({
      id: userId,
      name: "Test User",
      email: `test-${userId}@example.com`,
      passwordHash: "hashed-password",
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

    const storedCandidates = await db.select().from(memoryCandidates);
    const storedApprovedMemories = await db.select().from(approvedMemories);
    const storedJobs = await db.select().from(extractionJobs);

    expect(result.candidatesCreated).toBeGreaterThan(0);
    expect(storedCandidates.length).toBe(result.candidatesCreated);
    expect(storedApprovedMemories).toHaveLength(0);
    expect(storedJobs[0]?.candidateCount).toBe(result.candidatesCreated);
    expect(storedCandidates[0]).toMatchObject({
      status: "pending",
      label: expect.any(String),
      value: expect.any(String),
      kind: expect.stringMatching(
        /fact|preference|goal|person|relationship|project|event|habit|value|boundary|tone_pattern|uncertainty/,
      ),
      sourceEntryId: expect.any(String),
      sourceExcerpt: expect.any(String),
    });
    expect(typeof storedCandidates[0]?.needsUserConfirmation).toBe("boolean");
  });
});
