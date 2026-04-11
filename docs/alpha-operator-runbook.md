# Alpha Operator Runbook

Date: 2026-04-11

This runbook is the operating path for a public-signup alpha. It does not add product scope. It keeps the V1 loop limited to ingestion, extraction, review, durable memory, and approved-memory profile generation.

## Launch Model

The alpha uses public Supabase Auth signup.

- Users create their own account from the sign-up form on `/login`.
- Returning users sign in from the separate sign-in form on `/login`.
- Public signup must use `supabase.auth.signUp`; do not add service-role account creation to anonymous routes.
- Keep email confirmation enabled for the recommended production posture.
- Feedback must go to the configured external feedback form.

## Required Access

The operator needs:

- access to the target Vercel project or hosting environment
- access to the target Supabase project
- access to the external feedback form
- local repo access with Node.js `20.19.x` and npm `10.8.x`
- `.env.local` containing the target Supabase URL, anon key, and service-role key for verification scripts

## Required Runtime Variables

Set these in the hosting platform before starting or promoting the alpha deployment:

```env
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
NEXT_PUBLIC_ALPHA_FEEDBACK_URL=
NEXT_PUBLIC_AUTH_CAPTCHA_PROVIDER=
NEXT_PUBLIC_AUTH_CAPTCHA_SITE_KEY=
SUPABASE_SERVICE_ROLE_KEY=
OPENAI_API_KEY=
OPENAI_MODEL=gpt-5.4-mini
EXTRACTION_PROVIDER=openai
CRON_SECRET=
```

Rules:

- `CRON_SECRET` must be non-placeholder and at least 16 characters.
- `NEXT_PUBLIC_ALPHA_FEEDBACK_URL` must be an `http` or `https` URL for a real feedback capture form.
- `NEXT_PUBLIC_AUTH_CAPTCHA_PROVIDER` is optional but recommended for public production signup. Use `hcaptcha` or `turnstile`.
- `NEXT_PUBLIC_AUTH_CAPTCHA_SITE_KEY` is required when `NEXT_PUBLIC_AUTH_CAPTCHA_PROVIDER` is set. It is a public site key, not a secret.
- `APP_URL` or `PUBLIC_APP_URL` may be set as a public-origin fallback for self-hosted or Render deployments, but must never be localhost in production.
- Do not put `SUPABASE_SERVICE_ROLE_KEY`, `OPENAI_API_KEY`, or `CRON_SECRET` in any browser-readable `NEXT_PUBLIC_` variable.
- `DATABASE_URL` is optional for the deployed web runtime and should only be used for migration or direct maintenance workflows.

## Local Toolchain Setup

Run from the repo root:

```bash
nvm install
nvm use
npm install -g npm@10.8.2
npm run toolchain:check
npm ci
```

Expected:

- `npm run toolchain:check` prints Node.js `v20.19.x` and npm `10.8.x`
- `npm ci` completes without engine errors

The repo also includes `.node-version`, `.nvmrc`, `.npmrc`, and Volta metadata for teams using other version managers.

## Supabase Public Signup Setup

Configure these settings before sharing the deployed URL:

1. In Supabase Dashboard, open the target project.
2. Authentication > Providers > Email: enable Email.
3. Authentication > Providers > Email: enable user signup.
4. Authentication > Providers > Email: keep Confirm email enabled for production.
5. Authentication > URL Configuration: set Site URL to the deployed HTTPS app origin.
6. Authentication > URL Configuration: add the deployed `/login` URL as an allowed redirect URL. Add staging or preview origins only when they should be valid for that Supabase project.
7. Authentication > Bot and Abuse Protection, or the current CAPTCHA settings panel: enable hCaptcha or Cloudflare Turnstile if CAPTCHA env vars are set in the app.

Keep one confirmed smoke account available for full product-loop verification.
That account can be created manually in Supabase Dashboard or created through
public signup and confirmed by following the email link.

Public signup smoke accounts should be disposable. Delete them from Supabase
Auth after verification if they are not needed for later release checks.

## Feedback Setup

Create or verify the external form before inviting testers.

Minimum fields:

- tester name or alias
- session date
- device/browser
- first confusing moment
- whether raw entries, candidates, approved memory, and profile were distinguishable
- whether evidence and confidence helped the tester decide
- whether the profile felt limited to approved memory
- open notes

Set the form URL as `NEXT_PUBLIC_ALPHA_FEEDBACK_URL` in hosting. Open the deployed app, sign in, and click `Alpha feedback` from the app shell. The link must open the real form.

## Worker And Cron

Background extraction and embedding work depends on `/api/internal/jobs`.

- `vercel.json` schedules `/api/internal/jobs` once per minute.
- The request must include `Authorization: Bearer <CRON_SECRET>`.
- Production runtime fails fast if `CRON_SECRET` is missing.
- For non-Vercel hosting, configure an equivalent scheduler every minute with the same bearer token.

Manual worker check against a deployed target:

```bash
curl -i "$APP_URL/api/internal/jobs"
curl -i -H "Authorization: Bearer wrong-secret" "$APP_URL/api/internal/jobs"
curl -i -H "Authorization: Bearer $CRON_SECRET" "$APP_URL/api/internal/jobs"
```

Expected:

- missing bearer returns `401`
- wrong bearer returns `401`
- correct bearer returns `200` JSON with a `runId`

## Hosted Supabase Expectations

The target Supabase project must have:

- migration history aligned with the repo
- tables: `users`, `raw_entries`, `uploaded_files`, `extraction_jobs`, `memory_candidates`, `approved_memories`, `embedding_jobs`, `profile_snapshots`
- private storage bucket: `uclone-raw-uploads`
- self-access RLS policies for public tables
- self-access storage policies for the upload bucket
- RPCs: `uclone_request_user_id`, `uclone_approve_candidate`, `uclone_merge_candidate_into_memory`, `uclone_create_profile_snapshot`

Run:

```bash
CRON_SECRET="$CRON_SECRET" \
NEXT_PUBLIC_ALPHA_FEEDBACK_URL="$NEXT_PUBLIC_ALPHA_FEEDBACK_URL" \
npm run verify:hosted-supabase
```

The verifier creates temporary users, rows, storage objects, profile snapshots, and cross-account denial checks, then cleans up the temporary auth users and storage objects.

## Pre-Launch Verification

Run on Node.js `20.19.x` and npm `10.8.x`:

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

Local production-like proof:

```bash
PORT=3200 \
CRON_SECRET="local-worker-secret-1234" \
NEXT_PUBLIC_ALPHA_FEEDBACK_URL="$NEXT_PUBLIC_ALPHA_FEEDBACK_URL" \
npm run start
```

Then, in another shell:

```bash
SMOKE_BASE_URL=http://127.0.0.1:3200 \
SMOKE_SIGNUP_EMAIL="signup-smoke@example.com" \
SMOKE_SIGNUP_PASSWORD="temporary-password" \
SMOKE_EXPECT_EMAIL_CONFIRMATION=1 \
npm run smoke:public-signup
```

Then verify the signed-in product loop:

```bash
SMOKE_BASE_URL=http://127.0.0.1:3200 \
SMOKE_EMAIL="alpha-smoke@example.com" \
SMOKE_PASSWORD="temporary-password" \
SMOKE_PROVISION_USER=1 \
npm run smoke:alpha-trust
```

Deployed proof:

```bash
set -a
source .env.local
set +a

SMOKE_BASE_URL="$APP_URL" \
SMOKE_SIGNUP_EMAIL="signup-smoke@example.com" \
SMOKE_SIGNUP_PASSWORD="temporary-password" \
SMOKE_EXPECT_EMAIL_CONFIRMATION=1 \
SMOKE_EMAIL="confirmed-smoke@example.com" \
SMOKE_PASSWORD="temporary-password" \
CRON_SECRET="$CRON_SECRET" \
NEXT_PUBLIC_ALPHA_FEEDBACK_URL="$NEXT_PUBLIC_ALPHA_FEEDBACK_URL" \
NEXT_PUBLIC_SUPABASE_URL="$NEXT_PUBLIC_SUPABASE_URL" \
NEXT_PUBLIC_SUPABASE_ANON_KEY="$NEXT_PUBLIC_SUPABASE_ANON_KEY" \
SUPABASE_SERVICE_ROLE_KEY="$SUPABASE_SERVICE_ROLE_KEY" \
npm run verify:deployed-alpha
```

Run this from a shell using Node.js `20.19.x` and npm `10.8.x`. The verifier
does not read `.env.local` by itself, so `APP_URL` or `SMOKE_BASE_URL`,
`SMOKE_EMAIL`, `SMOKE_PASSWORD`, and optional public signup smoke variables must
be visible in the same shell process that runs the command. Placeholder targets
such as `https://your-app.onrender.com` are rejected before browser checks
begin.

Do not invite testers until hosted Supabase verification passes, public signup
has been verified or deliberately skipped with a recorded reason, and
`npm run verify:deployed-alpha` passes against the real target deployment.

## Session Day

1. Confirm the deployed SHA matches the verified SHA.
2. Confirm the alpha feedback link opens the real form.
3. Confirm the tester can create an account, confirm email if required, and sign in.
4. Ask the tester to follow `docs/alpha-test-plan.md`.
5. Watch for trust issues around evidence, confidence, profile provenance, and deletion.
6. Record operator notes in `docs/tester-feedback-template.md` or a private equivalent.
7. Ask the tester to submit the external feedback form before the session ends.

Pause the alpha if a tester cannot complete sign-in, source entry, supported upload, extraction, review, profile inspection, or feedback submission.
