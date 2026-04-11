# Alpha Launch Gate Report

Date: 2026-04-11

## Verdict

UClone is ready for a small 3-5 person private alpha after the operator sets the real `NEXT_PUBLIC_ALPHA_FEEDBACK_URL` in the hosting environment and provisions tester accounts as described in `docs/alpha-operator-runbook.md`.

This gate did not add new product features. It tightened launch operations, toolchain determinism, dependency posture, onboarding, feedback capture requirements, and launch verification.

## What Changed

- Added concrete toolchain pins and enforcement:
  - `.nvmrc`
  - `.node-version`
  - `.npmrc` with `engine-strict=true`
  - Volta metadata in `package.json`
  - `npm run toolchain:check`
- Updated CI to pin npm `10.8.2` and run the toolchain check before dependency/test jobs.
- Made `npm run deps:check` verify:
  - Node.js `20.19.x`
  - npm `10.8.x`
  - lockfile regeneration without changes
  - clean `npm ci`
  - `npm audit --audit-level=moderate`
- Fixed the moderate npm audit advisory from `drizzle-kit` -> `@esbuild-kit/esm-loader` -> `@esbuild-kit/core-utils` -> `esbuild <=0.24.2` by overriding only the nested `@esbuild-kit/core-utils` `esbuild` copy to `0.25.12`.
- Made production alpha onboarding invite-only:
  - production login no longer presents public registration as the normal path
  - production `/login/register` submissions are rejected with an invite-only message
  - local development still keeps registration available
- Required real alpha feedback capture through `NEXT_PUBLIC_ALPHA_FEEDBACK_URL`:
  - production runtime validation fails if it is missing
  - hosted verification checks that it is configured
  - alpha smoke verifies the authenticated app shell links to an external feedback URL
  - `/app/feedback` now states clearly that it is not persisted feedback capture
- Added `docs/alpha-operator-runbook.md`.
- Updated README, alpha test plan, launch checklist, and tester feedback template for invite-only onboarding and mandatory feedback capture.

## Dependency Risk Decision

Decision: fixed, not accepted.

Advisory:

- Package path: `drizzle-kit` -> `@esbuild-kit/esm-loader` -> `@esbuild-kit/core-utils` -> `esbuild`
- Advisory: `GHSA-67mh-4wv8-2f99`
- Severity: moderate
- Scope: dev-only migration/codegen dependency

Resolution:

- `package.json` now overrides the nested `@esbuild-kit/core-utils` `esbuild` dependency to `0.25.12`.
- `package-lock.json` no longer resolves the vulnerable nested `esbuild@0.18.20` package.
- `npm audit --audit-level=moderate` reports `found 0 vulnerabilities`.

Follow-up owner:

- Operator/maintainer should remove the override when `drizzle-kit` drops the deprecated `@esbuild-kit/esm-loader` path upstream.

## Onboarding Decision

Decision: invite-only / pre-provisioned tester accounts.

Rationale:

- Public signup depends on external email behavior and Supabase email limits.
- A 3-5 person alpha does not need open public signup.
- Pre-provisioned accounts reduce session-day auth ambiguity and make tester access explicit.

Operator path:

- Use Supabase Auth to create one confirmed tester account per tester.
- Send credentials through a private channel.
- Do not ask testers to self-register.

## Feedback Decision

Decision: require `NEXT_PUBLIC_ALPHA_FEEDBACK_URL`.

Rationale:

- A copy-ready note template is not feedback capture.
- Adding persisted in-app feedback would be product surface area.
- A required external form is the smallest alpha-safe path.

The repository cannot prove the contents of an external form. Before inviting testers, the operator must open the deployed app, click `Alpha feedback`, and verify it lands on the real feedback form.

## Verification

Pinned toolchain used for verification:

- Node.js `v20.19.0`
- npm `10.8.2`

Local checks:

| Command | Result |
|---|---:|
| `npm run toolchain:check` | Pass |
| `npm ci` | Pass |
| `npm run deps:check` | Pass; includes lockfile regeneration, clean install, and `npm audit --audit-level=moderate` with 0 vulnerabilities |
| `npm run lint` | Pass |
| `npm run typecheck` | Pass |
| `npm run test` | Pass; 16 files and 61 tests passed |
| `npm run test:evaluation` | Pass; 1 file and 4 tests passed |
| `npm run build` | Pass; Next.js 16.2.3 production build completed |

Hosted/deployed checks:

| Check | Result |
|---|---:|
| `npm run verify:hosted-supabase` with explicit `CRON_SECRET` and `NEXT_PUBLIC_ALPHA_FEEDBACK_URL` | Pass |
| Hosted verifier table/RPC/storage artifact checks | Pass |
| Hosted service-role visibility checks | Pass |
| Hosted authenticated insert/upload/RPC checks | Pass |
| Hosted two-user cross-account select/update/delete/storage/RPC denial checks | Pass |

Production-like browser and worker proof:

| Check | Result |
|---|---:|
| `next start` on `http://127.0.0.1:3320` with `CRON_SECRET` and `NEXT_PUBLIC_ALPHA_FEEDBACK_URL` | Pass |
| Worker route without bearer | Pass; `401` |
| Worker route with wrong bearer | Pass; `401` |
| Worker route with correct bearer | Pass; `200` with `runId` |
| `npm run smoke:alpha-trust` against production-like local server | Pass |
| `npm run smoke:core-loop` against production-like local server | Pass |
| `npm run smoke:upload-flow` against production-like local server | Pass |

## Proof Boundary

Local proof:

- Toolchain, install, dependency hygiene, lint, typecheck, tests, evaluation fixtures, build, worker route behavior, and browser smoke were run locally on the pinned toolchain.
- Browser smoke used a production build served locally with hosted-backed environment values.

Hosted proof:

- `verify:hosted-supabase` ran against the configured hosted Supabase project and proved schema artifacts, required storage, authenticated writes, RPC reachability, and cross-account isolation.

Not proven from this repo alone:

- A specific deployed Vercel URL was not provided in this task, so browser smoke was not run against a public deployment URL.
- The actual external feedback form contents cannot be verified by the repository. The runtime and verifier require a feedback URL; the operator must confirm the deployed URL opens the real capture form before inviting testers.

## Remaining Alpha Operating Rules

- Keep the alpha to 3-5 invited testers.
- Do not enable public signup as the normal alpha route.
- Do not invite testers until the deployed app uses the verified SHA.
- Do not invite testers until `NEXT_PUBLIC_ALPHA_FEEDBACK_URL` points to the real feedback form.
- Keep the worker cron active with `CRON_SECRET`.
- Stop the alpha if sign-in, source entry, upload, extraction, review, profile source links, or feedback submission fails.
