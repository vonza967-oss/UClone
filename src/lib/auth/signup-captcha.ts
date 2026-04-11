import "server-only";

import { AppError } from "@/lib/errors";

export type SignupCaptchaProvider = "hcaptcha" | "turnstile";

type SignupCaptchaConfig = {
  provider: SignupCaptchaProvider;
  siteKey: string;
  scriptSrc: string;
  widgetClassName: string;
  responseFieldName: string;
};

const CAPTCHA_CONFIG: Record<SignupCaptchaProvider, Omit<SignupCaptchaConfig, "provider" | "siteKey">> = {
  hcaptcha: {
    scriptSrc: "https://js.hcaptcha.com/1/api.js",
    widgetClassName: "h-captcha",
    responseFieldName: "h-captcha-response",
  },
  turnstile: {
    scriptSrc: "https://challenges.cloudflare.com/turnstile/v0/api.js",
    widgetClassName: "cf-turnstile",
    responseFieldName: "cf-turnstile-response",
  },
};

export function getSignupCaptchaConfig(
  env: Record<string, string | undefined> = process.env,
): SignupCaptchaConfig | null {
  const provider = env.NEXT_PUBLIC_AUTH_CAPTCHA_PROVIDER;
  const siteKey = env.NEXT_PUBLIC_AUTH_CAPTCHA_SITE_KEY?.trim();

  if ((provider !== "hcaptcha" && provider !== "turnstile") || !siteKey) {
    return null;
  }

  return {
    provider,
    siteKey,
    ...CAPTCHA_CONFIG[provider],
  };
}

export function getSignupCaptchaToken(formData: FormData) {
  for (const fieldName of ["h-captcha-response", "cf-turnstile-response", "captchaToken"]) {
    const value = formData.get(fieldName);

    if (typeof value === "string" && value.trim()) {
      return value.trim();
    }
  }

  return undefined;
}

export function assertSignupCaptchaToken(input: {
  captchaConfig: SignupCaptchaConfig | null;
  captchaToken?: string;
}) {
  if (input.captchaConfig && !input.captchaToken) {
    throw new AppError("captcha_failed");
  }
}
