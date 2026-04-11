import { describe, expect, it } from "vitest";

import { parseServerEnv } from "@/lib/env";

describe("parseServerEnv", () => {
  it("returns the lightweight default OpenAI model when OPENAI_MODEL is omitted", () => {
    const env = parseServerEnv({
      NEXT_PUBLIC_SUPABASE_URL: "https://project.supabase.co",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "test-anon-key",
      SUPABASE_SERVICE_ROLE_KEY: "test-service-role-key",
      CRON_SECRET: "test-cron-secret-1234",
    });

    expect(env.OPENAI_MODEL).toBe("gpt-5.4-mini");
    expect(env.DATABASE_URL).toBeUndefined();
  });

  it("accepts the default local Supabase database URL for CLI-based development", () => {
    const env = parseServerEnv({
      NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "local-anon-key",
      SUPABASE_SERVICE_ROLE_KEY: "local-service-role-key",
      CRON_SECRET: "local-cron-secret-1234",
      DATABASE_URL: "postgresql://postgres:postgres@127.0.0.1:54322/postgres",
      EXTRACTION_PROVIDER: "mock",
    });

    expect(env.DATABASE_URL).toBe("postgresql://postgres:postgres@127.0.0.1:54322/postgres");
  });

  it("requires an OpenAI key when the runtime is configured for the OpenAI extractor", () => {
    expect(() =>
      parseServerEnv({
        EXTRACTION_PROVIDER: "openai",
        NEXT_PUBLIC_SUPABASE_URL: "https://project.supabase.co",
        NEXT_PUBLIC_SUPABASE_ANON_KEY: "test-anon-key",
        SUPABASE_SERVICE_ROLE_KEY: "test-service-role-key",
        CRON_SECRET: "test-cron-secret-1234",
      }),
    ).toThrow(/OPENAI_API_KEY is required when EXTRACTION_PROVIDER is openai/);
  });

  it("throws a readable error when required env vars are missing or placeholders remain", () => {
    expect(() =>
      parseServerEnv({
        OPENAI_API_KEY: "",
        NEXT_PUBLIC_SUPABASE_URL: "https://your-project-ref.supabase.co",
        NEXT_PUBLIC_SUPABASE_ANON_KEY: "your-supabase-anon-key",
        SUPABASE_SERVICE_ROLE_KEY: "your-supabase-service-role-key",
        CRON_SECRET: "your-cron-secret",
      }),
    ).toThrow(/Populate \.env\.local with local Supabase CLI values or real project credentials/);
  });

  it("points production deployments toward the hosting secret store", () => {
    expect(() =>
      parseServerEnv({
        NODE_ENV: "production",
        NEXT_PUBLIC_SUPABASE_URL: "https://project.supabase.co",
        NEXT_PUBLIC_SUPABASE_ANON_KEY: "",
        SUPABASE_SERVICE_ROLE_KEY: "",
        CRON_SECRET: "",
      }),
    ).toThrow(/hosting platform secret store/);
  });

  it("requires CRON_SECRET in production", () => {
    expect(() =>
      parseServerEnv({
        NODE_ENV: "production",
        NEXT_PUBLIC_SUPABASE_URL: "https://project.supabase.co",
        NEXT_PUBLIC_SUPABASE_ANON_KEY: "test-anon-key",
        SUPABASE_SERVICE_ROLE_KEY: "test-service-role-key",
      }),
    ).toThrow(/CRON_SECRET is required in production/);
  });

  it("allows production builds to complete before the runtime worker secret is injected", () => {
    const env = parseServerEnv({
      NODE_ENV: "production",
      npm_lifecycle_event: "build",
      NEXT_PUBLIC_SUPABASE_URL: "https://project.supabase.co",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "test-anon-key",
      SUPABASE_SERVICE_ROLE_KEY: "test-service-role-key",
    });

    expect(env.CRON_SECRET).toBeUndefined();
  });

  it("rejects short CRON_SECRET values", () => {
    expect(() =>
      parseServerEnv({
        NEXT_PUBLIC_SUPABASE_URL: "https://project.supabase.co",
        NEXT_PUBLIC_SUPABASE_ANON_KEY: "test-anon-key",
        SUPABASE_SERVICE_ROLE_KEY: "test-service-role-key",
        CRON_SECRET: "too-short",
      }),
    ).toThrow(/CRON_SECRET must be at least 16 characters/);
  });
});
