# UClone Core Private Alpha Readiness Check

Date: 2026-04-10

## Environment under test

- App runtime: `npm run build` then `PORT=3200 CRON_SECRET=<temp-test-secret> npm run start`
- App mode: production server via `next start`
- Supabase target: the real hosted project configured by the local `.env.local`
- Verification style: live HTTP requests plus direct Supabase auth/storage probes against the configured stack

No code changes were made during this verification pass.

## What was actually verified live

- production build completed successfully
- production server started successfully when `CRON_SECRET` was present
- anonymous access to `/app` redirected to `/login`
- public registration route was exercised against the real Supabase auth project
- sign-in route was exercised against the real Supabase auth project
- authenticated access to `/app` was exercised with a real auth session
- raw text entry POST route was exercised with a real auth session
- supported file upload POST route was exercised with a real auth session
- invalid upload POST route was exercised with a real auth session
- worker route auth was exercised:
  - no bearer token
  - valid bearer token
  - missing `CRON_SECRET` in production startup
- direct Supabase probes were exercised against the configured hosted project for:
  - auth signup/sign-in
  - PostgREST access to app tables
  - storage bucket visibility
  - authenticated storage write attempt on the user’s own path

## What passed

- `npm run build` passed.
- `next start` booted successfully in production mode when `CRON_SECRET` was set.
- anonymous protected-route behavior passed:
  - `GET /app` returned `307` to `/login`
- Supabase Auth itself is reachable:
  - the app registration flow was able to create a real auth account through the existing rate-limit fallback path
  - direct anon-client sign-in for that account succeeded
- worker auth guard passed:
  - `GET /api/internal/jobs` without `Authorization` returned `401 Unauthorized`
- missing worker secret fail-fast passed:
  - starting the production server without `CRON_SECRET` raised a startup instrumentation error that explicitly said `CRON_SECRET is required in production`

## What failed

- App onboarding failed after auth success.
  - `POST /login/register` created a real auth session cookie, but redirected back to `/login?notice=Could+not+create+the+account...`
  - server logs showed `db_query_failed` in `auth.sync_user.find`
  - the underlying runtime error was `PGRST205: Could not find the table 'public.users' in the schema cache`
- App sign-in failed the same way.
  - `POST /login/sign-in` redirected back to `/login?notice=We+couldn%27t+load+the+requested+data...`
  - the same `public.users` schema-cache failure appeared in logs
- Authenticated app access failed.
  - `GET /app` with a real authenticated cookie produced a server error page instead of loading the overview
- Core entry flows failed.
  - `POST /app/entries/text` returned `500 Internal Server Error`
  - `POST /app/entries/upload` with a valid Markdown file returned `500 Internal Server Error`
  - `POST /app/entries/upload` with an invalid `.exe` file also returned `500 Internal Server Error`
  - these routes were blocked before meaningful user-facing success or validation behavior could be observed
- Worker execution failed even with valid bearer auth.
  - `GET /api/internal/jobs` with the correct bearer token returned `500`
  - server logs recorded `worker.jobs.failed` with `We couldn't load the requested data.`
- The configured Supabase runtime path is not usable for app tables.
  - direct Supabase REST queries with both anon/authenticated and service-role clients returned `PGRST205` for:
    - `public.users`
    - `public.raw_entries`
    - `public.uploaded_files`
    - `public.extraction_jobs`
    - `public.memory_candidates`
    - `public.approved_memories`
    - `public.profile_snapshots`
- Storage is also not alpha-ready.
  - the bucket `uclone-raw-uploads` exists
  - a signed-in user attempting to upload to their own prefix `<user-id>/boundary-check.txt` received `new row violates row-level security policy`

## What remains unverified

These items could not be verified end to end because the authenticated runtime cannot reach the app tables on the real configured stack:

- successful signed-in protected-route rendering
- successful raw text entry creation
- successful supported file upload through the app
- uploaded file metadata persistence in `uploaded_files`
- raw-entry to uploaded-file linkage
- extraction queue creation from the UI
- extraction job lifecycle from `pending` to `processing` to `completed` or `failed`
- extraction failure handling after a real queued job
- approval of a memory candidate
- merge of a candidate into approved memory
- rejection of a candidate after a real extraction run
- approved memory appearing on the profile
- profile evidence links tracing back to source entries
- duplicate-submission behavior on extraction or review actions
- a meaningful user A vs user B table-access boundary check through the real app path
- a meaningful user A vs user B file-access check through the real storage path, because even the owning user could not write a file to their own prefix

## Exact blockers remaining for private alpha

1. The hosted Supabase project configured in `.env.local` does not expose any of the core `public.*` app tables on the runtime REST path. Every live app table probe returned `PGRST205`.
2. Because of blocker 1, both registration and sign-in fail immediately after auth succeeds. Testers would create or authenticate accounts but still be bounced back to `/login` or hit server errors.
3. Because of blocker 1, the overview, entries, review, profile, and worker flows are all blocked on the real stack.
4. The authenticated storage path is also misconfigured for private alpha use. A signed-in user could not upload to their own bucket prefix due to storage RLS rejection.
5. The real core loop is therefore not verifiable today:
   - no raw entry creation
   - no supported upload persistence
   - no extraction lifecycle
   - no review actions
   - no approved-memory profile confirmation
6. The existing repo remediation appears to be ahead of the deployed stack state. The code assumes a working Supabase runtime path, but the configured hosted project is not provisioned to match that assumption.

## Go / No-Go recommendation

Recommendation: No-go for inviting 3-5 private alpha testers.

Reason: the real configured stack is not functionally ready for first-user use. A tester can reach the login screen and trigger auth, but cannot enter the authenticated product loop because the hosted Supabase runtime cannot serve any of the app’s core tables, and storage writes are also denied for the owning user.

The next pass should happen only after the hosted Supabase project is corrected and the full live flow is rerun:

- confirm the app tables are available on the runtime REST path
- confirm authenticated users can read/write their own rows under RLS
- confirm authenticated users can upload to their own storage prefix
- rerun the full sign up -> entry -> upload -> extract -> review -> profile loop live
