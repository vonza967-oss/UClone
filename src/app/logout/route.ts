import { signOutCurrentUser } from "@/lib/auth/auth";
import { getUserFacingMessage } from "@/lib/errors";
import { redirectWithNotice } from "@/lib/http";

export async function POST(request: Request) {
  try {
    await signOutCurrentUser();
    return redirectWithNotice(request, "/login", "Signed out successfully.");
  } catch (error) {
    const message = getUserFacingMessage(error, "Could not sign out.");
    return redirectWithNotice(request, "/app", message, "error");
  }
}
