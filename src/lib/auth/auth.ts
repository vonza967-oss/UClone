import "server-only";

import { AuthApiError } from "@supabase/supabase-js";
import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";

import { shouldUseSupabaseDataApi } from "@/lib/db/runtime";
import { getDb } from "@/lib/db/client";
import { authUsers, users } from "@/lib/db/schema";
import { findUserById, upsertUserRecord } from "@/lib/data-supabase";
import { withDbQueryError, withDbWriteError } from "@/lib/errors";
import { logServerError, logServerInfo } from "@/lib/observability";
import { UserRegistrationSchema, UserSignInSchema } from "@/lib/schemas";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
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

async function createRateLimitedSignupSession(input: {
  email: string;
  password: string;
  name: string;
}) {
  const admin = getSupabaseAdminClient();
  const { data, error } = await admin.auth.admin.createUser({
    email: input.email,
    password: input.password,
    email_confirm: true,
    user_metadata: {
      name: input.name,
      alpha_signup_fallback: true,
    },
  });

  if (error || !data.user?.email) {
    throw new Error(
      normalizeAuthError(error, "Could not create the account after the email rate limit was hit."),
    );
  }

  const supabase = await getSupabaseServerClient();
  const { data: signInData, error: signInError } = await supabase.auth.signInWithPassword({
    email: input.email,
    password: input.password,
  });

  if (signInError || !signInData.user?.email) {
    throw new Error(
      normalizeAuthError(signInError, "The account was created but could not be signed in."),
    );
  }

  logServerInfo("auth.register.rate_limit_fallback_succeeded", {
    user_id: signInData.user.id,
  });

  const now = new Date();
  const name = getUserNameFromAuth(
    {
      email: signInData.user.email,
      user_metadata: signInData.user.user_metadata,
    },
    input.name,
  );
  // The admin client is untyped in this repo; recover the expected shape
  // from the returned row instead of generating full REST types.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const adminData = admin as any;
  const { data: userRow, error: userError } = await adminData
    .from("users")
    .upsert(
      {
        id: signInData.user.id,
        email: signInData.user.email,
        name,
        created_at: now.toISOString(),
        updated_at: now.toISOString(),
      },
      { onConflict: "id" },
    )
    .select("*")
    .single();

  if (userError || !userRow) {
    throw new Error(
      normalizeAuthError(userError, "The account was created but the user profile could not be synchronized."),
    );
  }

  return {
    id: String(userRow.id),
    email: String(userRow.email),
    name: String(userRow.name),
    createdAt: new Date(String(userRow.created_at)),
    updatedAt: new Date(String(userRow.updated_at)),
  };
}

export async function registerUser(rawInput: unknown) {
  const input = UserRegistrationSchema.parse(rawInput);
  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase.auth.signUp({
    email: input.email,
    password: input.password,
    options: {
      data: {
        name: input.name,
      },
    },
  });

  if (error) {
    if (error instanceof AuthApiError && error.code === "over_email_send_rate_limit") {
      const user = await createRateLimitedSignupSession(input);

      return {
        user,
        requiresEmailConfirmation: false,
      };
    }

    logServerError("auth.register.failed", {
      error_code: "auth_failed",
    });
    throw new Error(normalizeAuthError(error, "Could not create the account."));
  }

  if (!data.user?.email) {
    logServerError("auth.register.failed", {
      error_code: "auth_failed",
    });
    throw new Error("Supabase did not return a user record for this registration.");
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
