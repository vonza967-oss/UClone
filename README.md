# UClone Core

[![CI](https://github.com/vonza967-oss/UClone/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/vonza967-oss/UClone/actions/workflows/ci.yml)

UClone Core is a Next.js web app for building a structured, evidence-backed model of a user.

V1 focuses only on understanding the user:

- users can write, paste, and upload information into structured sections
- all source material is saved as raw entries
- extraction jobs turn raw entries into structured memory candidates
- users can approve, edit, or reject candidates
- a profile dashboard is generated from approved memories only

Recent hardening work in this repo focuses on:

- row-level security for all user data tables
- private per-user storage access for uploads
- server-only handling for service-role and OpenAI secrets
- durable, retry-safe extraction jobs with explicit states
- duplicate, merge, contradiction, and confidence signals in review flows
- profile snapshots derived from approved memories only

## Stack

- Next.js 16 + TypeScript + Tailwind CSS 4
- Supabase Auth for email/password authentication
- Supabase Postgres with a Drizzle-typed schema and committed SQL migrations
- Supabase Storage for raw file uploads
- OpenAI Responses API with Structured Outputs through a dedicated service layer
- structured server logs plus a minimal OpenTelemetry bootstrap
- Vitest for typed unit tests

## Implemented Tables

- `users`
- `raw_entries`
- `uploaded_files`
- `extraction_jobs`
- `memory_candidates`
- `approved_memories`
- `profile_snapshots`

## Product Sections

- `identity`
- `values`
- `communication`
- `preferences`
- `goals`
- `people`
- `work-study`
- `timeline`
- `vault`

## Local Development

1. Use the pinned toolchain from the repo root:

```bash
nvm install
nvm use
npm install -g npm@10.8.2
npm run toolchain:check
node --version
npm --version
```

Expected versions:

- Node.js `20.19.x`
- npm `10.8.x`

The repo includes `.nvmrc`, `.node-version`, Volta metadata in `package.json`,
and `.npmrc` with `engine-strict=true`. `npm ci` and dependency checks should
fail immediately if the wrong Node.js or npm version is active.

2. Install dependencies from the committed lockfile:

```bash
npm ci
```

3. Start the local Supabase stack:

```bash
npm run supabase:start
```

4. Write `.env.local` from the running local stack:

```bash
npm run supabase:env
```

5. Apply committed migrations and seed the demo dataset:

```bash
npm run db:migrate:local
npm run db:seed
```

6. Start the app:

```bash
npm run dev
```

7. Open [http://localhost:3000](http://localhost:3000) and sign in with:

- email: `demo@uclone.local`
- password: `uclone-demo-password`

Notes:

- Docker Desktop is required for `npm run supabase:start`.
- Next.js automatically loads `.env.local` for `npm run dev`, `npm run build`, and `npm run start`.
- `.env.local` is gitignored and must never be committed.
- `npm run supabase:env` rewrites the local Supabase URL, anon key, service role key, and database URL without tracking any secrets in git.
- The seeded demo dataset contains one local auth user, raw entries, review candidates, approved memories, and a profile snapshot derived from approved memories only.
- The `/login` screen exposes a `Use demo account` button only in development. It is disabled in production.
- Local development defaults to `EXTRACTION_PROVIDER=mock` so a fresh clone does not need an OpenAI key.
- If you want to use the OpenAI extractor locally, add `OPENAI_API_KEY` to `.env.local` and switch `EXTRACTION_PROVIDER=openai`.
- If any required value is missing or still set to a placeholder, the app fails fast with a readable startup error.
- Local development uses the same request-scoped Supabase SSR client as deployment, so row-level security is active in both places.
- `DATABASE_URL` is still used for migrations, seeding, and direct scripts, but not for normal user-facing app reads or writes.
- The app uploads files into the private Supabase Storage bucket `uclone-raw-uploads`.
- Long-term memory, candidates, raw entries, extraction jobs, and profile snapshots live in Supabase Postgres.

## Dependency Hygiene

This repo uses npm only. CI and local development are aligned on:

- Node.js `20.19.x`
- npm `10.8.x`
- `npm ci` for deterministic clean installs
- `npm run deps:check` for lockfile regeneration, clean install, and moderate-or-higher audit checks

Use `npm run toolchain:check` from the repo root before dependency work. The npm
version is recorded in `packageManager`, Volta metadata, and CI.

When changing dependencies:

```bash
nvm use
npm install -g npm@10.8.2
npm run toolchain:check
npm install <package>
# or
npm install --save-dev <package>
# or
npm uninstall <package>
```

Then verify and commit both dependency files:

```bash
npm run deps:check
npm run ci
```

If only the lockfile needs to be refreshed, run:

```bash
npm install --package-lock-only --include=optional
npm run deps:check
```

`package-lock.json` must be committed whenever `package.json` dependencies, dev dependencies, engines, or package manager metadata change. Do not replace `npm ci` with `npm install` in CI.

Current alpha dependency posture:

- The previous moderate npm audit advisory came from `drizzle-kit` -> `@esbuild-kit/esm-loader` -> `@esbuild-kit/core-utils` -> `esbuild <=0.24.2`.
- `drizzle-kit` is a dev-only migration/codegen dependency, but the advisory is fixed rather than accepted: `package.json` overrides only the nested `@esbuild-kit/core-utils` `esbuild` copy to `0.25.12`.
- `npm audit --audit-level=moderate` is part of `npm run deps:check`.

## Public Signup

The login screen exposes separate sign-in and sign-up forms in development and
production. Public signup uses the normal Supabase Auth email/password signup
path only.

- `/login/register` calls `supabase.auth.signUp`; it does not call the
  service-role admin user-creation API.
- The public route never creates `email_confirm: true` users.
- Keep Supabase email confirmation enabled for production unless an operator
  deliberately chooses a lower-friction staging configuration.
- When confirmation is enabled, the app tells the user to check email before
  signing in. When confirmation is disabled, Supabase returns a session and the
  app signs the user in immediately.
- Configure Supabase Auth redirect URLs so confirmation links can return to the
  deployed app's `/login` route.
- For Render or other reverse-proxy hosting, ensure forwarded host/proto headers
  are present or set `APP_URL` / `PUBLIC_APP_URL` to the public HTTPS origin.
  Never set either variable to localhost in production.
- Public signup supports CAPTCHA by passing the provider token through
  Supabase Auth. Configure `NEXT_PUBLIC_AUTH_CAPTCHA_PROVIDER` and
  `NEXT_PUBLIC_AUTH_CAPTCHA_SITE_KEY`, then enable the matching CAPTCHA provider
  and secret in the Supabase Dashboard.

Operational details live in [`docs/alpha-operator-runbook.md`](/Users/matepetki/Documents/UCLONE/docs/alpha-operator-runbook.md), and the rollout checklist lives in [`docs/public-signup-rollout.md`](/Users/matepetki/Documents/UCLONE/docs/public-signup-rollout.md).

## Feedback Setup

Private alpha feedback must be captured in a real external form.

Required alpha env var:

```env
NEXT_PUBLIC_ALPHA_FEEDBACK_URL=https://your-real-feedback-form
```

Production runtime validation fails if `NEXT_PUBLIC_ALPHA_FEEDBACK_URL` is
missing. The authenticated app shell links directly to that URL. The in-app
`/app/feedback` page is not a persisted feedback system; it is only a setup
warning/reference page when the URL is missing in local development.

## Deployment

The default deployment target for this repo is **Vercel managed hosting**.

- implemented path: Vercel with project-managed environment variables, the committed [`vercel.json`](/Users/matepetki/Documents/UCLONE/vercel.json), and a longer extraction timeout in [src/app/app/extract/route.ts](/Users/matepetki/Documents/UCLONE/src/app/app/extract/route.ts)
- documented alternative: Docker/Node self-host with `npm run build` + `npm run start`
- full runbook: [`docs/deployment.md`](/Users/matepetki/Documents/UCLONE/docs/deployment.md)

### Required Runtime Environment Variables

- public client vars:
  - `NEXT_PUBLIC_SUPABASE_URL`
  - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
  - `NEXT_PUBLIC_ALPHA_FEEDBACK_URL`
  - `NEXT_PUBLIC_AUTH_CAPTCHA_PROVIDER` with `hcaptcha` or `turnstile` when CAPTCHA is enabled
  - `NEXT_PUBLIC_AUTH_CAPTCHA_SITE_KEY` when CAPTCHA is enabled
- server-only secrets:
  - `SUPABASE_SERVICE_ROLE_KEY` for background or privileged server-side work only
  - `OPENAI_API_KEY`
  - `CRON_SECRET` to protect the internal background worker route in production
- server runtime config:
  - `OPENAI_MODEL`
  - `EXTRACTION_PROVIDER`
  - `APP_URL` or `PUBLIC_APP_URL` as an optional public-origin fallback for self-hosted or Render deployments when forwarded headers are unavailable
  - `UCLONE_TELEMETRY_DISABLED` if you want telemetry off

Deployment rules:

- only publish browser-readable values with the `NEXT_PUBLIC_` prefix
- never expose `SUPABASE_SERVICE_ROLE_KEY` to the client bundle
- never set `APP_URL` or `PUBLIC_APP_URL` to localhost in production
- keep Supabase email/password signup enabled for public signup
- keep Supabase email confirmation enabled for the recommended production posture
- add the deployed app origin to Supabase Auth URL Configuration before sending users signup links
- enable Supabase CAPTCHA for public production signup when the provider keys are ready
- load production and staging secrets from the hosting platform secret store, not from repo env files
- `DATABASE_URL` is optional for the deployed web runtime and is mainly needed for migration workflows or direct scripts

### Production Checklist

- Set all required secrets in the hosting platform environment-variable store before the first build.
- Confirm staging and production use different Supabase credentials and different OpenAI API keys.
- Confirm public signup is enabled in Supabase Auth and the deployed redirect URL is allow-listed.
- Confirm the signup CAPTCHA provider is configured in both hosting env vars and the Supabase Dashboard, or explicitly record why the rollout is proceeding without CAPTCHA.
- Confirm the Alpha feedback link opens the real feedback capture form.
- Run the alpha smoke flow on staging: sign in, create entry, extract, approve/edit/reject/merge, open the profile page, open a source link, and sign out.
- Verify Supabase production RLS:
  - confirm `rowsecurity = true` for `users`, `raw_entries`, `uploaded_files`, `extraction_jobs`, `memory_candidates`, `approved_memories`, and `profile_snapshots`
  - verify user A cannot read user B data through the UI
  - verify `uclone-raw-uploads` storage access stays scoped to the owning user
- Record the release SHA, migration ids, and environment-variable version used for the rollout.
- Keep rollback ready:
  - Vercel: promote the last known good deployment
  - self-hosted: redeploy the previous image or release artifact
  - if a migration was included, confirm rollback compatibility before restoring app traffic

### Staging Strategy

- Prefer a separate Supabase project for staging; use Supabase Branching if your plan and workflow support it.
- Use a separate OpenAI key for staging with lower usage limits and alerts.
- Treat staging as a full pre-production smoke environment, not a shared sandbox with production credentials.

## Alpha Launch Verification

Run these commands on Node.js `20.19.x` and npm `10.8.x` before inviting testers:

```bash
npm run toolchain:check
npm ci
npm run deps:check
npm run lint
npm run typecheck
npm run test
npm run test:evaluation
npm run build
CRON_SECRET="$CRON_SECRET" NEXT_PUBLIC_ALPHA_FEEDBACK_URL="$NEXT_PUBLIC_ALPHA_FEEDBACK_URL" npm run verify:hosted-supabase
```

Then prove the browser path against the deployed target. Set
`SMOKE_SIGNUP_EMAIL` to exercise public signup; the verifier still uses
`SMOKE_EMAIL` / `SMOKE_PASSWORD` for the signed-in product loop:

```bash
SMOKE_BASE_URL="https://your-alpha-app.example.com" \
SMOKE_SIGNUP_EMAIL="signup-smoke@example.com" \
SMOKE_SIGNUP_PASSWORD="temporary-password" \
SMOKE_EXPECT_EMAIL_CONFIRMATION=1 \
SMOKE_EMAIL="tester@example.com" \
SMOKE_PASSWORD="temporary-password" \
CRON_SECRET="$CRON_SECRET" \
NEXT_PUBLIC_ALPHA_FEEDBACK_URL="$NEXT_PUBLIC_ALPHA_FEEDBACK_URL" \
NEXT_PUBLIC_SUPABASE_URL="$NEXT_PUBLIC_SUPABASE_URL" \
NEXT_PUBLIC_SUPABASE_ANON_KEY="$NEXT_PUBLIC_SUPABASE_ANON_KEY" \
SUPABASE_SERVICE_ROLE_KEY="$SUPABASE_SERVICE_ROLE_KEY" \
npm run verify:deployed-alpha
```

For a local production-like proof, start a built server with both required alpha
runtime variables:

```bash
PORT=3200 \
CRON_SECRET="local-worker-secret-1234" \
NEXT_PUBLIC_ALPHA_FEEDBACK_URL="https://your-real-feedback-form" \
npm run start
```

Then run `npm run smoke:alpha-trust` with
`SMOKE_BASE_URL=http://127.0.0.1:3200` for local production-like proof only.
Run `npm run smoke:public-signup` as a separate check when you need to verify
only the signup form and its post-signup outcome.

## Observability

- Server logs are structured JSON lines and intentionally exclude raw entry text, upload contents, and auth secrets.
- The baseline logs auth events, raw entry creation, upload metadata, extraction job lifecycle changes, and OpenAI request/response metadata.
- Failed extraction jobs record a safe `errorCode` in `failure_details` and surface a user-friendly UI notice with a link back to the job card on `/app`.
- Background worker runs log structured `worker.jobs.completed` and `worker.jobs.failed` events.

## Background Jobs

- User actions only queue extraction and embedding work. They do not finish the pipeline inline anymore.
- The durable worker endpoint is `GET /api/internal/jobs` or `POST /api/internal/jobs`.
- `vercel.json` already schedules that endpoint every minute in production.
- Set `CRON_SECRET` in Vercel so cron requests include `Authorization: Bearer <CRON_SECRET>`.
- Production startup validates `CRON_SECRET` and should fail fast if it is missing or too short.
- For self-hosted deploys, point any scheduler at the same endpoint every minute and send the same bearer token.
- For local debugging, if `CRON_SECRET` is unset and `NODE_ENV !== "production"`, you can call the route manually without auth.

Example local trigger:

```bash
curl -X POST http://localhost:3000/api/internal/jobs
```

### Telemetry Toggle

- Next.js loads OpenTelemetry from [src/instrumentation.ts](/Users/matepetki/Documents/UCLONE/src/instrumentation.ts) and [src/instrumentation.node.ts](/Users/matepetki/Documents/UCLONE/src/instrumentation.node.ts).
- The bootstrap only runs when the Next.js runtime is `nodejs`.
- Telemetry is enabled by default. Set `UCLONE_TELEMETRY_DISABLED=1` in `.env.local` to turn it off.
- If you want to ship traces to a collector, keep telemetry enabled and configure your standard OpenTelemetry exporter environment variables for the deployment target.

## Database & Migrations

- The canonical schema history lives in [`supabase/migrations/`](/Users/matepetki/Documents/UCLONE/supabase/migrations).
- The migration workflow and folder rules live in [`supabase/README.md`](/Users/matepetki/Documents/UCLONE/supabase/README.md).
- Runtime user flows use the request-scoped Supabase client with RLS-backed table and storage policies.
- The typed Drizzle schema in [src/lib/db/schema.ts](/Users/matepetki/Documents/UCLONE/src/lib/db/schema.ts) remains the local type mirror for tests and direct scripts.
- `npm run db:migrate:local` applies committed migrations to the local Supabase stack through the CLI.
- `npm run db:migrate` reads `.env.local` and applies unapplied SQL migrations to the database pointed at by `DATABASE_URL`.
- `npm run db:seed` creates the local demo user plus raw entries, memory candidates, approved memories, and a profile snapshot.
- Unit tests use in-memory PGlite as a test harness, while local and deployed app traffic both stay on the Supabase RLS path.
- No breaking schema change should ship without a new SQL migration.

Fresh-clone commands:

```bash
nvm install
nvm use
npm install -g npm@10.8.2
npm run toolchain:check
npm ci
npm run supabase:start
npm run supabase:env
npm run db:migrate:local
npm run db:seed
npm run dev
```

Reset the local database from scratch:

```bash
npm run db:reset:local
```

## Supabase Integration

- Authentication uses Supabase Auth with SSR-aware cookie handling in [src/lib/supabase/server.ts](/Users/matepetki/Documents/UCLONE/src/lib/supabase/server.ts) and [src/lib/supabase/proxy.ts](/Users/matepetki/Documents/UCLONE/src/lib/supabase/proxy.ts).
- Public signup uses Supabase Auth `signUp` with optional `captchaToken` and a safe deployed-origin email redirect. It does not use service-role auth admin APIs.
- Application user profiles are synchronized into the `public.users` table through the signed-in user's own session, so `public.users` stays inside the same RLS model as the rest of the app.
- User-facing reads and writes go through [src/lib/data.ts](/Users/matepetki/Documents/UCLONE/src/lib/data.ts), which routes runtime traffic to the request-scoped Supabase data client in [src/lib/data-supabase.ts](/Users/matepetki/Documents/UCLONE/src/lib/data-supabase.ts).
- File uploads go to Supabase Storage through [src/lib/uploads.ts](/Users/matepetki/Documents/UCLONE/src/lib/uploads.ts) with the signed-in user's session after server-side validation of size, extension, MIME compatibility, and UTF-8/text content, then become traceable `uploaded_files` and `raw_entries` rows.
- The service-role client is reserved for background or privileged server-side operations such as extraction worker processing, embedding job processing, local seeding, operator maintenance, and explicit cleanup/reset flows.
- Durable memory stays in the database. The OpenAI layer only returns structured extraction/profile outputs and does not store long-term state.
- The backend architecture summary lives in [docs/backend-architecture.md](/Users/matepetki/Documents/UCLONE/docs/backend-architecture.md).

## Extraction Modes

The extraction service lives in `src/lib/extraction`.

- `EXTRACTION_PROVIDER=openai` uses the OpenAI Responses API with structured outputs.
- `EXTRACTION_PROVIDER=mock` uses a deterministic local extractor for offline development and tests.
- If `OPENAI_API_KEY` is present and `EXTRACTION_PROVIDER` is unset, the app defaults to OpenAI.

Recommended production setup:

```env
EXTRACTION_PROVIDER=openai
OPENAI_API_KEY=your-openai-api-key
OPENAI_MODEL=gpt-5.4-mini
```

## Demo Script

Use this exact path for the five-minute product demo after the local setup steps above have finished:

1. Open [http://localhost:3000/login](http://localhost:3000/login) and click `Use demo account`.
   Expected result: the login screen shows the dev-only demo access panel and the seeded local credentials.

![Demo login](docs/demo/login.png)

2. On `/app`, click `Seed current dev account`.
   Expected result: the notice reads `Demo flow ready: 7 entries and 5 approved memories.` and the overview shows `7` raw entries, `2` pending review items, `5` approved memories, and `6` extraction jobs.

![Demo overview](docs/demo/overview.png)

3. Open `Entries`.
   Expected result: the `work-study` section contains both a typed raw entry and an uploaded `founder-brief.md` source, while the other seeded sections each show one representative raw entry.

![Demo entries](docs/demo/entries.png)

4. Open `Review`.
   Expected result: there are exactly two pending candidates:
   `Role scope from uploaded brief`
   `Private demo timing`
   Then:
   merge `Role scope from uploaded brief` into the suggested `Current role` memory
   approve `Private demo timing` as a new memory

![Demo review](docs/demo/review.png)

5. Open `Profile`.
   Expected result: the profile cards use the updated consistent formatting and the `Open questions` area is separated from the confirmed profile groups.

![Demo profile](docs/demo/profile.png)

The demo script is considered healthy when a new tester can complete those steps without typing credentials manually, without wondering where to go next, and without seeing state that contradicts the screenshots above.

## App Flow

1. New users create an account from `/login`; returning users sign in from the separate sign-in form.
2. Add raw entries by writing, pasting, or uploading files into any section.
3. Run extraction for a section.
4. Review and approve, edit, or reject memory candidates.
5. Open the profile page to see the latest snapshot generated from approved memories only.

## Scripts

```bash
npm run ci
npm run ci:repo
npm run deps:check
npm run toolchain:check
npm run dev
npm run db:generate
npm run db:migrate
npm run db:migrate:local
npm run db:reset:local
npm run db:seed
npm run build
npm run start
npm run lint
npm run supabase:start
npm run supabase:env
npm run supabase:status
npm run supabase:stop
npm run verify:deployed-alpha
npm run smoke:alpha-trust
npm run smoke:core-loop
npm run smoke:public-signup
npm run smoke:upload-flow
npm run typecheck
npm run test
npm run test:evaluation
```

## CI

GitHub Actions runs on every pull request and on pushes to `main`.

- The `Repo Integrity` job verifies that `.env.local` is ignored, that no other `.env*` files are tracked besides `.env.example`, and that common secret formats are not committed.
- The `Dependency Integrity` job pins Node.js `20.19.x` and npm `10.8.x`, verifies that `package-lock.json` can be regenerated without changes, runs `npm ci` from a clean install path, and runs `npm audit --audit-level=moderate`.
- The `Lint, Typecheck, Test, Build` job pins the same toolchain, installs dependencies with the native `npm` cache, then runs lint, typecheck, Vitest, and the production build with CI-safe placeholder env vars.

Run the same checks locally with:

```bash
npm run ci:repo
npm run toolchain:check
npm run deps:check
npm run lint
npm run typecheck
npm run test
npm run test:evaluation
npm run build
```

Or use the convenience command:

```bash
npm run ci
```

## Testing

The current test suite covers:

- typed schema validation
- environment validation
- mock extraction output shape and evidence handling
- database persistence against the typed schema
- retry-safe extraction behavior
- duplicate and contradiction signaling
- profile snapshot regeneration after approved-memory edits
- committed access-control migration coverage
- profile snapshot generation from approved memories

Run the suite with:

```bash
npm run test
```

## Important Constraints

- no reply drafting
- no task execution
- no sending emails or messages
- no autonomous agents
- every durable memory keeps source evidence and confidence
- durable memory stays editable and deletable
- profile snapshots are derived from approved memories only
