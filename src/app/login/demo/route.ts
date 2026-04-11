import { DEMO_USER } from "@/lib/demo";
import { getUserFacingMessage } from "@/lib/errors";
import { redirectWithNotice } from "@/lib/http";
import { signInUser } from "@/lib/auth/auth";

export async function POST(request: Request) {
  if (process.env.NODE_ENV === "production") {
    return redirectWithNotice(
      request,
      "/login",
      "Demo sign-in is disabled in production.",
      "error",
    );
  }

  try {
    await signInUser(DEMO_USER);

    return redirectWithNotice(
      request,
      "/app",
      "Signed into the local demo account.",
    );
  } catch (error) {
    const message = getUserFacingMessage(
      error,
      "Demo sign-in is unavailable. Run npm run db:seed first.",
    );
    return redirectWithNotice(request, "/login", message, "error");
  }
}
