import { revalidatePath } from "next/cache";

import { getCurrentUser } from "@/lib/auth/auth";
import { seedDemoFlowForUser } from "@/lib/data";
import { redirectWithNotice } from "@/lib/http";

export async function POST(request: Request) {
  const user = await getCurrentUser();

  if (!user) {
    return redirectWithNotice(request, "/login", "Please sign in first.", "error");
  }

  if (process.env.NODE_ENV === "production") {
    return redirectWithNotice(
      request,
      "/app",
      "Demo seeding is disabled in production.",
      "error",
    );
  }

  try {
    const result = await seedDemoFlowForUser(user.id);

    revalidatePath("/app");
    revalidatePath("/app/entries");
    revalidatePath("/app/review");
    revalidatePath("/app/profile");

    return redirectWithNotice(
      request,
      "/app",
      `Demo flow ready: ${result.createdEntries} entries and ${result.approvedMemories} approved memories.`,
    );
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Could not seed the demo flow.";
    return redirectWithNotice(request, "/app", message, "error");
  }
}
