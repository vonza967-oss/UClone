# Public Signup Rollout

Date: 2026-04-11

## Summary

UClone public signup is now enabled through the normal Supabase Auth
email/password signup path. The app no longer treats production signup as an
invite-only alpha route, and the anonymous `/login/register` route does not use
the Supabase service-role admin API.

Recommended production posture:

- Email/password signup enabled.
- Email confirmation enabled.
- CAPTCHA enabled with either hCaptcha or Cloudflare Turnstile.
- Supabase redirect URLs allow the deployed app's `/login` URL.
- `APP_URL` or `PUBLIC_APP_URL` set only when forwarded proxy headers are not
  reliable, and never set to localhost in production.

## Exact Code Changes

- `src/app/login/page.tsx`
  - Always renders separate sign-in and sign-up forms in production.
  - Removes invite-only production copy.
  - Adds a hidden honeypot field to the sign-up form.
  - Renders a CAPTCHA widget when public CAPTCHA env vars are configured.
  - Shows explicit signup messaging that email confirmation may be required.

- `src/app/login/register/route.ts`
  - Removes the production block that rejected `/login/register`.
  - Rejects filled honeypot submissions with a safe generic failure.
  - Requires a CAPTCHA token when CAPTCHA is configured.
  - Builds a Supabase confirmation redirect with the safe public app origin.
  - Calls `registerUser` with `emailRedirectTo` and optional `captchaToken`.
  - Returns accurate post-signup notices:
    - check email when Supabase returns no session
    - enter the app when Supabase returns a session

- `src/lib/auth/auth.ts`
  - Passes `emailRedirectTo` and `captchaToken` into `supabase.auth.signUp`.
  - Keeps signup on the anon Supabase Auth path only.
  - Maps rate-limit, CAPTCHA, disabled-signup, and generic signup failures to
    safe user-facing errors.

- `src/lib/auth/signup-captcha.ts`
  - Adds provider-aware CAPTCHA config for `hcaptcha` and `turnstile`.
  - Reads provider response tokens from standard form fields.
  - Enforces token presence when CAPTCHA is configured.

- `src/lib/env.ts`
  - Adds optional paired validation for
    `NEXT_PUBLIC_AUTH_CAPTCHA_PROVIDER` and
    `NEXT_PUBLIC_AUTH_CAPTCHA_SITE_KEY`.

- `src/lib/schemas.ts`
  - Extends registration input with optional `emailRedirectTo` and
    `captchaToken`.

- `scripts/smoke-public-signup.sh`
  - Adds browser smoke coverage for public signup.
  - Verifies the sign-in and sign-up forms are distinct.
  - Accepts either expected post-signup outcome: check-email notice or
    immediate signed-in session.

- `scripts/verify-deployed-alpha.sh`
  - Runs public signup smoke when `SMOKE_SIGNUP_EMAIL` is provided.

- Tests added or updated:
  - `src/app/login/register/route.test.ts`
  - `src/lib/env.test.ts`

- Documentation and placeholders updated:
  - `.env.example`
  - `README.md`
  - `docs/deployment.md`
  - `docs/alpha-operator-runbook.md`
  - `docs/deployed-alpha-verification.md`
  - `docs/public-signup-rollout.md`

## Exact Supabase Settings Required

In the Supabase Dashboard for the target project:

1. Authentication > Providers > Email: enable Email.
2. Authentication > Providers > Email: enable user signup.
3. Authentication > Providers > Email: keep Confirm email enabled for production.
4. Authentication > URL Configuration: set Site URL to the deployed HTTPS app
   origin.
5. Authentication > URL Configuration: add the deployed `/login` URL as an
   allowed redirect URL.
6. Authentication > URL Configuration: add staging or preview origins only when
   they are intended to work with that Supabase project.
7. Authentication > Bot and Abuse Protection, or the current Supabase CAPTCHA
   settings panel: enable the selected CAPTCHA provider.
8. Enter the CAPTCHA secret key in Supabase Dashboard. Do not put that secret in
   this app's env vars.

## Exact Env Vars Required

Required production runtime vars already used by the app:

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

Public signup CAPTCHA vars:

```env
NEXT_PUBLIC_AUTH_CAPTCHA_PROVIDER=hcaptcha
NEXT_PUBLIC_AUTH_CAPTCHA_SITE_KEY=your-public-site-key
```

or:

```env
NEXT_PUBLIC_AUTH_CAPTCHA_PROVIDER=turnstile
NEXT_PUBLIC_AUTH_CAPTCHA_SITE_KEY=your-public-site-key
```

Redirect fallback vars for Render or self-hosted environments:

```env
APP_URL=https://your-public-app-origin
PUBLIC_APP_URL=https://your-public-app-origin
```

Use one redirect fallback only when forwarded headers are unavailable or
unreliable. Never set either fallback to localhost in production.

## Remaining Manual Dashboard Steps

- Enable Email signup in Supabase.
- Keep Confirm email enabled for production.
- Add the deployed app origin and deployed `/login` URL to Supabase Auth URL
  Configuration.
- Enable hCaptcha or Turnstile in Supabase if using CAPTCHA.
- Add the CAPTCHA provider secret in Supabase Dashboard.
- Add the matching public CAPTCHA provider and site-key env vars to the hosting
  platform.
- Confirm Render or the hosting proxy forwards the public host/proto headers. If
  not, set `APP_URL` or `PUBLIC_APP_URL` to the public HTTPS origin.

## Verification Results

Completed during implementation:

- Direct `npm ci`: failed because the active shell is Node.js `v24.14.1` and
  npm `11.11.0`, while the repo requires Node.js `20.19.x` and npm `10.8.x`.
- `npx --yes --package node@20.19.0 --package npm@10.8.2 npm ci`: passed.
- `npx --yes --package node@20.19.0 --package npm@10.8.2 npm run lint`:
  passed.
- `npx --yes --package node@20.19.0 --package npm@10.8.2 npm run typecheck`:
  passed.
- `npx --yes --package node@20.19.0 --package npm@10.8.2 npm run test`:
  passed, 19 files and 73 tests.
- `npx --yes --package node@20.19.0 --package npm@10.8.2 npm run build`:
  passed.
- `bash -n scripts/smoke-public-signup.sh scripts/verify-deployed-alpha.sh scripts/smoke-alpha-trust.sh scripts/smoke-upload-flow.sh`:
  passed.
- Local production-like server:
  `PORT=3320 APP_URL= PUBLIC_APP_URL= SMOKE_BASE_URL= CRON_SECRET=local-worker-secret-1234 NEXT_PUBLIC_ALPHA_FEEDBACK_URL=https://example.com npx --yes --package node@20.19.0 --package npm@10.8.2 npm run start`.
- `SMOKE_BASE_URL=http://127.0.0.1:3320 SMOKE_SIGNUP_EMAIL=<unique-codex-email> SMOKE_SIGNUP_PASSWORD=<temporary-password> npx --yes --package node@20.19.0 --package npm@10.8.2 npm run smoke:public-signup`:
  passed.
- `SMOKE_BASE_URL=http://127.0.0.1:3320 SMOKE_EMAIL=<unique-codex-email> SMOKE_PASSWORD=<temporary-password> SMOKE_PROVISION_USER=1 npx --yes --package node@20.19.0 --package npm@10.8.2 npm run smoke:alpha-trust`:
  passed.
- Post-push deployed verification attempt with `.env.local` sourced:
  `SMOKE_SIGNUP_EMAIL=<unique-codex-email> SMOKE_SIGNUP_PASSWORD=<temporary-password> npx --yes --package node@20.19.0 --package npm@10.8.2 npm run verify:deployed-alpha`.
  The public signup smoke passed against `https://uclone-web.onrender.com`.
  The full deployed verifier then stopped because `/api/internal/jobs` without a
  bearer token returned `404` instead of the expected `401`.

Pending or conditional verification:

- Full deployed verification still needs a deployed worker route that returns
  `401` for missing bearer auth and `200` with the real `CRON_SECRET`.

## Smoke Commands

Public signup only:

```bash
SMOKE_BASE_URL="https://your-real-deployed-alpha-url" \
SMOKE_SIGNUP_EMAIL="signup-smoke@example.com" \
SMOKE_SIGNUP_PASSWORD="temporary-password" \
SMOKE_EXPECT_EMAIL_CONFIRMATION=1 \
npm run smoke:public-signup
```

Full deployed verification with public signup plus a confirmed product-loop
account:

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

If CAPTCHA is enabled, either run the public signup smoke with a test CAPTCHA
configuration or provide a provider-valid token through `SMOKE_CAPTCHA_TOKEN`.

## Abuse Resistance Notes

The public signup path relies on:

- Supabase Auth email/password signup.
- Supabase email confirmation.
- Supabase Auth rate limiting.
- Optional Supabase CAPTCHA validation.
- A lightweight honeypot field that rejects obvious automated form posts before
  calling Supabase.
- No service-role public fallback and no anonymous route that creates confirmed
  users.

Do not broaden public signup by adding admin user creation, disabling email
confirmation in production, or bypassing CAPTCHA failures.
