import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { getDb } from "@/lib/db/client";
import {
  approvedMemories,
  authUsers,
  memoryCandidates,
  profileSnapshots,
  rawEntries,
  uploadedFiles,
  users,
} from "@/lib/db/schema";
import {
  approveCandidate,
  createExtractionJobForSection,
  createRawEntry,
  getOrCreateLatestProfileSnapshot,
  listApprovedMemories,
  listPendingCandidates,
  mergeCandidateIntoApprovedMemory,
  processPendingExtractionJobs,
  rejectCandidate,
  resetUserData,
  saveUploadedFile,
  updatePendingCandidate,
} from "@/lib/data";

describe("memory review actions", () => {
  const originalProvider = process.env.EXTRACTION_PROVIDER;
  const originalPgliteDataDir = process.env.PGLITE_DATA_DIR;
  const originalDatabaseUrl = process.env.DATABASE_URL;

  beforeEach(() => {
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

  it("keeps uploaded file records linked to the raw upload entry", async () => {
    const db = await getDb();
    const userId = randomUUID();

    await db.insert(authUsers).values({ id: userId });
    await db.insert(users).values({
      id: userId,
      name: "Upload User",
      email: `upload-${userId}@example.com`,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const fileRecord = await saveUploadedFile({
      userId,
      section: "vault",
      bucketName: "uclone-raw-uploads",
      originalName: "notes.txt",
      storedName: "stored-notes.txt",
      mimeType: "text/plain",
      byteSize: 42,
      storagePath: `${userId}/stored-notes.txt`,
      extractedText: "Sensitive notes about preferred workflows.",
    });

    const entry = await createRawEntry({
      userId,
      section: "vault",
      inputMethod: "upload",
      title: "Vault upload",
      contentText: fileRecord.extractedText ?? "",
      uploadedFileId: fileRecord.id,
      metadata: {
        originalName: fileRecord.originalName,
      },
    });

    const storedFiles = await db.select().from(uploadedFiles);
    const storedEntries = await db.select().from(rawEntries);

    expect(storedFiles).toHaveLength(1);
    expect(storedEntries).toHaveLength(1);
    expect(entry.uploadedFileId).toBe(fileRecord.id);
    expect(storedEntries[0]?.uploadedFileId).toBe(fileRecord.id);
    expect(storedEntries[0]?.contentText).toContain("preferred workflows");
  });

  it("queues extraction from uploaded raw entries without changing the text-entry flow", async () => {
    const db = await getDb();
    const userId = randomUUID();

    await db.insert(authUsers).values({ id: userId });
    await db.insert(users).values({
      id: userId,
      name: "Upload Extraction User",
      email: `upload-extract-${userId}@example.com`,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const fileRecord = await saveUploadedFile({
      userId,
      section: "values",
      bucketName: "uclone-raw-uploads",
      originalName: "values.md",
      storedName: "stored-values.md",
      mimeType: "text/markdown",
      byteSize: 88,
      storagePath: `${userId}/stored-values.md`,
      extractedText:
        "I value direct feedback, thoughtful collaboration, and careful review before launch.",
    });

    await createRawEntry({
      userId,
      section: "values",
      inputMethod: "upload",
      title: "Values upload",
      contentText: fileRecord.extractedText ?? "",
      uploadedFileId: fileRecord.id,
      metadata: {
        originalName: fileRecord.originalName,
      },
    });

    const queued = await createExtractionJobForSection(userId, "values");
    expect(queued.disposition).toBe("queued");

    const processing = await processPendingExtractionJobs();
    expect(processing.processedJobs).toBeGreaterThan(0);

    const pendingCandidates = await listPendingCandidates(userId);
    expect(pendingCandidates.length).toBeGreaterThan(0);
    expect(
      pendingCandidates.some((candidate) =>
        candidate.evidence.some((item) => item.rawEntryId),
      ),
    ).toBe(true);
  });

  it("supports editing, approving, merging, rejecting, and snapshotting reviewed memory", async () => {
    const db = await getDb();
    const userId = randomUUID();

    await db.insert(authUsers).values({ id: userId });
    await db.insert(users).values({
      id: userId,
      name: "Review User",
      email: `review-${userId}@example.com`,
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

    await createExtractionJobForSection(userId, "values");
    await processPendingExtractionJobs();
    const initialCandidates = await listPendingCandidates(userId);
    expect(initialCandidates.length).toBeGreaterThan(0);

    const candidateToApprove = initialCandidates[0]!;
    await updatePendingCandidate({
      userId,
      candidateId: candidateToApprove.id,
      kind: candidateToApprove.kind,
      label: "Honesty in collaboration",
      value: "Values honesty and thoughtful collaboration.",
      confidence: 0.93,
    });

    await approveCandidate({
      userId,
      candidateId: candidateToApprove.id,
      kind: "value",
      label: "Honesty in collaboration",
      value: "Values honesty and thoughtful collaboration.",
      confidence: 0.93,
    });

    await approveCandidate({
      userId,
      candidateId: candidateToApprove.id,
      kind: "value",
      label: "Honesty in collaboration",
      value: "Values honesty and thoughtful collaboration.",
      confidence: 0.93,
    });

    let approved = await listApprovedMemories(userId);
    expect(approved).toHaveLength(1);
    expect(approved[0]?.label).toBe("Honesty in collaboration");

    await createRawEntry({
      userId,
      section: "values",
      inputMethod: "paste",
      title: "Additional notes",
      contentText:
        "I value clear expectations during projects. I prefer direct feedback during reviews.",
    });

    await createExtractionJobForSection(userId, "values");
    await processPendingExtractionJobs();
    const afterSecondExtraction = await listPendingCandidates(userId);
    const candidateToMerge = afterSecondExtraction.find(
      (candidate) => candidate.id !== candidateToApprove.id,
    );

    expect(candidateToMerge).toBeDefined();

    await mergeCandidateIntoApprovedMemory({
      userId,
      candidateId: candidateToMerge!.id,
      targetMemoryId: approved[0]!.id,
      kind: "value",
      label: "Collaborative standards",
      value:
        "Values honesty, thoughtful collaboration, and clear expectations during projects.",
      confidence: 0.88,
    });

    await mergeCandidateIntoApprovedMemory({
      userId,
      candidateId: candidateToMerge!.id,
      targetMemoryId: approved[0]!.id,
      kind: "value",
      label: "Collaborative standards",
      value:
        "Values honesty, thoughtful collaboration, and clear expectations during projects.",
      confidence: 0.88,
    });

    approved = await listApprovedMemories(userId);
    expect(approved).toHaveLength(1);
    expect(approved[0]?.value).toContain("clear expectations");
    expect(approved[0]?.sourceRecordIds).toContain(candidateToMerge!.sourceEntryId);
    await createRawEntry({
      userId,
      section: "values",
      inputMethod: "write",
      title: "Tentative note",
      contentText: "I might prefer asynchronous reviews when the topic is sensitive.",
    });

    await createExtractionJobForSection(userId, "values");
    await processPendingExtractionJobs();
    const rejectableCandidate = (await listPendingCandidates(userId)).find(
      (candidate) =>
        candidate.status === "pending" &&
        candidate.sourceExcerpt.includes("might prefer asynchronous reviews"),
    );

    expect(rejectableCandidate).toBeDefined();

    await rejectCandidate({
      userId,
      candidateId: rejectableCandidate!.id,
    });

    const snapshot = await getOrCreateLatestProfileSnapshot(userId);
    const repeatedSnapshot = await getOrCreateLatestProfileSnapshot(userId);
    const storedApprovedMemories = await db.select().from(approvedMemories);
    const storedCandidates = await db.select().from(memoryCandidates);
    const storedSnapshots = await db.select().from(profileSnapshots);

    expect(storedApprovedMemories).toHaveLength(1);
    expect(storedCandidates.some((candidate) => candidate.status === "rejected")).toBe(true);
    expect(snapshot.snapshot.totalApprovedMemories).toBe(1);
    expect(repeatedSnapshot.id).toBe(snapshot.id);
    expect(snapshot.generatedFromMemoryIds).toEqual([storedApprovedMemories[0]!.id]);
    expect(storedSnapshots).toHaveLength(1);
  });

  it("flags similar and conflicting candidates and regenerates the profile after approved edits", async () => {
    const db = await getDb();
    const userId = randomUUID();

    await db.insert(authUsers).values({ id: userId });
    await db.insert(users).values({
      id: userId,
      name: "Quality User",
      email: `quality-${userId}@example.com`,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    await createRawEntry({
      userId,
      section: "goals",
      inputMethod: "write",
      title: "Goal",
      contentText: "I want to launch a private demo soon.",
    });

    await createExtractionJobForSection(userId, "goals");
    await processPendingExtractionJobs();
    const initialCandidate = (await listPendingCandidates(userId))[0]!;
    await approveCandidate({
      userId,
      candidateId: initialCandidate.id,
      kind: initialCandidate.kind,
      label: initialCandidate.label,
      value: initialCandidate.value,
      confidence: 0.82,
    });

    const firstSnapshot = await getOrCreateLatestProfileSnapshot(userId);

    await createRawEntry({
      userId,
      section: "goals",
      inputMethod: "write",
      title: "Similar goal",
      contentText: "I want to launch a private demo for testers.",
    });
    await createRawEntry({
      userId,
      section: "goals",
      inputMethod: "write",
      title: "Conflicting goal",
      contentText: "I want to avoid doing any demo this quarter.",
    });

    await createExtractionJobForSection(userId, "goals");
    await processPendingExtractionJobs();
    const pending = await listPendingCandidates(userId);

    expect(pending.some((candidate) => candidate.reviewFlag === "duplicate")).toBe(true);
    expect(pending.some((candidate) => candidate.reviewFlag === "contradiction")).toBe(true);

    const approvedBeforeEdit = (await listApprovedMemories(userId))[0]!;
    await db
      .update(approvedMemories)
      .set({
        value: "I want to launch a careful private demo for testers.",
        summary: "I want to launch a careful private demo for testers.",
        facts: ["I want to launch a careful private demo for testers."],
        updatedAt: new Date("2026-04-09T12:00:00.000Z"),
      })
      .where(eq(approvedMemories.id, approvedBeforeEdit.id));

    const secondSnapshot = await getOrCreateLatestProfileSnapshot(userId);

    expect(secondSnapshot.id).not.toBe(firstSnapshot.id);
    expect(secondSnapshot.snapshot.spotlight.join(" ")).toContain("careful private demo");
  });

  it("clears a tester account's durable and pending data with resetUserData", async () => {
    const db = await getDb();
    const userId = randomUUID();

    await db.insert(authUsers).values({ id: userId });
    await db.insert(users).values({
      id: userId,
      name: "Reset User",
      email: `reset-${userId}@example.com`,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const fileRecord = await saveUploadedFile({
      userId,
      section: "identity",
      bucketName: "uclone-raw-uploads",
      originalName: "bio.txt",
      storedName: "bio.txt",
      mimeType: "text/plain",
      byteSize: 24,
      storagePath: `${userId}/bio.txt`,
      extractedText: "I live in Budapest.",
    });

    await createRawEntry({
      userId,
      section: "identity",
      inputMethod: "upload",
      title: "Short bio",
      contentText: fileRecord.extractedText ?? "",
      uploadedFileId: fileRecord.id,
      metadata: {
        originalName: fileRecord.originalName,
      },
    });

    await createExtractionJobForSection(userId, "identity");
    await processPendingExtractionJobs();
    const candidate = (await listPendingCandidates(userId))[0]!;

    await approveCandidate({
      userId,
      candidateId: candidate.id,
      kind: candidate.kind,
      label: candidate.label,
      value: candidate.value,
      confidence: candidate.confidence,
    });

    await getOrCreateLatestProfileSnapshot(userId);

    const summary = await resetUserData({ userId });

    expect(summary.deletedEntries).toBeGreaterThan(0);
    expect(summary.deletedCandidates).toBeGreaterThan(0);
    expect(summary.deletedApprovedMemories).toBeGreaterThan(0);
    expect(summary.deletedProfileSnapshots).toBeGreaterThan(0);
    expect(summary.deletedUploads).toBeGreaterThan(0);

    expect(await db.select().from(rawEntries)).toHaveLength(0);
    expect(await db.select().from(memoryCandidates)).toHaveLength(0);
    expect(await db.select().from(approvedMemories)).toHaveLength(0);
    expect(await db.select().from(profileSnapshots)).toHaveLength(0);
    expect(await db.select().from(uploadedFiles)).toHaveLength(0);
  });
});
