# Deployed Alpha Verification

Date: 2026-04-11

## Verdict

No-go for inviting the first public-signup alpha testers.

Reason: the deployed verification script was run from this workspace, but the
current shell and ignored env files still do not provide `SMOKE_BASE_URL` or
`APP_URL`, `SMOKE_EMAIL`, `SMOKE_PASSWORD`, or public signup smoke variables.
The verifier failed before it could exercise a public deployed target, worker
route, or browser smoke.

The previous local production-like and hosted Supabase proofs still stand, but
they do not replace a browser smoke on the real deployed app.

## Deployment Assumptions Audited

Hosting/runtime expectations found in the repo:

- Default hosting target is Vercel managed hosting.
- `vercel.json` uses the Next.js framework, `npm ci`, `npm run build`, and a
  one-minute cron for `/api/internal/jobs`.
- The app can also run as a Node/Next self-host with `npm run build` and
  `npm run start`.
- Runtime user traffic uses Supabase SSR clients and RLS-backed table/storage
  access.
- Background extraction and embedding work runs through
  `/api/internal/jobs`.
- Production startup validates `CRON_SECRET` and
  `NEXT_PUBLIC_ALPHA_FEEDBACK_URL` outside the production build phase.
- Production login exposes separate sign-in and sign-up forms. Demo login stays
  development-only.
- Public signup uses Supabase Auth `signUp` and does not create confirmed users
  through a service-role fallback.

Required production alpha runtime variables:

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

Optional or non-app-runtime variables:

- `UCLONE_TELEMETRY_DISABLED=1` only if telemetry should be disabled.
- `DATABASE_URL` only for migrations or direct maintenance workflows, not
  normal deployed app traffic.
- `UCLONE_ENABLE_TEST_RESET` should remain unset in production alpha unless the
  operator intentionally wants the authenticated test-data reset route enabled.

Localhost-only assumption check:

- Runtime application logic does not hardcode localhost as the deployed base
  URL.
- Localhost references remain in local development docs, tests, Supabase local
  config, and local smoke defaults.
- Added `npm run verify:deployed-alpha`, which refuses localhost, `127.0.0.1`,
  `0.0.0.0`, and `.localhost` targets so the final pass cannot accidentally
  validate only a local server.
- The deployed verifier also rejects placeholder targets such as
  `https://your-app.onrender.com` before it starts worker or browser checks.
- Fixed the core smoke script's `SMOKE_BASE_URL` env handoff so it can target a
  deployed URL consistently.

## Deployed Checks Performed

Against a real deployed target: not completed in this workspace because the
target URL and smoke tester credentials were not visible to the verification
process.

Exact checks run on 2026-04-11:

- Read `AGENTS.md`, `docs/deployed-alpha-verification.md`,
  `docs/alpha-operator-runbook.md`, and `README.md`.
- Confirmed `scripts/verify-deployed-alpha.sh`,
  `scripts/smoke-alpha-trust.sh`, `scripts/smoke-upload-flow.sh`, and
  `scripts/smoke-core-loop.sh` pass `bash -n`.
- Checked the live process environment for required deployed smoke variables:
  no `APP_URL`, `SMOKE_BASE_URL`, `SMOKE_EMAIL`, `SMOKE_PASSWORD`,
  `SMOKE_SIGNUP_EMAIL`, `CRON_SECRET`, Supabase, or feedback variables were
  exported.
- Checked `.env.local` without printing secret values. It contains
  `CRON_SECRET`, `NEXT_PUBLIC_ALPHA_FEEDBACK_URL`,
  `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, and
  `SUPABASE_SERVICE_ROLE_KEY`; it does not contain `APP_URL`,
  `SMOKE_BASE_URL`, `SMOKE_EMAIL`, `SMOKE_PASSWORD`, or `SMOKE_SIGNUP_EMAIL`.
- Ran `npm run toolchain:check` in the active shell. It failed because the
  active shell is Node.js `v24.14.1`, not the pinned Node.js `20.19.x`.
- Ran
  `npx --yes --package node@20.19.0 --package npm@10.8.2 npm run toolchain:check`.
  It passed with Node.js `v20.19.0` and npm `10.8.2`.
- Ran
  `set -a; source .env.local; set +a; npx --yes --package node@20.19.0 --package npm@10.8.2 npm run verify:deployed-alpha`.
  It failed with:
  `verify:deployed-alpha failed: SMOKE_BASE_URL or APP_URL is required and must point at the deployed app.`

Blocked inputs:

- `SMOKE_BASE_URL` or `APP_URL`: missing from the active shell and `.env.local`
- `SMOKE_SIGNUP_EMAIL`: missing from the active shell and `.env.local`
- `SMOKE_SIGNUP_PASSWORD`: missing from the active shell and `.env.local`
- `SMOKE_EMAIL`: missing from the active shell and `.env.local` for the confirmed-account product-loop smoke
- `SMOKE_PASSWORD`: missing from the active shell and `.env.local` for the confirmed-account product-loop smoke
- deployed target confirmation: unavailable

Prepared deployed verification command:

```bash
SMOKE_BASE_URL="https://your-real-deployed-alpha-url" \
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

The deployed verifier performs these checks:

- rejects local-only app URLs
- confirms the external feedback URL returns a successful HTTP response
- confirms `/api/internal/jobs` returns `401` without a bearer token
- confirms `/api/internal/jobs` returns `401` with a wrong bearer token
- confirms `/api/internal/jobs` returns `200` with `CRON_SECRET` and a JSON
  `runId`
- verifies public signup when `SMOKE_SIGNUP_EMAIL` is set
- verifies the post-signup outcome matches Supabase email-confirmation posture
- signs in to the deployed app with a confirmed smoke tester account
- verifies protected route redirect behavior
- saves a raw text entry
- saves a paste-mode raw entry
- rejects an invalid upload
- accepts a valid Markdown upload
- verifies automatic extraction reaches review
- exercises candidate approve, edit, reject, and merge
- verifies the profile uses approved memory only
- verifies profile source links navigate back to entry evidence
- verifies the app shell exposes an external `Alpha feedback` link
- signs out and verifies protected routes redirect back to login

## Results

Passed in this pass:

- Deployment assumptions remain audited from repo files.
- Exact production alpha env vars are listed above.
- Runtime logic still does not contain deployed localhost hardcoding.
- Worker auth expectations are documented and encoded in
  `npm run verify:deployed-alpha`.
- Feedback URL reachability remains part of deployed verification.
- Deployed verification script syntax passed `bash -n`.
- Pinned toolchain check passed via `npx --yes --package node@20.19.0
  --package npm@10.8.2 npm run toolchain:check`.
- `.env.local` contains the worker, feedback, and Supabase values needed by the
  deployed verifier after they are sourced into the running shell.

Failed in this pass:

- True deployed browser smoke was not run because no deployed app URL or smoke
  tester credentials were available to the verification process.
- `npm run toolchain:check` failed in the active shell because the shell is using
  Node.js `v24.14.1`; use `nvm use`, Volta, or the pinned `npx --package`
  wrapper before running release checks.
- `npm run verify:deployed-alpha` failed before network/browser checks because
  `SMOKE_BASE_URL` or `APP_URL` was missing.

Remaining unverified:

- deployed sign in
- deployed public signup
- deployed post-signup confirmation or immediate-session outcome
- deployed protected route behavior
- deployed raw entry save
- deployed paste save
- deployed valid upload
- deployed invalid upload rejection
- deployed automatic extraction on the real worker path
- deployed candidate approve, edit, reject, and merge
- deployed approved-only profile behavior
- deployed profile source links
- deployed sign out
- deployed feedback link from the authenticated app shell
- deployed feedback capture form contents
- deployed worker route behavior with the real hosted `CRON_SECRET`
- deployed SHA matching the intended release SHA

## Final Go / No-Go

No-go as of this verification pass.

Go only after the deployed target URL, public signup smoke inputs, and confirmed
smoke tester credentials are exported in the same shell that runs the verifier,
`npm run verify:deployed-alpha` passes against the deployed app URL, and the
operator confirms the external feedback form captures submissions.

## Operator Launch Steps For The First 3-5 Testers

1. Deploy the intended `main` SHA to the alpha hosting target.
2. In the hosting environment, set the required production alpha runtime
   variables listed above.
3. Confirm the deployed app is connected to the intended hosted Supabase project
   and that migrations are applied.
4. Confirm Supabase Auth public signup is enabled, email confirmation is on, and
   the deployed `/login` redirect URL is allow-listed.
5. Confirm CAPTCHA is enabled in Supabase and hosting env vars, or record the
   reason for a CAPTCHA-less limited rollout.
6. Create or choose one confirmed smoke tester account for product-loop
   verification.
7. Export the deployed verification env vars in the same shell that will run the
   verifier. If values live in `.env.local`, source it first and then export the
   deployed-only values:

```bash
set -a
source .env.local
set +a
export SMOKE_BASE_URL="https://your-real-deployed-alpha-url"
export SMOKE_SIGNUP_EMAIL="signup-smoke@example.com"
export SMOKE_SIGNUP_PASSWORD="temporary-password"
export SMOKE_EXPECT_EMAIL_CONFIRMATION=1
export SMOKE_EMAIL="confirmed-smoke@example.com"
export SMOKE_PASSWORD="temporary-password"
npm run verify:deployed-alpha
```

8. Open the deployed app manually, sign up, confirm email if required, sign in,
   click `Alpha feedback`, and submit a
   short test response to prove the external form captures feedback.
9. Record the deployed URL, release SHA, Supabase project ref, feedback form URL,
   smoke tester email, signup smoke email, and verification timestamp in operator notes.
10. Invite the first testers, sending the deployed URL and signup expectations.
11. During each session, follow `docs/alpha-test-plan.md` and stop the alpha if
    sign-in, source entry, upload, extraction, review, profile source links, or
    feedback submission fails.
