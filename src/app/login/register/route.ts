import { registerUser } from "@/lib/auth/auth";
import {
  assertSignupCaptchaToken,
  getSignupCaptchaConfig,
  getSignupCaptchaToken,
} from "@/lib/auth/signup-captcha";
import { getUserFacingMessage } from "@/lib/errors";
import { getAppUrl } from "@/lib/app-origin";
import { redirectWithNotice } from "@/lib/http";

export async function POST(request: Request) {
  const formData = await request.formData();

  try {
    const honeypot = formData.get("signup_website");
    if (typeof honeypot === "string" && honeypot.trim()) {
      return redirectWithNotice(request, "/login", "Could not create the account.", "error");
    }

    const captchaConfig = getSignupCaptchaConfig();
    const captchaToken = getSignupCaptchaToken(formData);
    assertSignupCaptchaToken({ captchaConfig, captchaToken });

    const emailRedirectTo = getAppUrl(
      request,
      "/login?notice=Email+confirmed.+Sign+in+to+continue.",
    ).href;

    const result = await registerUser({
      name: formData.get("name"),
      email: formData.get("email"),
      password: formData.get("password"),
      captchaToken,
      emailRedirectTo,
    });

    if (result.requiresEmailConfirmation) {
      return redirectWithNotice(
        request,
        "/login",
        "Account created. Check your email to confirm it, then sign in.",
      );
    }

    return redirectWithNotice(request, "/app", "Account created and signed in.");
  } catch (error) {
    const message = getUserFacingMessage(error, "Could not create the account.");
    return redirectWithNotice(request, "/login", message, "error");
  }
}
