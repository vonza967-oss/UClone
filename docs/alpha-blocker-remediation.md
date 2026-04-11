# Alpha Blocker Remediation

Updated: 2026-04-10

## Scope Completed

This pass addressed the highest-priority alpha blockers called out in the release-readiness audit:

1. broken server-side upload validation
2. service-role storage writes in normal user flows
3. non-transactional approve / merge / profile writes on the real Supabase path
4. missing or inconsistent `CRON_SECRET` worker configuration

## What Changed

### Upload validation

- Server-side upload validation is now strict for:
  - file size
  - allowed extension
  - MIME compatibility for the allowed extension
  - UTF-8 / text-like content
  - valid JSON content for `.json` uploads
- Unsupported files are rejected before any storage write is attempted.
- The upload route now cleans up the just-written storage object if a later database step fails.

Relevant files:

- [src/lib/guardrails.ts](/Users/matepetki/Documents/UCLONE/src/lib/guardrails.ts)
- [src/lib/uploads.ts](/Users/matepetki/Documents/UCLONE/src/lib/uploads.ts)
- [src/app/app/entries/upload/route.ts](/Users/matepetki/Documents/UCLONE/src/app/app/entries/upload/route.ts)

### Service-role usage

- Normal end-user uploads no longer write through the service-role storage client.
- User uploads now rely on the signed-in Supabase storage session plus bucket policies.
- Allowed service-role use cases were narrowed and documented:
  - extraction worker processing
  - embedding job processing
  - local seeding / operator maintenance
  - explicit cleanup/reset flows

Relevant files:

- [src/lib/uploads.ts](/Users/matepetki/Documents/UCLONE/src/lib/uploads.ts)
- [docs/backend-architecture.md](/Users/matepetki/Documents/UCLONE/docs/backend-architecture.md)
- [docs/deployment.md](/Users/matepetki/Documents/UCLONE/docs/deployment.md)

### Transactionality and consistency

- The real Supabase runtime path now uses Postgres RPC functions for:
  - candidate approval
  - candidate merge into approved memory
  - latest profile snapshot creation
- These RPCs execute as single database transactions and add uniqueness guardrails for:
  - one approved memory per candidate
  - one latest profile snapshot per user
- The local test adapter was aligned with the same retry/consistency behavior.

Relevant files:

- [supabase/migrations/20260410230000_alpha_blocker_atomic_review_and_profile.sql](/Users/matepetki/Documents/UCLONE/supabase/migrations/20260410230000_alpha_blocker_atomic_review_and_profile.sql)
- [src/lib/data-supabase.ts](/Users/matepetki/Documents/UCLONE/src/lib/data-supabase.ts)
- [src/lib/data.ts](/Users/matepetki/Documents/UCLONE/src/lib/data.ts)
- [docs/hosted-supabase-bootstrap.sql](/Users/matepetki/Documents/UCLONE/docs/hosted-supabase-bootstrap.sql)

### Worker configuration

- `CRON_SECRET` is now present in [.env.example](/Users/matepetki/Documents/UCLONE/.env.example).
- Environment validation now requires `CRON_SECRET` in production and rejects too-short values.
- Node startup now validates the server env so misconfigured deployments fail early.
- The worker route now:
  - returns `503` for invalid worker configuration
  - keeps local non-production manual access when `CRON_SECRET` is unset
  - logs structured start, success, and failure metadata including a worker run id

Relevant files:

- [src/lib/env.ts](/Users/matepetki/Documents/UCLONE/src/lib/env.ts)
- [src/instrumentation.ts](/Users/matepetki/Documents/UCLONE/src/instrumentation.ts)
- [src/app/api/internal/jobs/route.ts](/Users/matepetki/Documents/UCLONE/src/app/api/internal/jobs/route.ts)

## Test Coverage Added or Updated

- Upload validation edge cases
- Upload path proof that invalid files fail before storage writes
- Upload path proof that the user client is used instead of the admin client
- Production `CRON_SECRET` validation
- Worker route safe-failure behavior
- Approve / merge retry behavior
- Stable profile snapshot reuse when nothing changed

Relevant files:

- [src/lib/guardrails.test.ts](/Users/matepetki/Documents/UCLONE/src/lib/guardrails.test.ts)
- [src/lib/uploads.test.ts](/Users/matepetki/Documents/UCLONE/src/lib/uploads.test.ts)
- [src/lib/env.test.ts](/Users/matepetki/Documents/UCLONE/src/lib/env.test.ts)
- [src/app/api/internal/jobs/route.test.ts](/Users/matepetki/Documents/UCLONE/src/app/api/internal/jobs/route.test.ts)
- [src/lib/data-actions.test.ts](/Users/matepetki/Documents/UCLONE/src/lib/data-actions.test.ts)

## Remaining Gaps

- This pass did not add live Supabase browser or integration smoke coverage. The repo still relies on unit tests plus the PGlite adapter for most automated verification.
- The public registration flow still deserves a separate hardening pass because it uses privileged auth behavior outside the scope of this milestone.
