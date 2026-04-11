export function shouldUseSupabaseDataApi() {
  // Runtime app traffic always uses the Supabase RLS-backed path.
  // Drizzle remains available only for the in-memory test harness.
  return process.env.NODE_ENV !== "test";
}

export function toIsoString(value: Date | null | undefined) {
  return value ? value.toISOString() : null;
}

export function toDate(value: string | null | undefined) {
  return value ? new Date(value) : null;
}
