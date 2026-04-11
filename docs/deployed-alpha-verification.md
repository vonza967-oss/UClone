# Deployed Alpha Verification

Date: 2026-04-11

## Verdict

No-go for inviting the first 3-5 private alpha testers until the deployed smoke
verification is run against the real deployed app URL with a pre-provisioned
tester account.

Reason: the repository is prepared for deployed-alpha verification, but this
workspace did not provide `SMOKE_BASE_URL` or `APP_URL`, `SMOKE_EMAIL`, or
`SMOKE_PASSWORD`, so no public deployed target was exercised during this pass.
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
- Production login is invite-only; public registration and demo login are
  blocked in `NODE_ENV=production`.

Required production alpha runtime variables:

```env
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
NEXT_PUBLIC_ALPHA_FEEDBACK_URL=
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
- Fixed the core smoke script's `SMOKE_BASE_URL` env handoff so it can target a
  deployed URL consistently.

## Deployed Checks Performed

Against a real deployed target: not performed in this workspace.

Blocked inputs:

- `SMOKE_BASE_URL` or `APP_URL`: unset
- `SMOKE_EMAIL`: unset
- `SMOKE_PASSWORD`: unset
- `CRON_SECRET`: unset in the shell environment
- deployed target confirmation: unavailable

Prepared deployed verification command:

```bash
SMOKE_BASE_URL="https://your-real-deployed-alpha-url" \
SMOKE_EMAIL="preprovisioned-tester@example.com" \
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
- signs in to the deployed app with the smoke tester account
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

- Deployment assumptions were audited from repo files.
- Exact production alpha env vars are listed above.
- Runtime logic does not contain deployed localhost hardcoding.
- Worker auth expectations are documented and encoded in
  `npm run verify:deployed-alpha`.
- Feedback URL reachability is now part of deployed verification.
- Deployed verification script syntax passed `bash -n`.
- Pinned toolchain check passed via `npx --package node@20.19.0 --package
  npm@10.8.2 npm run toolchain:check`.
- `npm run lint` passed on the pinned toolchain.
- `npm run verify:deployed-alpha` failed as intended when no deployed target URL
  was configured.

Failed in this pass:

- True deployed browser smoke was not run because no deployed app URL or smoke
  tester credentials were available in the environment.

Remaining unverified:

- deployed sign in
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

Go only after `npm run verify:deployed-alpha` passes against the deployed app URL
using a real invite-only tester account and the operator confirms the external
feedback form captures submissions.

## Operator Launch Steps For The First 3-5 Testers

1. Deploy the intended `main` SHA to the alpha hosting target.
2. In the hosting environment, set the required production alpha runtime
   variables listed above.
3. Confirm the deployed app is connected to the intended hosted Supabase project
   and that migrations are applied.
4. Create one confirmed Supabase Auth account per tester. Do not ask testers to
   self-register in production.
5. Create one additional smoke tester account or choose the first tester account
   for pre-session verification.
6. Export the deployed verification env vars and run:

```bash
npm run verify:deployed-alpha
```

7. Open the deployed app manually, sign in, click `Alpha feedback`, and submit a
   short test response to prove the external form captures feedback.
8. Record the deployed URL, release SHA, Supabase project ref, feedback form URL,
   smoke tester email, and verification timestamp in operator notes.
9. Invite only 3-5 testers, sending each tester the deployed URL and their
   pre-provisioned credentials through a private channel.
10. During each session, follow `docs/alpha-test-plan.md` and stop the alpha if
    sign-in, source entry, upload, extraction, review, profile source links, or
    feedback submission fails.
