# UClone Remediation Plan

Date: 2026-04-11

## Immediate blockers

- Remove or lock down the public signup admin fallback in `src/lib/auth/auth.ts`. Public registration should not call service-role `admin.createUser` with `email_confirm: true`.
- Sanitize user-facing error messages in review/profile/global/worker paths. Internal Supabase/RPC/OpenAI messages should be logged server-side, not shown to testers.
- Fix the local toolchain/dependency gate. The repo requires Node `20.19.x` and npm `10.8.x`, but the audited shell used Node `24.14.1` and npm `11.11.0`; `npm run deps:check` failed.
- Resolve or formally accept the `npm audit` moderate advisory from `drizzle-kit` -> `@esbuild-kit/esm-loader` -> vulnerable `esbuild`.
- Add evidence for the unverified product-critical flows: approve, edit, reject, merge, approved-only profile generation, profile source links, sign out, and cross-account denial.
- Make feedback capture real for alpha. Either require `NEXT_PUBLIC_ALPHA_FEEDBACK_URL` to point at a real form or persist feedback in the app.
- Keep hosted Supabase setup repeatable. The linked hosted project is aligned today, but direct hosted push of the local-stack migration previously failed; the hosted-safe bootstrap path must remain synchronized and operator-proof.

## Next 3 milestones

### 1. Alpha trust gate

Reason: before any real testers enter personal data, the app needs proof that auth, access control, review/profile provenance, and error handling are trustworthy.

Success criteria:

- Public signup has no anonymous-reachable service-role fallback.
- Review/profile/global/worker errors display safe stable messages and log detailed run ids server-side.
- A two-user hosted verification creates User A and User B, proves User A cannot read/write/delete User B rows or storage objects, and proves RPCs enforce ownership.
- Browser smoke covers registration/sign-in/sign-out, raw text, paste mode, valid upload, invalid upload, automatic extraction, approve, edit, reject, merge, profile approved-only behavior, and profile source links.
- All checks pass on the pinned Node/npm toolchain.

### 2. Hosted operations gate

Reason: UClone has already had local-vs-hosted drift. The launch path needs a repeatable hosted setup and release verification story.

Success criteria:

- Hosted-safe schema/RLS/storage/RPC reconciliation is a first-class script or documented single path, not a scattered manual memory.
- `verify:hosted-supabase` covers real approve/merge semantics, not only function reachability.
- Release checklist requires authorized worker execution and pending-job drain verification.
- `CRON_SECRET`, cron schedule, feedback URL, OpenAI model/provider, and Supabase project ref are documented without secret values.
- Old readiness docs are marked historical or superseded.

### 3. Reliability and recovery gate

Reason: the app can still leave partial state in extraction/upload/embedding paths, and alpha testers will hit retries and failures.

Success criteria:

- Upload metadata + raw-entry persistence is transactional or has complete compensation cleanup.
- Extraction finalization is transactional or has a repairable state machine with clear UI recovery.
- Embedding job claiming is status-conditioned or RPC-based to avoid duplicate processing under overlapping workers.
- Pending/failed job states are visible and actionable without exposing internals.
- Prompt-injection and large-input fixtures exist for extraction.

## Ready-to-paste Codex prompt

Read `AGENTS.md`, `docs/full-sweep-audit.md`, and `docs/full-sweep-remediation-plan.md` first.

Implement the Alpha trust gate only. Do not add new product features or broad refactors.

Scope:

- Remove or lock down the public signup service-role fallback in `src/lib/auth/auth.ts` so anonymous registration can no longer create `email_confirm: true` users via `admin.auth.admin.createUser`.
- Replace raw user-facing error messages in review/profile/global/worker paths with safe stable messages while preserving detailed server-side logs.
- Add a hosted verification path that creates two temporary users and proves cross-account denial for tables, storage objects, and ownership-enforcing RPC/update/delete paths.
- Extend the browser smoke coverage to prove sign-out, paste-mode save, candidate approve, candidate edit, candidate reject, candidate merge, approved-only profile generation, and profile source links.
- Keep changes minimal and focused. Do not change visual design unless required by the tests.

Verification required:

- `npm ci`
- `npm run deps:check`
- `npm run lint`
- `npm run typecheck`
- `npm run test`
- `npm run test:evaluation`
- `npm run build`
- `npm run verify:hosted-supabase`
- the extended browser smoke against a production-like local server
- an authorized worker check against the same production-like server

If a required credential is missing, stop only that specific check and report the exact missing variable name. Document every changed file and every command result.
