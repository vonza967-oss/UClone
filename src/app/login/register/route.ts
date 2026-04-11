import { registerUser } from "@/lib/auth/auth";
import { getUserFacingMessage } from "@/lib/errors";
import { redirectWithNotice } from "@/lib/http";

export async function POST(request: Request) {
  if (process.env.NODE_ENV === "production") {
    return redirectWithNotice(
      request,
      "/login",
      "Private alpha accounts are provisioned by the operator. Sign in with your invited account.",
      "error",
    );
  }

  const formData = await request.formData();

  try {
    const result = await registerUser({
      name: formData.get("name"),
      email: formData.get("email"),
      password: formData.get("password"),
    });

    if (result.requiresEmailConfirmation) {
      return redirectWithNotice(
        request,
        "/login",
        "Account created. Confirm the email address in Supabase before signing in.",
      );
    }

    return redirectWithNotice(request, "/app", "Account created successfully.");
  } catch (error) {
    const message = getUserFacingMessage(error, "Could not create the account.");
    return redirectWithNotice(request, "/login", message, "error");
  }
}
