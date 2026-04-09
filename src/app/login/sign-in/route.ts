import { signInUser } from "@/lib/auth/auth";
import { redirectWithNotice } from "@/lib/http";

export async function POST(request: Request) {
  const formData = await request.formData();

  try {
    await signInUser({
      email: formData.get("email"),
      password: formData.get("password"),
    });

    return redirectWithNotice(request, "/app", "Signed in successfully.");
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Could not sign in.";
    return redirectWithNotice(request, "/login", message, "error");
  }
}
