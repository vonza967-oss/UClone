import { describe, expect, it } from "vitest";

import { buildProfileSnapshot } from "@/lib/profile";

describe("buildProfileSnapshot", () => {
  it("groups approved memory by section and creates a stable summary", async () => {
    const snapshot = await buildProfileSnapshot([
      {
        id: "11111111-1111-4111-8111-111111111111",
        section: "identity",
        kind: "fact",
        label: "Location",
        value: "Lives in Budapest.",
        confidence: 0.91,
        updatedAt: new Date("2026-04-09T10:00:00Z"),
      },
      {
        id: "22222222-2222-4222-8222-222222222222",
        section: "goals",
        kind: "goal",
        label: "Career",
        value: "Wants to launch UClone Core V1.",
        confidence: 0.89,
        updatedAt: new Date("2026-04-09T10:30:00Z"),
      },
    ]);

    expect(snapshot.totalApprovedMemories).toBe(2);
    expect(snapshot.sectionSummaries).toHaveLength(2);
    expect(snapshot.headline).toContain("2 approved memories");
    expect(snapshot.spotlight).toContain("Location: Lives in Budapest.");
    expect(snapshot.sourceSignature).toHaveLength(40);
  });

  it("returns an empty-state snapshot when no approved memory exists", async () => {
    const snapshot = await buildProfileSnapshot([]);

    expect(snapshot.totalApprovedMemories).toBe(0);
    expect(snapshot.sectionSummaries).toEqual([]);
    expect(snapshot.headline).toBe("No approved memories yet.");
  });
});
