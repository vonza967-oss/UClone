# Hosted Supabase Fix Report

Date: 2026-04-10
Project ref: `fdoshdxpvrsnksdpxscj`

## Summary

The hosted Supabase project is now reconciled enough for a live core-loop test.

## Environment and CLI checks

- `SUPABASE_ACCESS_TOKEN` visibility: yes
  - Verified by sourcing `.env.local` and checking that the variable was present in the shell environment.
- Supabase CLI availability: yes, via `npx supabase`
  - Global `supabase` was not on `PATH`.
  - Repo CLI worked as `npx supabase --version` and reported `2.89.0`.

## Project link

- Project link succeeded: yes
- Command path used: `npx supabase link --project-ref fdoshdxpvrsnksdpxscj`
- Result:
  - linked project metadata was written under `supabase/.temp`
  - `npx supabase projects list` showed project `fdoshdxpvrsnksdpxscj`

## What was applied

### 1. Migration dry run

Ran:

```bash
npx supabase db push --linked --include-all --dry-run
```

This confirmed the repo wanted to apply these migrations:

- `20260409221000_uclone_core.sql`
- `20260410121500_schema_constraints_and_indexes.sql`
- `20260410170000_extraction_guardrails.sql`
- `20260410193000_structured_extraction_confidence_rationale.sql`
- `20260410194500_embeddings_similarity.sql`
- `20260410213000_durable_extraction_worker.sql`
- `20260410230000_alpha_blocker_atomic_review_and_profile.sql`
- `20260410235500_runtime_grants_for_hosted_rls.sql`

### 2. Direct remote migration push attempt

Ran:

```bash
npx supabase db push --linked --include-all
```

This failed on the first migration because the hosted database does not allow this local-stack statement:

- `create table if not exists auth.users`

Observed error:

- `permission denied for schema auth`

No partial migration history was left behind on the remote project.

### 3. Hosted-safe reconciliation SQL apply

Ran:

```bash
npx supabase db query --linked --file docs/hosted-supabase-bootstrap.sql
```

This was the safe hosted apply path. The SQL is idempotent and includes the hosted-safe version of the repo’s required schema/runtime setup, including:

- required `public` tables
- required constraints and exact index names
- required RPC/helper functions
- required grants for `anon`, `authenticated`, and `service_role`
- required RLS policies
- storage bucket reconciliation for `uclone-raw-uploads`
- storage object policies
- `notify pgrst, 'reload schema'` for schema visibility refresh

### 4. Migration history reconciliation

After the hosted-safe SQL apply, the remote schema matched the repo’s intended state but the remote migration history was still empty.

Ran:

```bash
npx supabase migration repair \
  20260409221000 20260410121500 20260410170000 20260410193000 \
  20260410194500 20260410213000 20260410230000 20260410235500 \
  --status applied --linked
```

This marked the existing repo migrations as applied so future linked `db push` runs will not retry the hosted-incompatible first migration.

### 5. Post-apply re-check

Confirmed:

- `npx supabase migration list --linked` now shows local and remote versions aligned
- `npx supabase db push --linked --include-all --dry-run` reports `Remote database is up to date.`

## Verification

Ran:

```bash
npm run verify:hosted-supabase
```

Result: passed

The verifier confirmed:

- service-role visibility for all required core tables
- authenticated upsert into `users`
- authenticated `select` reachability for core tables
- authenticated upload to the user’s own storage prefix
- authenticated inserts into `uploaded_files`, `raw_entries`, and `extraction_jobs`
- authenticated reachability for:
  - `uclone_approve_candidate`
  - `uclone_merge_candidate_into_memory`
  - `uclone_create_profile_snapshot`

## What still failed

- The initial direct `db push` attempt failed on hosted Supabase because the first local migration contains `create table if not exists auth.users`, which is not permitted in the hosted `auth` schema.

Current hosted verification failures remaining:

- none

## Readiness

- Hosted environment ready for a live core-loop test: yes

Reason:

- the hosted-safe reconciliation SQL applied successfully
- schema visibility was refreshed
- required grants, RLS, storage policies, and RPC exposure now verify cleanly
- linked migration state is now aligned with the repo

Operational note:

- This session validated the hosted environment with the repo verifier, not a full browser rerun of sign up -> entry -> upload -> extract -> review -> profile.
