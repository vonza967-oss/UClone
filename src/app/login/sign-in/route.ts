import { signInUser } from "@/lib/auth/auth";
import { getUserFacingMessage } from "@/lib/errors";
import { redirectWithNotice } from "@/lib/http";
import { logProductEvent } from "@/lib/observability";

export async function POST(request: Request) {
  const formData = await request.formData();

  try {
    const user = await signInUser({
      email: formData.get("email"),
      password: formData.get("password"),
    });

    logProductEvent("sign_in", {
      user_id: user.id,
      auth_path: "password",
    });

    return redirectWithNotice(request, "/app", "Signed in successfully.");
  } catch (error) {
    const message = getUserFacingMessage(error, "Could not sign in.");
    return redirectWithNotice(request, "/login", message, "error");
  }
}
