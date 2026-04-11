# Deployment Guide

UClone Core is ready for a managed Vercel deployment and can also be run as a standard self-hosted Next.js service.

## Chosen Production Approach

The implemented deployment target in this repo is **Vercel managed hosting**.

Why this is the default:

- it matches the app's Next.js 16 runtime model without extra infrastructure glue
- hosting secrets live in Vercel's environment variable store instead of repo files
- preview deployments map cleanly to staging validation
- the committed [`vercel.json`](/Users/matepetki/Documents/UCLONE/vercel.json) captures project-level Vercel settings while [`src/app/app/extract/route.ts`](/Users/matepetki/Documents/UCLONE/src/app/app/extract/route.ts) sets a longer serverless timeout for extraction

## Option A: Vercel Managed

1. Create or connect a Vercel project for this repository.
2. In Vercel project settings, add these environment variables:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `NEXT_PUBLIC_ALPHA_FEEDBACK_URL`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `OPENAI_API_KEY`
   - `CRON_SECRET`
   - `OPENAI_MODEL`
   - `EXTRACTION_PROVIDER`
   - `UCLONE_TELEMETRY_DISABLED` if you want telemetry disabled
3. Use `EXTRACTION_PROVIDER=openai` for staging/production.
4. Trigger a preview deployment first, then promote after smoke verification.

Notes:

- `SUPABASE_SERVICE_ROLE_KEY` is server-only and is only consumed from server modules guarded by `server-only`.
- User-facing app traffic now stays on the request-scoped Supabase SSR client, so table reads/writes and storage access both run under the signed-in user's RLS policies in local and deployed environments.
- User uploads run through the signed-in user's storage session after server-side validation of size, extension, MIME compatibility, and UTF-8/text content.
- `SUPABASE_SERVICE_ROLE_KEY` is reserved for privileged or background-only operations such as durable extraction processing, embedding job processing, local seeding, operator maintenance, and explicit cleanup/reset flows.
- `DATABASE_URL` is optional for the deployed app runtime and is mainly needed for migrations or direct scripts.
- If you want to run SQL migrations from CI instead of the Supabase dashboard/CLI on an operator machine, provide `DATABASE_URL` only to that migration job.

### Minimal background-worker setup

1. Keep the committed [`vercel.json`](/Users/matepetki/Documents/UCLONE/vercel.json) in place.
2. Set `CRON_SECRET` in the Vercel project.
3. Confirm the internal worker route `/api/internal/jobs` is deployed.
4. Do not add any extra queue service for this version. The durable queue lives in Supabase tables, and Vercel Cron is the only external scheduler requirement.

How it works:

- extraction submissions write durable `extraction_jobs` rows with explicit `pending`, `processing`, `completed`, or `failed` status
- the cron-triggered worker claims queued or stale jobs, processes extraction, persists failures, and then runs pending embedding jobs
- duplicate submissions reuse the same `(user, section, source_signature)` job instead of creating conflicting work
- production startup now validates `CRON_SECRET`; a missing or placeholder value should fail deployment instead of leaving cron calls to fail later at runtime
- the worker route returns `503` for invalid worker configuration and logs a structured configuration error

## Option B: Docker / Node Self-Host

This is a documented alternative, not the primary path implemented in this pass.

1. Build the app with:

```bash
npm ci
npm run build
```

2. Run it with:

```bash
npm run start
```

3. Inject the same runtime environment variables through your orchestrator secret store:
   - Docker Compose secrets
   - ECS task secrets
   - Kubernetes Secrets / External Secrets
   - systemd environment files managed outside the repo
4. Schedule `GET` or `POST` requests to `/api/internal/jobs` every minute with header `Authorization: Bearer $CRON_SECRET`.

Notes:

- Do not bake OpenAI or Supabase keys into images.
- Put the process behind HTTPS and a reverse proxy.
- Run schema migrations as a separate step before rolling traffic.

## Staging Strategy

Use a staging environment that is isolated from production state.

Recommended options:

- separate Supabase project for staging
- Supabase Branching if your plan supports it and your team wants shorter-lived preview databases

OpenAI guidance:

- use a separate staging OpenAI API key
- set lower usage limits and alerts on the staging key
- keep staging on the same extractor contract but allow a smaller budget and lower throughput

Minimum staging env separation:

- different `NEXT_PUBLIC_SUPABASE_URL`
- different `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- different `NEXT_PUBLIC_ALPHA_FEEDBACK_URL`
- different `SUPABASE_SERVICE_ROLE_KEY`
- different `OPENAI_API_KEY`

## Smoke Verification

Run `npm run verify:deployed-alpha` against staging before promoting to
production. At minimum, this exact flow must pass against the deployed URL:

1. Sign in with a non-demo account.
2. Create a new text entry in any section.
3. Confirm extraction starts automatically for that section.
4. Approve one candidate.
5. Open the profile page and confirm the approved memory is reflected there.

This validates the production-critical path:

- auth
- entry persistence
- extraction
- review approval
- profile snapshot rendering
- feedback link reachability
- worker bearer authentication

## Supabase RLS Verification

Use production-safe test users and verify RLS before the first production launch and after any policy change.

### 1. Confirm RLS is enabled on every user-data table

Run in the Supabase SQL editor:

```sql
select tablename, rowsecurity
from pg_tables
where schemaname = 'public'
  and tablename in (
    'users',
    'raw_entries',
    'uploaded_files',
    'extraction_jobs',
    'memory_candidates',
    'approved_memories',
    'profile_snapshots'
  )
order by tablename;
```

Expected result: every row in `rowsecurity` is `true`.

### 2. Verify user isolation in the app

1. Sign in as test user A and create a raw entry.
2. Sign in as test user B in a separate browser session.
3. Confirm user B cannot see user A's entry, candidates, memories, or profile snapshot through the UI.

### 3. Verify storage isolation

1. Upload a file as test user A.
2. With user B, confirm the file is not accessible through the app.
3. In Supabase Storage, confirm policies still restrict the `uclone-raw-uploads` bucket to the owning user path.

## Rollback

If a deployment fails after release:

1. Route traffic back to the last known good deployment.
   - Vercel: promote the previous healthy deployment or restore its production alias.
   - Self-hosted: redeploy the previous image tag or release artifact.
2. Restore the prior environment variable set if the issue came from config.
3. If a schema migration shipped, verify backward compatibility before rolling the app back.
4. If the migration is not backward compatible, prefer a forward fix or a database restore from backup over an ad hoc manual edit.

Keep rollback notes with:

- deployment id / git SHA
- migration ids applied
- environment variable version changed
- user-visible incident window
