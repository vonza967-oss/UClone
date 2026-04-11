# Hosted Supabase Reconciliation

Date: 2026-04-10

## Goal

Reconcile the hosted Supabase project configured by `.env.local` with the schema and runtime contract expected by the app so the live core loop can run:

1. sign up or sign in
2. create raw entries
3. upload supported files
4. queue extraction jobs
5. review candidates
6. approve or merge candidates
7. generate the latest profile snapshot

## What The App Expects

### Required public tables

- `users`
- `uploaded_files`
- `raw_entries`
- `extraction_jobs`
- `memory_candidates`
- `approved_memories`
- `embedding_jobs`
- `profile_snapshots`

### Required public RPC and helper functions

- `uclone_request_user_id`
- `uclone_to_facts_json`
- `uclone_distinct_jsonb_array`
- `uclone_approve_candidate`
- `uclone_merge_candidate_into_memory`
- `uclone_create_profile_snapshot`

### Required indexes and constraints

The runtime depends on the following exact index names:

- `uploaded_files_user_section_idx`
- `raw_entries_user_section_idx`
- `raw_entries_user_content_hash_idx`
- `extraction_jobs_user_created_idx`
- `extraction_jobs_status_updated_idx`
- `extraction_jobs_user_section_status_idx`
- `extraction_jobs_user_section_signature_idx`
- `memory_candidates_user_status_idx`
- `memory_candidates_user_section_status_idx`
- `memory_candidates_user_source_entry_idx`
- `memory_candidates_user_section_idempotency_idx`
- `approved_memories_user_section_idx`
- `approved_memories_user_source_entry_idx`
- `embedding_jobs_record_idx`
- `embedding_jobs_user_status_available_idx`
- `embedding_jobs_user_section_status_idx`
- `profile_snapshots_user_latest_idx`
- `approved_memories_memory_candidate_unique_idx`
- `profile_snapshots_user_single_latest_idx`

The runtime also depends on the following exact check-constraint names, in addition to the table primary keys, foreign keys, `not null`, and `unique` definitions embedded in the base table DDL:

- `users_name_not_blank`
- `users_email_not_blank`
- `uploaded_files_section_check`
- `uploaded_files_byte_size_nonnegative`
- `raw_entries_section_check`
- `raw_entries_input_method_check`
- `raw_entries_title_not_blank`
- `raw_entries_content_text_not_blank`
- `extraction_jobs_section_check`
- `extraction_jobs_status_check`
- `extraction_jobs_candidate_count_nonnegative`
- `extraction_jobs_retry_count_nonnegative`
- `memory_candidates_section_check`
- `memory_candidates_status_check`
- `memory_candidates_kind_check`
- `memory_candidates_signal_check`
- `memory_candidates_review_flag_check`
- `memory_candidates_confidence_range`
- `memory_candidates_embedding_status_check`
- `approved_memories_section_check`
- `approved_memories_kind_check`
- `approved_memories_confidence_range`
- `approved_memories_embedding_status_check`
- `embedding_jobs_record_type_check`
- `embedding_jobs_status_check`
- `embedding_jobs_retry_count_nonnegative`
- `profile_snapshots_version_positive`

The updated SQL artifact in [docs/hosted-supabase-bootstrap.sql](/Users/matepetki/Documents/UCLONE/docs/hosted-supabase-bootstrap.sql) now includes the full hosted-safe set.

### Required table RLS policies

- `users_self_access`
- `uploaded_files_self_access`
- `raw_entries_self_access`
- `extraction_jobs_self_access`
- `memory_candidates_self_access`
- `approved_memories_self_access`
- `embedding_jobs_self_access`
- `profile_snapshots_self_access`

### Required grants

- `grant usage on schema public to anon, authenticated, service_role`
- `grant all on all tables in schema public to anon, authenticated, service_role`
- `grant all on all sequences in schema public to anon, authenticated, service_role`
- `grant execute on function public.uclone_request_user_id() to authenticated, service_role`
- `grant execute on function public.uclone_to_facts_json(text) to authenticated, service_role`
- `grant execute on function public.uclone_distinct_jsonb_array(jsonb) to authenticated, service_role`
- `grant execute on function public.uclone_approve_candidate(uuid, uuid, text, text, text, real) to authenticated, service_role`
- `grant execute on function public.uclone_merge_candidate_into_memory(uuid, uuid, text, text, text, real) to authenticated, service_role`
- `grant execute on function public.uclone_create_profile_snapshot(uuid, text, jsonb, jsonb) to authenticated, service_role`

### Required storage bucket and policies

- bucket: `uclone-raw-uploads`
- storage policies:
  - `storage_objects_select_own`
  - `storage_objects_insert_own`
  - `storage_objects_update_own`
  - `storage_objects_delete_own`

### Triggers and latest-profile behavior

- No database triggers are required by the app.
- Latest profile behavior is implemented by `uclone_create_profile_snapshot`, not by a trigger.
- The RPC uses an advisory lock plus `profile_snapshots_user_single_latest_idx` to keep at most one latest snapshot per user.

## Configuration Consistency Findings

The app expects one coherent Supabase project, and the current code does that:

- `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` are read from one env source in `src/lib/env.ts`
- SSR user traffic uses the same project URL with the signed-in user session in `src/lib/supabase/server.ts` and `src/lib/supabase/user.ts`
- background work uses the same project URL with the service-role key in `src/lib/supabase/admin.ts`
- the storage bucket constant is fixed to `uclone-raw-uploads` in `src/lib/constants.ts`

This is not a split-project or mixed-project code path.

## Live Project Findings

Direct live probes against the configured hosted project showed:

- service-role access can see all required `public.*` tables
- the bucket `uclone-raw-uploads` exists
- authenticated table access still fails with `PGRST205` for required `public.*` tables
- authenticated RPC access fails with `PGRST202` for:
  - `uclone_approve_candidate`
  - `uclone_merge_candidate_into_memory`
  - `uclone_create_profile_snapshot`
- authenticated storage upload to `<user-id>/...` fails with `new row violates row-level security policy`

## Diagnosis

The live blocker is a combination of hosted bootstrap drift issues, not a wrong-project issue:

1. the project already contains the app tables, so this is not a fully missing schema
2. the authenticated runtime role still cannot reach those tables, which is consistent with missing `public` schema grants and table grants for the runtime path
3. the review/profile RPCs are not currently exposed in the live schema cache, so the atomic review and latest-profile path is not fully installed
4. the storage bucket exists, but the authenticated user-prefix policies are missing, so uploads are rejected by storage RLS

In short: same project, partial hosted setup.

## Reconciliation Artifact

Run the updated hosted-safe SQL artifact:

- [docs/hosted-supabase-bootstrap.sql](/Users/matepetki/Documents/UCLONE/docs/hosted-supabase-bootstrap.sql)

It is idempotent and safe for the Supabase SQL Editor. It fixes:

- missing hosted-safe check constraints and indexes
- missing runtime grants needed for authenticated PostgREST access
- missing RPC/helper function definitions and function grants
- missing storage object policies for user-owned paths
- missing `notify pgrst, 'reload schema'` after reconciliation

## Why This Was Not Applied Automatically Here

Automatic apply was not possible from this environment because:

- the Supabase MCP tools returned permission errors for project introspection and SQL execution
- `.env.local` does not include `DATABASE_URL`
- `npx supabase projects list` failed because no `SUPABASE_ACCESS_TOKEN` is configured

No hosted schema change was applied from this session.

## Minimal Manual Steps

1. Open the Supabase dashboard for project ref `fdoshdxpvrsnksdpxscj`.
2. Open SQL Editor.
3. Paste the full contents of [docs/hosted-supabase-bootstrap.sql](/Users/matepetki/Documents/UCLONE/docs/hosted-supabase-bootstrap.sql).
4. Run the SQL once.
5. From this repo, run:

```bash
npm run verify:hosted-supabase
```

6. If the verifier passes, rerun the real live smoke flow:
   - sign up or sign in
   - create a text entry
   - upload a supported file
   - queue extraction
   - approve one candidate
   - open the profile page

## Verification

The repo now contains a dedicated verifier:

- [scripts/verify-hosted-supabase.ts](/Users/matepetki/Documents/UCLONE/scripts/verify-hosted-supabase.ts)

It checks:

- the reconciliation docs and SQL mention every required table, RPC, policy, and bucket
- service-role visibility for required `public.*` tables
- authenticated reachability for required `public.*` tables
- authenticated storage upload to an owned path in `uclone-raw-uploads`
- authenticated reachability for the review/profile RPCs

Current status from this session before any manual hosted SQL apply:

- not ready for a real live core-loop test
- expected failures remain on authenticated table reachability, RPC exposure, and storage upload
