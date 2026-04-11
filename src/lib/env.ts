import "server-only";

import { z } from "zod";

import { OPENAI_DEFAULT_MODEL } from "@/lib/constants";

const LOCAL_ENV_FILE_NAME = ".env.local";

const placeholderValues = {
  OPENAI_API_KEY: new Set(["your-openai-api-key"]),
  NEXT_PUBLIC_SUPABASE_URL: new Set(["https://your-project-ref.supabase.co"]),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: new Set(["your-supabase-anon-key"]),
  SUPABASE_SERVICE_ROLE_KEY: new Set(["your-supabase-service-role-key"]),
  CRON_SECRET: new Set(["your-cron-secret"]),
  NEXT_PUBLIC_ALPHA_FEEDBACK_URL: new Set(["https://your-feedback-form.example.com"]),
  NEXT_PUBLIC_AUTH_CAPTCHA_SITE_KEY: new Set(["your-captcha-site-key"]),
  DATABASE_URL: new Set<string>(),
} as const;

function requiredEnvString(name: keyof typeof placeholderValues) {
  return z
    .string()
    .trim()
    .min(1, { message: `${name} is required.` })
    .superRefine((value, ctx) => {
      if (placeholderValues[name].has(value)) {
        ctx.addIssue({
          code: "custom",
          message: `${name} still uses the placeholder value from .env.example.`,
        });
      }

      if (name === "NEXT_PUBLIC_SUPABASE_URL") {
        try {
          const url = new URL(value);

          if (!url.protocol.startsWith("http")) {
            ctx.addIssue({
              code: "custom",
              message: `${name} must be a valid http or https URL.`,
            });
          }
        } catch {
          ctx.addIssue({
            code: "custom",
            message: `${name} must be a valid URL.`,
          });
        }
      }
    });
}

function optionalEnvString(name: keyof typeof placeholderValues) {
  return z.preprocess(
    (value) => {
      if (typeof value !== "string") {
        return undefined;
      }

      const trimmed = value.trim();
      return trimmed.length === 0 ? undefined : trimmed;
    },
    z
      .string()
      .superRefine((value, ctx) => {
        if (placeholderValues[name].has(value)) {
          ctx.addIssue({
            code: "custom",
            message: `${name} still uses the placeholder value from .env.example.`,
          });
        }
      })
      .optional(),
  );
}

function optionalUrlEnvString(name: keyof typeof placeholderValues) {
  return z.preprocess(
    (value) => {
      if (typeof value !== "string") {
        return undefined;
      }

      const trimmed = value.trim();
      return trimmed.length === 0 ? undefined : trimmed;
    },
    z
      .string()
      .url({ message: `${name} must be a valid URL.` })
      .superRefine((value, ctx) => {
        if (placeholderValues[name].has(value)) {
          ctx.addIssue({
            code: "custom",
            message: `${name} still uses the placeholder value from .env.example.`,
          });
        }

        const url = new URL(value);
        if (!["http:", "https:"].includes(url.protocol)) {
          ctx.addIssue({
            code: "custom",
            message: `${name} must use http or https.`,
          });
        }
      })
      .optional(),
  );
}

const ServerEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).optional(),
  NEXT_PHASE: z.string().optional(),
  npm_lifecycle_event: z.string().optional(),
  OPENAI_API_KEY: optionalEnvString("OPENAI_API_KEY"),
  OPENAI_MODEL: z.string().trim().min(1).default(OPENAI_DEFAULT_MODEL),
  EXTRACTION_PROVIDER: z.enum(["openai", "mock"]).optional(),
  NEXT_PUBLIC_SUPABASE_URL: requiredEnvString("NEXT_PUBLIC_SUPABASE_URL"),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: requiredEnvString("NEXT_PUBLIC_SUPABASE_ANON_KEY"),
  SUPABASE_SERVICE_ROLE_KEY: requiredEnvString("SUPABASE_SERVICE_ROLE_KEY"),
  CRON_SECRET: optionalEnvString("CRON_SECRET"),
  NEXT_PUBLIC_ALPHA_FEEDBACK_URL: optionalUrlEnvString("NEXT_PUBLIC_ALPHA_FEEDBACK_URL"),
  NEXT_PUBLIC_AUTH_CAPTCHA_PROVIDER: z.enum(["hcaptcha", "turnstile"]).optional(),
  NEXT_PUBLIC_AUTH_CAPTCHA_SITE_KEY: optionalEnvString("NEXT_PUBLIC_AUTH_CAPTCHA_SITE_KEY"),
  DATABASE_URL: optionalEnvString("DATABASE_URL"),
}).superRefine((env, ctx) => {
  if (env.EXTRACTION_PROVIDER === "openai" && !env.OPENAI_API_KEY) {
    ctx.addIssue({
      code: "custom",
      path: ["OPENAI_API_KEY"],
      message: "OPENAI_API_KEY is required when EXTRACTION_PROVIDER is openai.",
    });
  }

  if (env.CRON_SECRET && env.CRON_SECRET.length < 16) {
    ctx.addIssue({
      code: "custom",
      path: ["CRON_SECRET"],
      message: "CRON_SECRET must be at least 16 characters long.",
    });
  }

  if (env.NEXT_PUBLIC_AUTH_CAPTCHA_PROVIDER && !env.NEXT_PUBLIC_AUTH_CAPTCHA_SITE_KEY) {
    ctx.addIssue({
      code: "custom",
      path: ["NEXT_PUBLIC_AUTH_CAPTCHA_SITE_KEY"],
      message:
        "NEXT_PUBLIC_AUTH_CAPTCHA_SITE_KEY is required when NEXT_PUBLIC_AUTH_CAPTCHA_PROVIDER is set.",
    });
  }

  if (env.NEXT_PUBLIC_AUTH_CAPTCHA_SITE_KEY && !env.NEXT_PUBLIC_AUTH_CAPTCHA_PROVIDER) {
    ctx.addIssue({
      code: "custom",
      path: ["NEXT_PUBLIC_AUTH_CAPTCHA_PROVIDER"],
      message:
        "NEXT_PUBLIC_AUTH_CAPTCHA_PROVIDER is required when NEXT_PUBLIC_AUTH_CAPTCHA_SITE_KEY is set.",
    });
  }

  const isProductionBuild =
    env.NODE_ENV === "production" &&
    (env.npm_lifecycle_event === "build" ||
      env.NEXT_PHASE === "phase-production-build");

  if (env.NODE_ENV === "production" && !isProductionBuild && !env.CRON_SECRET) {
    ctx.addIssue({
      code: "custom",
      path: ["CRON_SECRET"],
      message: "CRON_SECRET is required in production to protect the internal worker route.",
    });
  }

  if (
    env.NODE_ENV === "production" &&
    !isProductionBuild &&
    !env.NEXT_PUBLIC_ALPHA_FEEDBACK_URL
  ) {
    ctx.addIssue({
      code: "custom",
      path: ["NEXT_PUBLIC_ALPHA_FEEDBACK_URL"],
      message: "NEXT_PUBLIC_ALPHA_FEEDBACK_URL is required for private alpha feedback capture.",
    });
  }
});

export type ServerEnv = z.infer<typeof ServerEnvSchema>;

let cachedServerEnv: ServerEnv | null = null;

function formatEnvError(
  error: z.ZodError<ServerEnv>,
  source: Record<string, string | undefined>,
) {
  const issues = error.issues.map((issue) => {
    const envName = issue.path.join(".") || "ENV";
    return `- ${envName}: ${issue.message}`;
  });

  const deploymentHint =
    source.NODE_ENV === "production"
      ? [
          "Set the missing values in your hosting platform secret store before starting the app.",
          `Do not rely on committed env files in production. ${LOCAL_ENV_FILE_NAME} is only for local development.`,
        ]
      : [
          `Populate ${LOCAL_ENV_FILE_NAME} with local Supabase CLI values or real project credentials before starting the app.`,
          `Copy .env.example to ${LOCAL_ENV_FILE_NAME}, or run npm run supabase:env after npm run supabase:start.`,
        ];

  return [
    "Invalid environment configuration.",
    ...issues,
    ...deploymentHint,
  ].join("\n");
}

export function parseServerEnv(
  source: Record<string, string | undefined> = process.env,
): ServerEnv {
  const parsed = ServerEnvSchema.safeParse(source);

  if (!parsed.success) {
    throw new Error(formatEnvError(parsed.error, source));
  }

  return parsed.data;
}

export function getServerEnv() {
  cachedServerEnv ??= parseServerEnv();
  return cachedServerEnv;
}

export function validateServerEnv() {
  return getServerEnv();
}

export function hasConfiguredOpenAIKey(
  source: Record<string, string | undefined> = process.env,
) {
  const value = source.OPENAI_API_KEY?.trim();
  return Boolean(value && !placeholderValues.OPENAI_API_KEY.has(value));
}

export function hasConfiguredDatabaseUrl(
  source: Record<string, string | undefined> = process.env,
) {
  const value = source.DATABASE_URL?.trim();
  return Boolean(value && !placeholderValues.DATABASE_URL.has(value));
}
