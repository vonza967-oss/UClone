import { registerUser } from "@/lib/auth/auth";
import { redirectWithNotice } from "@/lib/http";

export async function POST(request: Request) {
  const formData = await request.formData();

  try {
    await registerUser({
      name: formData.get("name"),
      email: formData.get("email"),
      password: formData.get("password"),
    });

    return redirectWithNotice(request, "/app", "Account created successfully.");
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Could not create the account.";
    return redirectWithNotice(request, "/login", message, "error");
  }
}
