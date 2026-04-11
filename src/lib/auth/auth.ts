import "server-only";

import { AuthApiError } from "@supabase/supabase-js";
import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";

import { shouldUseSupabaseDataApi } from "@/lib/db/runtime";
import { getDb } from "@/lib/db/client";
import { authUsers, users } from "@/lib/db/schema";
import { findUserById, upsertUserRecord } from "@/lib/data-supabase";
import { AppError, withDbQueryError, withDbWriteError } from "@/lib/errors";
import { logServerError, logServerInfo } from "@/lib/observability";
import { UserRegistrationSchema, UserSignInSchema } from "@/lib/schemas";
import { getSupabaseServerClient } from "@/lib/supabase/server";

function getUserNameFromAuth(
  authUser: { email?: string | null; user_metadata?: Record<string, unknown> },
  preferredName?: string | null,
  existingName?: string | null,
) {
  const metadataName =
    typeof authUser.user_metadata?.name === "string"
      ? authUser.user_metadata.name.trim()
      : "";

  return (
    preferredName?.trim() ||
    metadataName ||
    existingName?.trim() ||
    authUser.email?.split("@")[0] ||
    "UClone User"
  );
}

function normalizeAuthError(error: unknown, fallback: string) {
  if (error instanceof AuthApiError) {
    return error.message;
  }

  if (error instanceof Error) {
    return error.message;
  }

  return fallback;
}

async function syncUserRecord(input: {
  id: string;
  email: string;
  preferredName?: string | null;
  userMetadata?: Record<string, unknown>;
}) {
  const existingUser = shouldUseSupabaseDataApi()
    ? await withDbQueryError(() => findUserById(input.id), {
        area: "auth.sync_user.find",
      })
    : await (async () => {
        return withDbQueryError(async () => {
          const db = await getDb();
          return db.query.users.findFirst({
            where: eq(users.id, input.id),
          });
        }, {
          area: "auth.sync_user.find",
        });
      })();
  const now = new Date();
  const name = getUserNameFromAuth(
    {
      email: input.email,
      user_metadata: input.userMetadata,
    },
    input.preferredName,
    existingUser?.name,
  );

  if (shouldUseSupabaseDataApi()) {
    return withDbWriteError(
      () =>
        upsertUserRecord({
          id: input.id,
          email: input.email,
          name,
          createdAt: existingUser?.createdAt ?? now,
          updatedAt: now,
        }),
      {
        area: "auth.sync_user.upsert",
      },
    );
  }

  const db = await getDb();
  await withDbWriteError(
    () =>
      db.insert(authUsers).values({ id: input.id }).onConflictDoNothing({
        target: authUsers.id,
      }),
    {
      area: "auth.sync_user.ensure_auth_user",
    },
  );

  await withDbWriteError(
    () =>
      db
        .insert(users)
        .values({
          id: input.id,
          email: input.email,
          name,
          createdAt: existingUser?.createdAt ?? now,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: users.id,
          set: {
            email: input.email,
            name,
            updatedAt: now,
          },
        }),
    {
      area: "auth.sync_user.upsert",
    },
  );

  const syncedUser = await withDbQueryError(
    () =>
      db.query.users.findFirst({
        where: eq(users.id, input.id),
      }),
    {
      area: "auth.sync_user.find_after_upsert",
    },
  );

  if (!syncedUser) {
    throw new Error("The signed-in user profile could not be synchronized.");
  }

  logServerInfo("auth.user_synced", {
    user_id: input.id,
  });

  return syncedUser;
}

export async function registerUser(rawInput: unknown) {
  const input = UserRegistrationSchema.parse(rawInput);
  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase.auth.signUp({
    email: input.email,
    password: input.password,
    options: {
      emailRedirectTo: input.emailRedirectTo,
      captchaToken: input.captchaToken,
      data: {
        name: input.name,
      },
    },
  });

  if (error) {
    if (error instanceof AuthApiError && error.code === "over_email_send_rate_limit") {
      logServerError("auth.register.email_rate_limited", {
        error_code: error.code,
      });
      throw new AppError(
        "rate_limited",
        "Email signups are temporarily rate limited. Please try again later.",
      );
    }

    if (error instanceof AuthApiError && error.code === "captcha_failed") {
      logServerError("auth.register.captcha_failed", {
        error_code: error.code,
      });
      throw new AppError("captcha_failed");
    }

    if (error instanceof AuthApiError && error.code === "signup_disabled") {
      logServerError("auth.register.signup_disabled", {
        error_code: error.code,
      });
      throw new AppError(
        "auth_failed",
        "Public signup is not enabled for this Supabase project yet.",
      );
    }

    logServerError("auth.register.failed", {
      error_code: "auth_failed",
    });
    throw new AppError("auth_failed", "Could not create the account.");
  }

  if (!data.user?.email) {
    logServerError("auth.register.failed", {
      error_code: "auth_failed",
    });
    throw new AppError("auth_failed", "Could not create the account.");
  }

  logServerInfo("auth.register.succeeded", {
    user_id: data.user.id,
    requires_email_confirmation: !data.session,
  });

  const user = data.session
    ? await syncUserRecord({
        id: data.user.id,
        email: data.user.email,
        preferredName: input.name,
        userMetadata: data.user.user_metadata,
      })
    : null;

  return {
    user,
    requiresEmailConfirmation: !data.session,
  };
}

export async function signInUser(rawInput: unknown) {
  const input = UserSignInSchema.parse(rawInput);
  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase.auth.signInWithPassword({
    email: input.email,
    password: input.password,
  });

  if (error) {
    logServerError("auth.sign_in.failed", {
      error_code: "auth_failed",
    });
    throw new Error(normalizeAuthError(error, "Could not sign in."));
  }

  if (!data.user?.email) {
    logServerError("auth.sign_in.failed", {
      error_code: "auth_failed",
    });
    throw new Error("Supabase did not return a user record for this sign-in.");
  }

  const user = await syncUserRecord({
    id: data.user.id,
    email: data.user.email,
    userMetadata: data.user.user_metadata,
  });

  logServerInfo("auth.sign_in.succeeded", {
    user_id: data.user.id,
  });

  return user;
}

export async function getCurrentUser() {
  const supabase = await getSupabaseServerClient();
  const {
    data: { user: authUser },
    error,
  } = await supabase.auth.getUser();

  if (error || !authUser?.email) {
    if (error) {
      logServerError("auth.current_user.failed", {
        error_code: "auth_failed",
      });
    }
    return null;
  }

  return syncUserRecord({
    id: authUser.id,
    email: authUser.email,
    userMetadata: authUser.user_metadata,
  });
}

export async function requireCurrentUser() {
  const user = await getCurrentUser();

  if (!user) {
    redirect("/login");
  }

  return user;
}

export async function signOutCurrentUser() {
  const supabase = await getSupabaseServerClient();
  const { error } = await supabase.auth.signOut();

  if (error) {
    logServerError("auth.sign_out.failed", {
      error_code: "auth_failed",
    });
    throw new Error(normalizeAuthError(error, "Could not sign out."));
  }

  logServerInfo("auth.sign_out.succeeded");
}
