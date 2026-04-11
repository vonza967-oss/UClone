import "server-only";

import { createClient } from "@supabase/supabase-js";

import { AppError } from "@/lib/errors";
import { getServerEnv } from "@/lib/env";
import { getSupabaseServerClient } from "@/lib/supabase/server";

export async function getSupabaseUserClientForUser(userId: string) {
  const supabase = await getSupabaseServerClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) {
    throw new AppError("auth_failed", "Please sign in first.", {
      cause: error ?? undefined,
    });
  }

  const {
    data: { session },
    error: sessionError,
  } = await supabase.auth.getSession();

  if (sessionError || !session?.access_token) {
    throw new AppError("auth_failed", "Please sign in first.", {
      cause: sessionError ?? undefined,
    });
  }

  if (user.id !== userId) {
    throw new AppError("auth_failed", "Your session no longer matches this account. Please sign in again.");
  }

  const env = getServerEnv();

  return createClient(
    env.NEXT_PUBLIC_SUPABASE_URL,
    env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    {
      global: {
        headers: {
          Authorization: `Bearer ${session.access_token}`,
        },
      },
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    },
  );
}
