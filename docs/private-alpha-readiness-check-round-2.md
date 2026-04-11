# UClone Core Private Alpha Readiness Check Round 2

Date: 2026-04-10

## Environment under test

- App runtime: `npm run build` then `PORT=3200 CRON_SECRET=temp-private-alpha-secret npm run start`
- App mode: production server via `next start`
- Supabase target: hosted project `fdoshdxpvrsnksdpxscj` from local `.env.local`
- Verification style: live browser walkthrough, live HTTP form posts, and direct Supabase auth/storage/PostgREST probes against the configured stack
- Code changes during this pass: none

Operational note:

- `.env.local` still does not contain `CRON_SECRET`, so a temporary test secret was injected only for this production verification run.

## What was verified live

- production build
- production startup
- anonymous protected-route redirect
- sign up against the real configured Supabase Auth project
- sign in against the real configured Supabase Auth project
- protected route access with a real auth cookie
- create raw text entry via the real app route
- upload a supported file via the real app route
- attempt an invalid upload via the real app route
- extraction job creation via the real app route
- direct hosted Supabase verifier against the configured project
- direct review/profile RPC reachability on the configured project
- file-isolation behavior where practical via direct authenticated storage probes

## What passed

- `npm run build` passed.
- `next start` booted successfully in production mode when `CRON_SECRET` was injected.
- Anonymous protected-route behavior passed:
  - `GET /app` returned `307` to `/login`
- The hosted stack is partially healthier than round 1:
  - service-role `SELECT` reachability passed for all required core tables
  - authenticated `SELECT` reachability passed for:
    - `uploaded_files`
    - `raw_entries`
    - `extraction_jobs`
    - `memory_candidates`
    - `approved_memories`
    - `embedding_jobs`
    - `profile_snapshots`
- Real Supabase Auth is still reachable:
  - the app sign-up path created a real auth user through the rate-limit fallback path
  - direct sign-in for a fresh auth user succeeded at the Supabase layer

## What failed

- Sign up failed as a usable app flow.
  - Browser registration redirected to `/login?notice=Could+not+create+the+account.&noticeType=error`
  - server logs showed `auth.register.rate_limit_fallback_succeeded`, followed by `db_query_failed` in `auth.sync_user.find`
  - the underlying live error remained `PGRST205: Could not find the table 'public.users' in the schema cache`

- Sign in failed as a usable app flow.
  - `POST /login/sign-in` redirected back to `/login?notice=We+couldn%27t+load+the+requested+data.&noticeType=error`
  - the route still set an auth cookie, but that session did not lead to a working product session

- Protected route access failed after auth.
  - with the real auth cookie, `GET /app` returned `500`
  - `GET /app/entries` returned `500`
  - `GET /app/review` returned `500`
  - `GET /app/profile` returned `500`
  - server logs consistently pointed to `auth.sync_user.find` failing on `public.users`

- Create raw text entry failed.
  - `POST /app/entries/text` returned `500`
  - this never reached a successful raw-entry write because the request failed while resolving the current signed-in user

- Upload a supported file failed.
  - `POST /app/entries/upload` with a valid Markdown file returned `500`
  - direct hosted verification also still failed the authenticated own-prefix storage upload with `new row violates row-level security policy`

- Invalid upload rejection was not functioning as a user-visible validation path.
  - `POST /app/entries/upload` with an invalid `.exe` file also returned `500`
  - the request was blocked before the app could demonstrate its intended invalid-file rejection behavior

- Extraction job creation and status failed.
  - `POST /app/extract` returned `500`
  - direct hosted verification still failed authenticated `extraction_jobs` insert with `PGRST205`
  - no real job could be queued, so no pending/processing/completed lifecycle could be observed live

- Memory candidate review actions failed.
  - `/app/review` itself returned `500`
  - direct hosted verification still failed:
    - `uclone_approve_candidate` with `PGRST202`
    - `uclone_merge_candidate_into_memory` with `PGRST202`

- Approved memory appearing on profile failed.
  - `/app/profile` returned `500`
  - direct hosted verification still failed `uclone_create_profile_snapshot` with `PGRST202`

- Profile evidence links back to source entries could not be verified end to end.
  - the loop never reached approved memory or a usable profile render on the real stack

- User isolation could only be partially probed and did not reach a clean pass.
  - data-row isolation was not practical to verify meaningfully because even a direct service-role `upsert` into `public.users` failed with `PGRST205`, which blocked seed-row setup for a real user-to-user row isolation check
  - file isolation was also not practically verifiable as a healthy user flow: after seeding one storage object per fresh auth user via service role, authenticated users received `Object not found` for both own-object and cross-user download attempts

## Remaining blockers

1. `public.users` is still not usable on the live runtime write path.
   - This is the blocker that keeps collapsing sign-up, sign-in, and every protected route.
   - It was observed both in app logs and in direct probes as `PGRST205`.

2. Authenticated writes are still not alpha-ready for core tables.
   - direct hosted verification still failed authenticated writes for:
     - `users`
     - `raw_entries`
     - `extraction_jobs`

3. Storage policies are still not correct for the signed-in upload path.
   - authenticated own-prefix upload still fails with `new row violates row-level security policy`

4. Review/profile RPCs are still missing from the runtime schema cache.
   - `uclone_approve_candidate`
   - `uclone_merge_candidate_into_memory`
   - `uclone_create_profile_snapshot`

5. Because blockers 1 through 4 remain, the requested core loop is still not verifiable live:
   - sign up into a usable session
   - sign in into a usable session
   - create source entries
   - upload supported files
   - reject unsupported files with the intended UX path
   - queue extraction
   - review candidates
   - approve memory
   - render approved memory on profile
   - follow evidence links back to source entries

## Tiny fixes applied

- None.

## Go / No-Go for 3-5 private testers

Recommendation: No-go.

Reason:

- The hosted stack has improved slightly since the first readiness check because authenticated `SELECT` reachability now works for most core tables.
- That improvement is not enough for private alpha.
- A real tester still cannot reliably enter the authenticated product loop, create source data, upload files, queue extraction, review candidates, or inspect an approved-memory profile on the real configured stack.

Bottom line:

- do not invite 3-5 private testers yet
- rerun this readiness check only after the live Supabase project is corrected for:
  - `public.users` runtime write/sync access
  - authenticated storage upload policies
  - review/profile RPC exposure in the schema cache
  - authenticated write access for core app tables
