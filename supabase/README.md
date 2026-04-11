# Supabase Schema Discipline

`supabase/migrations` is the canonical schema history for UClone Core.

## Rules

- Never edit an applied migration in place. Add a new timestamped file instead.
- Keep migration filenames ordered as `YYYYMMDDHHMMSS_description.sql`.
- Make migrations idempotent where practical by using `if not exists`, guarded `do $$ ... $$;` blocks, and conflict-safe inserts.
- Every schema change should include the supporting indexes and constraints needed for production use.
- Do not make production schema changes outside a committed migration.
- Keep long-term memory in database tables only. Seeds may create demo rows, but they must not write hidden state anywhere else.

## Local workflow

1. Start the local stack with `npm run supabase:start`.
2. Write `.env.local` from the running stack with `npm run supabase:env`.
3. Apply committed migrations with `npm run db:migrate:local`.
4. Seed the local demo dataset with `npm run db:seed`.

## Files

- [`config.toml`](/Users/matepetki/Documents/UCLONE/supabase/config.toml) defines the local Supabase stack.
- [`migrations/`](/Users/matepetki/Documents/UCLONE/supabase/migrations) stores committed schema changes.
- [`seed.sql`](/Users/matepetki/Documents/UCLONE/supabase/seed.sql) is intentionally a no-op because the demo seed needs a real local Auth user and is handled by [`scripts/seed-demo.ts`](/Users/matepetki/Documents/UCLONE/scripts/seed-demo.ts).
