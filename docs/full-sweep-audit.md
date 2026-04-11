# UClone Full-Sweep Audit

Date: 2026-04-11

Tiny non-functional changes made during this audit: this report and `docs/full-sweep-remediation-plan.md` were added. No application code, configuration, migrations, package files, or tests were changed.

Hosted verification mutations: `npm run verify:hosted-supabase` created and deleted its own temporary Supabase auth user and upload object. Browser smoke created `codex-full-sweep-1775906465@example.com`; that auth user was deleted after the run. The authorized worker check processed 4 embedding jobs.

## Executive summary

Top-line verdict: UClone is now a real, testable alpha prototype for the core loop up through automatic candidate generation, but it is not ready for unsupervised private alpha testers without a short security and verification hardening pass.

Biggest strengths:

- The current product shape matches the V1 intent better than older audits: write/paste/upload create source records, extraction starts automatically, review distinguishes candidates from approved memory, and the profile page states it uses approved memory only.
- Runtime app traffic is on the Supabase/RLS path, not the old local-only Drizzle path. `src/lib/db/runtime.ts:1` makes Supabase the default outside tests, and `src/lib/supabase/user.ts:9` constructs user-scoped clients from the current session.
- OpenAI extraction uses the Responses API with structured output: `src/lib/openai/service.ts:65` calls `responses.parse`, `store: false` is set at `src/lib/openai/service.ts:68`, and section schemas are used.
- Verification results are much better than earlier readiness docs: lint, typecheck, unit tests, evaluation tests, build, hosted Supabase verification, upload smoke, core-loop smoke, and authorized worker execution all passed.

Biggest blockers:

- Public registration still contains an anonymous-reachable service-role fallback that creates `email_confirm: true` users after Supabase email rate limiting. See `src/lib/auth/auth.ts:150`.
- The actual local toolchain is Node `v24.14.1` / npm `11.11.0`, while the repo requires Node `20.19.x` / npm `10.8.x` in `package.json:5`. `npm run deps:check` fails under the available toolchain.
- `npm audit --audit-level=moderate` fails because `drizzle-kit` pulls a vulnerable old `esbuild` chain.
- The hosted schema is currently aligned, but the durable setup path is still split between hosted-safe bootstrap SQL and local-stack migrations that cannot be pushed directly to hosted Supabase.
- The current browser smoke proves source save/upload/extraction/candidate visibility, but it does not prove approve, edit, reject, merge, profile provenance, sign-out, or cross-account isolation.

Does the app actually behave like its intended product? Mostly for the first half of the product promise, and partially for the second half. A tester can register, add text/uploaded source material, see automatic extraction complete, and see reviewable candidates. The review/profile code implements the intended model, but the full review-to-profile provenance loop is not currently covered by a live smoke check, so it remains not-ready by this audit's evidence standard.

## Intended product vs actual product

Intended product right now:

- UClone Core is a controlled memory and profile system, not a chat app and not an autonomous assistant.
- Users provide personal source material by writing, pasting, or uploading supported files.
- Source material is organized into stable sections: `identity`, `values`, `communication`, `preferences`, `goals`, `people`, `work-study`, `timeline`, and `vault` in `src/lib/constants.ts:3`.
- The system extracts schema-valid memory candidates with evidence and confidence.
- Users review candidates before anything becomes durable memory.
- Users can approve, edit, reject, or merge candidates.
- Approved durable memories are editable and deletable.
- The profile is generated from approved memory only and keeps provenance back to sources.

Actual product observed:

- The implemented UI and routes broadly match that contract. Entries, review, and profile are the main shell routes in `src/lib/constants.ts:55`.
- Write/paste and upload now use in-app mutation fetches instead of forced full-page success redirects. Evidence: `src/components/entries-mutation-forms.tsx:79`.
- Text save and upload both call `queueAutomaticExtractionForSection` after source creation. Evidence: `src/app/app/entries/text/route.ts:54` and `src/app/app/entries/upload/route.ts:98`.
- Automatic extraction uses `after()` plus the worker path. Evidence: `src/lib/extraction/auto.ts:19`.
- Review displays source evidence, confidence rationale, conflict checks, similarity checks, approve/edit/merge controls, and reject. Evidence: `src/app/app/review/page.tsx:540`.
- Profile displays approved-source evidence links and says it is generated from approved memory only. Evidence: `src/app/app/profile/page.tsx:260` and `src/app/app/profile/page.tsx:369`.
- Feedback capture is weaker than the alpha docs imply: without `NEXT_PUBLIC_ALPHA_FEEDBACK_URL`, `/app/feedback` is a copy-ready note page, not a persisted capture flow. Evidence: `src/components/app-shell.tsx:15` and `src/app/app/feedback/page.tsx:30`.

Exact promise the app is making today:

> Sign in, add source material, let UClone extract reviewable candidates automatically, approve only what you trust, then inspect a profile built only from approved memory with source evidence attached.

That promise is now plausible, but not fully proven by current automated verification.

## Verification results

Environment observed:

- Current shell: Node `v24.14.1`, npm `11.11.0`.
- Repo requirement: Node `20.19.x`, npm `10.8.x` in `package.json:5`.
- `nvm use` could not run because `nvm` is not installed in the shell.
- `.env` and `.env.local` exist locally and are ignored. `.env.local` contains Supabase/OpenAI/GitHub-related keys, but no `CRON_SECRET`, `OPENAI_MODEL`, `EXTRACTION_PROVIDER`, or `DATABASE_URL`. Values were not printed.
- `next build` loaded `.env.local` and `.env`.

Commands run:

| Command | Result | Important output / evidence |
|---|---:|---|
| `node --version` | Pass | `v24.14.1`, mismatched with repo engine. |
| `npm --version` | Pass | `11.11.0`, mismatched with repo engine. |
| `nvm use && node --version && npm --version` | Fail | `zsh:1: command not found: nvm`. |
| `npm ci` | Pass with warnings | Installed 531 packages, but emitted `EBADENGINE` because current Node/npm do not satisfy `node: 20.19.x`, `npm: 10.8.x`; reported 4 moderate vulnerabilities. |
| `npm run deps:check` | Fail | Reported `package-lock.json is stale`; under npm 11 the generated lockfile drops a nested `vitest/node_modules/@esbuild/*` optional-dependency block. |
| `npm run ci:repo` | Pass | `.env.local` ignored, no tracked environment files, likely secret scan passed. |
| `npm audit --audit-level=moderate` | Fail | 4 moderate vulnerabilities through `drizzle-kit` -> `@esbuild-kit/esm-loader` -> vulnerable `esbuild <=0.24.2`; fix requires breaking `drizzle-kit` change. |
| `npm run lint` | Pass | ESLint completed. |
| `npm run typecheck` | Pass | `tsc --noEmit` completed. |
| `npm run test` | Pass | 16 test files, 58 tests passed. |
| `npm run test:evaluation` | Pass | 1 file, 4 evaluation tests passed. |
| `npm run build` | Pass | Next.js 16.2.3 production build completed; 27 static pages generated. |
| `PORT=3310 npm run start` without `CRON_SECRET` | Fail as intended | Startup reached ready state then instrumentation reported `CRON_SECRET is required in production to protect the internal worker route.` Process had to be killed. |
| `PORT=3311 CRON_SECRET=local-worker-secret-1234 npm run start` | Pass | Production server served on `http://localhost:3311`. |
| `curl /` on production server | Pass | 307 redirect to `/login`. |
| `curl /app` on production server | Pass | 307 redirect to `/login`. |
| `curl /api/internal/jobs` without bearer | Pass | 401 JSON `Unauthorized`. |
| `curl /api/internal/jobs` with wrong bearer | Pass | 401 JSON `Unauthorized`. |
| `curl /login` | Pass | 200 HTML login page. |
| `npm run supabase:status` | Unverified / environment fail | Failed because Docker daemon is not running: `Cannot connect to the Docker daemon`. |
| `set -a; source .env.local; npx supabase migration list --linked` | Pass | Local and remote migration versions match through `20260411085000`. |
| `npm run verify:hosted-supabase` | Pass | Required tables, RPCs, policies, storage bucket, authenticated inserts, storage upload, and profile snapshot RPC passed. Approve/merge RPCs were only checked for reachability. |
| `SMOKE_REGISTER=1 npm run smoke:upload-flow` against `http://127.0.0.1:3311` | Pass | Browser smoke registered a throwaway user, saved raw text, rejected invalid upload, uploaded Markdown, saw automatic extraction, saw review candidates, and saw completed extraction status. |
| `npm run smoke:core-loop` against `http://127.0.0.1:3311` | Pass | Browser smoke proved anonymous `/app` redirect, sign-in, app chrome, and main route markers. |
| Authorized `curl /api/internal/jobs` with temp `CRON_SECRET` | Pass | Returned 200 JSON; processed 0 extraction jobs and 4 embedding jobs. |
| Smoke cleanup script | Pass | Deleted the throwaway Supabase auth user `codex-full-sweep-1775906465@example.com`. |

Checks not run:

- `npm run ci` was not run as a single aggregate because its components were run individually: lint, typecheck, test, and build all passed.
- `npm run db:migrate`, `npm run db:migrate:local`, `npm run db:reset:local`, and `npm run db:seed` were not run because they are mutating local database operations and local Supabase is unavailable without Docker.
- Hosted destructive reset paths were not exercised.
- Manual dashboard/Vercel cron configuration could not be fully verified from the repository alone.

## Flow-by-flow status

### 1. Sign up

Status: partially working.

Evidence:

- Browser smoke registered a throwaway account successfully with `SMOKE_REGISTER=1`.
- Public registration has a high-risk fallback that uses the service role to create an already-confirmed user when email rate limiting occurs. Evidence: `src/lib/auth/auth.ts:150`.

Risk: the user-facing signup path works, but the fallback violates least privilege and can bypass normal email confirmation semantics.

### 2. Sign in

Status: working.

Evidence:

- `smoke:core-loop` signed in the throwaway user and verified app chrome.
- `signInUser` syncs the public user row after Supabase auth sign-in at `src/lib/auth/auth.ts:308`.

Fragility: sign-in depends on public user-row sync. If the DB write fails, auth can succeed but app login fails.

### 3. Sign out

Status: unverified.

Evidence:

- The app shell exposes a POST logout form at `src/components/app-shell.tsx:59`.
- No current smoke or command verified session invalidation and post-logout protected-route behavior.

### 4. Protected routes

Status: working for anonymous access, partially verified for signed-in access.

Evidence:

- `src/proxy.ts:8` redirects unauthenticated `/app/*` to `/login`.
- `curl /app` returned 307 to `/login`.
- `smoke:core-loop` verified anonymous `/app` redirects and authenticated `/app`, `/app/entries`, `/app/review`, and `/app/profile` load.

### 5. App shell/navigation

Status: working.

Evidence:

- Main navigation is `Overview`, `Entries`, `Review`, `Profile` in `src/lib/constants.ts:55`.
- `smoke:core-loop` visited the key app routes and found expected markers.

### 6. Section navigation

Status: partially working.

Evidence:

- Required sections are stable in `src/lib/constants.ts:3`.
- Upload smoke interacted with the `values` section and verified entries remained visible in the section.

Unverified: all nine sections were not browser-tested in this audit.

### 7. Save raw text entry

Status: working.

Evidence:

- Text route creates a raw entry at `src/app/app/entries/text/route.ts:38`.
- In-app mutation keeps the user inside `/app/entries`, avoiding the old full-page notice redirect. Evidence: `src/components/entries-mutation-forms.tsx:79`.
- Upload smoke verified a raw values entry appears and extraction status appears.

### 8. Save pasted entry

Status: partially working.

Evidence:

- The write/paste form uses the same route and includes `inputMethod` with options `write` and `paste` at `src/components/entries-mutation-forms.tsx:184`.
- The route parses and persists `inputMethod` at `src/app/app/entries/text/route.ts:31`.

Unverified: the smoke used the default write mode, not paste mode.

### 9. Upload supported file

Status: working for supported text-like files.

Evidence:

- Supported upload types are `.txt`, `.md`, `.markdown`, `.csv`, `.json` in `src/lib/guardrails.ts:12`.
- Uploads use a user-session Supabase client, not the admin client, at `src/lib/uploads.ts:52`.
- Upload smoke uploaded a valid Markdown file and saw it appear.

### 10. Reject invalid upload

Status: working.

Evidence:

- Content validation rejects null bytes, ASCII control bytes, invalid UTF-8, and invalid JSON at `src/lib/guardrails.ts:118`.
- Upload smoke submitted an `.exe` with fake binary content and saw the expected invalid-upload message without leaving `/app/entries`.

### 11. Automatic extraction after save/upload

Status: working, with operational fragility.

Evidence:

- Text save and upload both queue automatic extraction after source creation. Evidence: `src/app/app/entries/text/route.ts:54` and `src/app/app/entries/upload/route.ts:98`.
- `queueAutomaticExtractionForSection` schedules `processPendingExtractionJobs()` via `after()` at `src/lib/extraction/auto.ts:19`.
- Upload smoke verified text save and upload both report extraction started automatically and that candidates reached review.

Fragility: `after()` is a best-effort application lifecycle hook, so cron remains required as a safety net.

### 12. Extraction status visibility

Status: working.

Evidence:

- Browser smoke checked that `Latest extraction job` remained visible and reached `completed`.

### 13. Worker processing / pending job resolution

Status: partially working.

Evidence:

- `/api/internal/jobs` rejects missing and wrong bearer secrets.
- Authorized worker call returned 200 and processed 4 embedding jobs.
- The route processes extraction first, then embeddings at `src/app/api/internal/jobs/route.ts:74`.

Fragility:

- Worker failures return raw error messages in JSON at `src/app/api/internal/jobs/route.ts:102`.
- Extraction completion is not transactional across candidate insert, embedding enqueue, raw-entry update, and job finalization. Evidence: `src/lib/data-supabase-worker.ts:331`, `src/lib/data-supabase-worker.ts:377`, and `src/lib/data-supabase-worker.ts:396`.

### 14. Candidate generation

Status: working for smoke-level evidence.

Evidence:

- Upload smoke reached review and found values candidates.
- OpenAI extraction uses structured schemas at `src/lib/extraction/openai.ts:38`.

Unverified: candidate quality was not manually evaluated during this audit, and the smoke only checks that candidates exist.

### 15. Approve candidate

Status: partially working.

Evidence:

- Code uses RPC `uclone_approve_candidate` from `src/lib/data-supabase.ts:958`.
- Hosted verifier confirmed the RPC is reachable but used a random candidate id and accepted `Candidate not found` as success for reachability.

Unverified: no current browser smoke approved a real candidate and verified durable memory creation.

### 16. Edit candidate

Status: partially working.

Evidence:

- `updatePendingCandidate` checks ownership and pending status before update at `src/lib/data-supabase.ts:1011`.

Unverified: no current browser smoke edited a candidate.

### 17. Reject candidate

Status: partially working.

Evidence:

- Review UI exposes `Reject candidate` at `src/app/app/review/page.tsx:728`.
- Route handler calls `rejectCandidate` at `src/app/app/review/reject/route.ts:18`.

Unverified: no current browser smoke rejected a candidate.

### 18. Merge candidate

Status: partially working.

Evidence:

- Merge uses RPC `uclone_merge_candidate_into_memory` at `src/lib/data-supabase.ts:1080`.
- Hosted verifier confirms function reachability, not a successful real merge.

Unverified: no current browser smoke set up an approved memory and merged a real candidate into it.

### 19. Profile generation from approved memories only

Status: partially working.

Evidence:

- Profile page states pending candidates never appear at `src/app/app/profile/page.tsx:369`.
- `getOrCreateLatestProfileSnapshot` builds input from `listApprovedMemories(userId)` at `src/lib/data-supabase.ts:1254`.

Unverified: current smoke did not approve a candidate and then prove the profile excludes pending candidates.

### 20. Evidence/source links from profile to raw entries

Status: partially working.

Evidence:

- Profile renders approved evidence links to `/app/entries#entry-*` at `src/app/app/profile/page.tsx:270` and `src/app/app/profile/page.tsx:293`.

Unverified: current smoke did not click profile source links after approval.

### 21. Feedback capture path

Status: partially working / misleading.

Evidence:

- If `NEXT_PUBLIC_ALPHA_FEEDBACK_URL` is configured, the shell links externally. If not, it links to `/app/feedback` at `src/components/app-shell.tsx:15`.
- The fallback page provides prompts and a copy-ready template, but no persisted form submission. Evidence: `src/app/app/feedback/page.tsx:30`.

Risk: docs and alpha checklist imply a feedback capture path; in this environment it is not an actual capture system unless an external URL is configured.

### 22. Cross-account isolation

Status: unverified.

Evidence:

- RLS-style user clients are used for app traffic. Evidence: `src/lib/supabase/user.ts:9`.
- Hosted verifier confirms authenticated self-select/insert for one temp user.

Missing evidence: no current test attempts User A reading/writing User B rows or storage objects and expecting denial.

### 23. Failure and recovery states

Status: partially working.

Evidence:

- Entry routes return scoped notices when extraction cannot queue. Evidence: `src/app/app/entries/text/route.ts:73`.
- Worker route has failed status handling.
- Review/profile routes redirect with error notices.

Risks:

- Several routes surface raw `Error.message` directly, for example `src/app/app/review/approve/route.ts:44`, `src/app/app/profile/delete-memory/route.ts:27`, and global `src/app/error.tsx:20`.
- Extraction and upload flows contain non-transactional multi-step writes.

## Supabase / hosted environment findings

Confirmed:

- Linked project migration versions match local through `20260411085000`.
- Hosted verifier passed for required tables, policies, storage bucket, authenticated storage upload, raw entry insert, extraction job insert, and profile snapshot RPC.
- User-facing Supabase access uses anon key plus current session token: `src/lib/supabase/user.ts:39`.
- Service role is still used for admin and background work. Evidence: `src/lib/supabase/admin.ts:9`.

Issues and drift risks:

- The first canonical migration includes local-stack objects such as `create table if not exists auth.users`, and direct hosted push previously failed with `permission denied for schema auth`. Evidence: `docs/hosted-fix-report.md:55`.
- Hosted setup relies on `docs/hosted-supabase-bootstrap.sql` and migration repair history. That is workable, but fragile unless the hosted-safe bootstrap remains synchronized with migrations.
- `docs/hosted-supabase-reconciliation.md` documents broad grants including `grant all on all tables in schema public to anon, authenticated, service_role` at `docs/hosted-supabase-reconciliation.md:108`. RLS should limit row access, but this is still broader than least privilege.
- Local Supabase could not be checked because Docker was unavailable.
- Local Supabase config allows storage up to `50MiB` while app upload guardrails cap at 5 MB. Evidence: `supabase/config.toml:109` and `src/lib/guardrails.ts:3`.
- Local Supabase config minimum password length is 6, while app registration schema is stricter. Evidence: `supabase/config.toml:174`.

Manual setup dependencies:

- Hosted cron requires a production `CRON_SECRET`.
- Feedback capture requires `NEXT_PUBLIC_ALPHA_FEEDBACK_URL` if the team wants actual feedback collection.
- Hosted Supabase reconciliation still has a manual/bootstrap component.

## Node / npm / CI / GitHub findings

Confirmed:

- `package.json` pins package manager and engines at `package.json:5`.
- GitHub Actions pins Node `20.19.x` in dependency, evaluation, and CI jobs. Evidence: `.github/workflows/ci.yml:40`, `.github/workflows/ci.yml:64`, and `.github/workflows/ci.yml:96`.
- CI runs repo-integrity, dependency-integrity, evaluation fixtures, lint, typecheck, unit tests, and build.

Issues:

- The local shell is not on the pinned toolchain, and there is no usable `nvm` command.
- `npm run deps:check` fails under the local npm 11 toolchain. This is either a real lockfile fragility or a toolchain mismatch that will keep recurring for contributors who do not exactly match npm 10.8.x.
- `npm audit --audit-level=moderate` fails due the `drizzle-kit` / `@esbuild-kit` chain.
- CI does not install/pin npm `10.8.x`; `actions/setup-node` pins Node but leaves npm to the Node distribution unless Corepack/npm is explicitly managed.
- CI does not run hosted Supabase verification or browser smoke. That is understandable for PRs with secrets, but it means CI green does not prove alpha readiness.
- The smoke scripts depend on `npx --package @playwright/cli`, not a repo-pinned browser test dependency. Evidence: `scripts/smoke-upload-flow.sh:23`.

## Security / privacy findings

### Public signup can create auto-confirmed users through service role

- Severity: high
- Confidence: high
- Affected area: auth / registration
- Why it matters: anonymous public registration can invoke service-role `admin.createUser` with `email_confirm: true` after an email rate-limit condition.
- How it can fail: a production public signup endpoint may bypass normal email-confirmation behavior, create accounts in a path not covered by normal signup controls, and expand blast radius of a public route.
- Files/modules involved: `src/lib/auth/auth.ts:150`.
- Recommended fix direction: remove this fallback from public registration. If needed for alpha, move it behind an invite/admin-only path with explicit operator authentication and tests proving anonymous users cannot reach it.

### Raw internal errors can reach users

- Severity: medium
- Confidence: high
- Affected area: review/profile/global error handling/worker
- Why it matters: Supabase/RPC/OpenAI/internal messages can leak implementation details and create confusing tester UX.
- How it can fail: a database/RPC failure can be redirected into the URL notice or rendered in the global error page.
- Files/modules involved: `src/app/error.tsx:20`, `src/app/app/review/approve/route.ts:44`, `src/app/app/review/edit/route.ts:39`, `src/app/app/review/reject/route.ts:27`, `src/app/app/profile/delete-memory/route.ts:27`, `src/app/api/internal/jobs/route.ts:102`.
- Recommended fix direction: map internal errors through stable user-facing messages and log details server-side with run ids.

### Cross-account denial is not actively tested

- Severity: high
- Confidence: medium
- Affected area: RLS, storage policies, RPCs
- Why it matters: UClone stores personal source material and profile memory; cross-account isolation is a release gate.
- How it can fail: a grant/policy/RPC definer mistake can expose another user's sources, candidates, memory, profile snapshots, or storage objects.
- Files/modules involved: `docs/hosted-supabase-bootstrap.sql`, `scripts/verify-hosted-supabase.ts:289`, `src/lib/supabase/user.ts:9`.
- Recommended fix direction: add a hosted verifier mode or integration test that creates two temp users and proves negative access for tables, storage, approve, merge, update, delete, and profile snapshot RPCs.

### Service-role usage is still present in sensitive background paths

- Severity: medium
- Confidence: high
- Affected area: worker, embeddings, signup fallback
- Why it matters: service-role use is expected for background jobs, but any bug in user filtering becomes an RLS bypass.
- How it can fail: a background job query missing a `user_id` predicate can process or expose another user's data.
- Files/modules involved: `src/lib/supabase/admin.ts:9`, `src/lib/data-supabase-worker.ts`, `src/lib/embeddings/jobs.ts`, `src/lib/auth/auth.ts:150`.
- Recommended fix direction: keep service-role code isolated, remove it from public signup, and add user-id assertions in every worker mutation.

### Prompt-injection and input-size controls are incomplete

- Severity: medium
- Confidence: medium
- Affected area: extraction
- Why it matters: uploaded/user-provided text is directly included in model input.
- How it can fail: malicious source text can try to override extraction instructions, produce misleading evidence, or force costly/fragile large model calls.
- Files/modules involved: `src/lib/extraction/openai.ts:19`, `src/lib/extraction/openai.ts:50`, `src/lib/guardrails.ts:3`.
- Recommended fix direction: wrap user content in clearly labeled untrusted data, add a token/character cap or chunking strategy independent of upload byte size, and add adversarial extraction fixtures.

### Upload partial writes can leave metadata without a raw entry

- Severity: medium
- Confidence: high
- Affected area: uploads/data integrity/privacy
- Why it matters: storage object, `uploaded_files`, and `raw_entries` are written in separate operations.
- How it can fail: if `createRawEntry` fails after `saveUploadedFile`, cleanup removes the storage object but does not remove the already-created `uploaded_files` row.
- Files/modules involved: `src/app/app/entries/upload/route.ts:52`, `src/lib/data-supabase.ts:563`.
- Recommended fix direction: wrap upload metadata + raw entry creation in an RPC transaction, or explicitly delete the uploaded file row during cleanup if later DB steps fail.

### Broad table grants are not least privilege

- Severity: medium
- Confidence: medium
- Affected area: Supabase grants/RLS
- Why it matters: RLS is the main safety control, but broad grants to `anon` increase the cost of any policy mistake.
- How it can fail: a missing or disabled RLS policy can become more damaging because object privileges are already broad.
- Files/modules involved: `docs/hosted-supabase-reconciliation.md:108`, `docs/hosted-supabase-bootstrap.sql`.
- Recommended fix direction: narrow grants to exact roles/operations required and keep negative RLS tests.

### Logging includes sensitive metadata

- Severity: low
- Confidence: high
- Affected area: observability
- Why it matters: upload names, sizes, user ids, and extraction metadata are logged.
- How it can fail: logs can reveal sensitive file names or behavioral patterns.
- Files/modules involved: `src/app/app/entries/upload/route.ts:44`, `src/lib/uploads.ts:74`, `src/lib/data-supabase-worker.ts:431`.
- Recommended fix direction: avoid raw file names in long-lived logs or redact/hash them; document log retention.

## Reliability / data integrity findings

Jobs:

- Extraction job claiming is more careful than earlier versions, but completion is still multi-step and non-transactional.
- Embedding job claiming updates all selected ids to `processing` without a status condition at `src/lib/embeddings/jobs.ts:467`, which is race-prone if two workers run close together.
- Authorized worker processed 4 embedding jobs successfully in this audit, but race behavior was not stress-tested.

Retries:

- Candidate insertion uses idempotency keys with upsert/ignore duplicates, which reduces duplicate extraction risk. Evidence: `src/lib/data-supabase-worker.ts:331`.
- If a later step fails after candidate insertion, the job can be marked failed while candidates already exist. A retry may recover, but the UI can temporarily look inconsistent.

Transactions:

- Candidate approve and merge use RPCs, which is good.
- Profile snapshot creation uses an RPC and source signature, also good.
- Upload metadata + raw entry creation is not transactional.
- Extraction completion is not transactionally atomic.

Stuck states:

- `after()` automatic processing can fail silently from the user's perspective except logs and job status.
- Cron/worker route is required as a safety net. Production startup validates `CRON_SECRET`, but deployed cron configuration itself was not verified.

Local/hosted mismatch:

- Hosted migration versions are aligned, but direct hosted migration push previously failed because the canonical migration includes local Supabase auth/storage setup.
- Local Supabase could not be checked because Docker was not running.

## UX / product mismatch findings

- Feedback is not truly captured unless `NEXT_PUBLIC_ALPHA_FEEDBACK_URL` is configured. The fallback page is a note template, not a submission path.
- Profile groups do not map one-to-one to all required product sections. `preferences`, `work-study`, and `vault` fall into broader groups by `getProfileGroup` default behavior at `src/app/app/profile/page.tsx:57`.
- Reject and delete are immediate POST actions with no confirmation or undo. Evidence: `src/app/app/review/page.tsx:728` and `src/app/app/profile/delete-memory/route.ts:17`.
- Review approve/edit/reject flows still use full redirect notices. That is acceptable for a simple alpha, but less smooth than the in-app mutation behavior now used for entries.
- Focus styling is weak in multiple forms because inputs use `outline-none` and only border color changes; example: `src/components/entries-mutation-forms.tsx:178`.
- The visual system is heavily warm stone/beige/orange, which risks low distinctiveness and weak state contrast.
- Some docs still conflict with current behavior. `docs/hosted-supabase-reconciliation.md` is useful but stale relative to later hosted-fix/round-5 docs; older readiness docs still describe broken paths that later reports say were fixed.

## Test coverage and false-confidence findings

Covered:

- Unit tests cover data actions, route handler behavior, upload validation/session upload, env validation, observability behavior, embeddings job behavior, and extraction fixtures.
- Evaluation fixtures pass with the mock extractor.
- Browser smoke covers registration, sign-in, protected route redirect, app chrome, raw text save, invalid upload rejection, valid upload, automatic extraction completion, review candidate visibility, and entries status.
- Hosted verifier covers live schema presence, policy artifact presence, self-access basics, storage bucket upload, basic inserts, and selected RPC reachability.

Missing or insufficient:

- Browser smoke does not approve a real candidate, edit a candidate, reject a candidate, merge into an approved memory, edit/delete approved memory, verify profile approved-only behavior, or click profile source links.
- Cross-account negative tests are missing.
- Hosted verifier does not verify real approve/merge semantics; it treats `Candidate not found` as proof of function reachability.
- CI does not run smoke or hosted verification.
- Tests mostly run with mock extraction, so OpenAI behavior and prompt-injection resilience are not strongly covered.
- Local Supabase verification was blocked by Docker.
- `deps:check` failure under current local npm proves dependency-integrity confidence depends on exact toolchain discipline.

## Readiness verdict

### Local developer ready

Verdict: borderline.

Blockers:

- Actual shell is on Node/npm versions outside repo engines.
- `nvm` is unavailable.
- `npm run deps:check` fails under the available npm.
- Local Supabase is unavailable because Docker is not running.

Confidence: high.

### Internal demo ready

Verdict: borderline yes.

Blockers:

- Needs known-good hosted env and operator supervision.
- Review/profile completion not smoke-proven in this audit.
- Feedback capture may be copy-only.

Confidence: medium.

### Private alpha ready

Verdict: no for unsupervised real testers; borderline for tightly supervised founder-led sessions.

Blockers:

- Public signup admin fallback.
- Raw error surfacing.
- No current e2e proof for approve/edit/reject/merge/profile/source/cross-account isolation.
- Feedback capture may not persist.
- Dependency/toolchain and npm audit failures.

Confidence: high.

### Production ready

Verdict: no.

Blockers:

- Security hardening, RLS negative verification, migration strategy, operational monitoring, dependency audit, feedback capture, and fuller e2e coverage are not at production bar.

Confidence: high.

## Top 15 issues

### 1. Public signup service-role fallback

- Severity: high
- Impact: anonymous users can reach admin account creation with `email_confirm: true`.
- Why it matters now: alpha testers will use signup; auth trust is foundational.
- Recommended next action: remove the fallback from public registration or move it to invite/admin-only.
- Scope estimate: small.

### 2. Toolchain mismatch breaks dependency confidence

- Severity: high
- Impact: local `deps:check` fails; contributors can get different lockfile behavior.
- Why it matters now: this repo recently had dependency/lockfile issues, and the current environment reproduces fragility.
- Recommended next action: ensure Corepack/npm 10.8.2 is installed and enforced locally/CI, then rerun `deps:check`.
- Scope estimate: small.

### 3. `npm audit` fails on vulnerable `esbuild` chain

- Severity: medium
- Impact: dev tooling includes a known moderate advisory.
- Why it matters now: alpha readiness docs should not claim clean dependency posture.
- Recommended next action: upgrade/replace `drizzle-kit` path or document a dated accepted dev-only risk.
- Scope estimate: medium.

### 4. Hosted bootstrap and migrations can drift again

- Severity: high
- Impact: direct hosted migration push is not the safe path; manual bootstrap can diverge.
- Why it matters now: hosted env has already broken multiple times in earlier readiness rounds.
- Recommended next action: make hosted-safe migration/reconciliation a first-class repeatable script and CI/manual checklist gate.
- Scope estimate: medium.

### 5. Cross-account isolation is not negatively verified

- Severity: high
- Impact: no current proof that one user cannot access another user's rows/storage/RPC effects.
- Why it matters now: app stores personal memory and uploaded source material.
- Recommended next action: add two-user hosted verifier checks.
- Scope estimate: medium.

### 6. Review/profile happy path is not smoke-proven

- Severity: medium
- Impact: the core product promise ends at profile provenance, but smoke stops at candidate visibility.
- Why it matters now: testers will judge the whole loop.
- Recommended next action: extend browser smoke to approve, edit/reject/merge variants, open profile, and click source links.
- Scope estimate: medium.

### 7. Raw internal errors can be exposed to users

- Severity: medium
- Impact: leaks implementation details and confuses testers.
- Why it matters now: alpha testers will hit edge cases.
- Recommended next action: use stable user-facing error messages in review/profile/global/worker responses.
- Scope estimate: small.

### 8. Extraction completion is non-transactional

- Severity: medium
- Impact: candidates can exist while jobs fail or raw entries are not marked extracted.
- Why it matters now: stuck or contradictory states damage trust in the review loop.
- Recommended next action: move extraction finalization into an RPC transaction or add recovery checks.
- Scope estimate: medium.

### 9. Embedding job claiming is race-prone

- Severity: medium
- Impact: parallel workers can process the same embedding jobs.
- Why it matters now: Vercel cron/manual worker calls can overlap.
- Recommended next action: add status-conditioned claiming or RPC-based claim-and-return.
- Scope estimate: medium.

### 10. Feedback path is not actual capture by default

- Severity: medium
- Impact: testers may think they submitted feedback when no persistence exists.
- Why it matters now: private alpha depends on collecting feedback.
- Recommended next action: require and verify `NEXT_PUBLIC_ALPHA_FEEDBACK_URL` or add a minimal persisted feedback form.
- Scope estimate: small.

### 11. Automatic extraction depends on `after()` plus cron safety net

- Severity: medium
- Impact: automatic behavior can stall if after-hooks fail and cron is misconfigured.
- Why it matters now: the app promises automatic extraction.
- Recommended next action: monitor pending jobs and include authorized worker smoke in release checks.
- Scope estimate: small.

### 12. Prompt-injection and oversized-source controls are not strong enough

- Severity: medium
- Impact: malicious text can influence extraction; large files can create cost/latency failures.
- Why it matters now: upload opens the model path to arbitrary tester text.
- Recommended next action: harden prompt framing, add length/chunk limits, add adversarial fixtures.
- Scope estimate: medium.

### 13. Upload metadata/raw-entry writes are partial

- Severity: medium
- Impact: failed upload flow can leave orphaned metadata or inconsistent source records.
- Why it matters now: upload is in alpha scope and recently broke.
- Recommended next action: wrap metadata/raw-entry creation in one DB transaction/RPC or add explicit compensation.
- Scope estimate: medium.

### 14. `getCurrentUser()` writes on page reads

- Severity: low
- Impact: page loads depend on DB upsert and can fail due write path issues.
- Why it matters now: auth/session bugs can look like page-load bugs.
- Recommended next action: sync on auth transitions, or make page-read sync idempotent and failure-tolerant.
- Scope estimate: medium.

### 15. Readiness docs are stale/conflicting

- Severity: low
- Impact: operators can follow the wrong confidence story.
- Why it matters now: there are multiple rounds saying broken/fixed/go, and not all have been reconciled.
- Recommended next action: mark old audits as historical and keep one current release gate document.
- Scope estimate: small.

## Minimum bar before inviting testers

- Remove or lock down the public signup admin fallback.
- Sanitize user-facing error messages for review/profile/global/worker failures.
- Make local toolchain match the repo: Node `20.19.x`, npm `10.8.x`; `npm run deps:check` must pass in the real developer shell.
- Resolve or explicitly document the `npm audit` `drizzle-kit`/`esbuild` advisory.
- Add and pass a browser smoke that covers approve, edit, reject, merge, profile approved-only behavior, profile source links, sign out, and at least one recovery path.
- Add and pass a two-user hosted RLS/storage/RPC negative verifier.
- Run `npm ci`, `npm run deps:check`, `npm run lint`, `npm run typecheck`, `npm run test`, `npm run test:evaluation`, `npm run build`, `npm run verify:hosted-supabase`, `npm run smoke:upload-flow`, `npm run smoke:core-loop`, and an authorized worker check against the exact deployed environment.
- Confirm hosted `CRON_SECRET` and cron schedule are configured.
- Confirm `NEXT_PUBLIC_ALPHA_FEEDBACK_URL` points to a real feedback capture system or replace the fallback page with persistence.
- Reconcile hosted bootstrap/migration docs so there is one current, repeatable hosted setup path.
- Keep a dated alpha runbook with exact command outputs for the deployed version testers will use.

## Recommended next milestone

Recommended milestone: Alpha trust gate.

Justification: the app's first-half core loop now works in a real browser against hosted Supabase. The fastest way to make the app honestly tester-ready is not to add product surface; it is to close the trust gaps around signup, error leakage, cross-account isolation, and proof that review/profile provenance works end to end.

Success criteria:

- Public signup no longer contains anonymous-reachable service-role account creation.
- Review/profile/global/worker errors expose safe messages only.
- Two-user hosted isolation checks pass.
- Browser smoke proves candidate approve/edit/reject/merge and approved-only profile source links.
- Dependency/toolchain gates pass on the pinned Node/npm.
