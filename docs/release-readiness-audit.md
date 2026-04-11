# UClone Core Release Readiness Audit

Audit date: 2026-04-10

## Executive summary
- Top-line verdict: not private-alpha ready; not production ready.
- Biggest blockers:
  - The upload gate is not actually enforcing allowed file types. A direct check in this workspace showed `evil.exe` and `report.pdf` are accepted when MIME is empty or `text/plain`.
  - The real Supabase runtime path has critical multi-step writes with no transaction boundary. Approval, merge, upload persistence, and profile snapshot creation can leave partial state behind if any later step fails.
  - The profile snapshot path can resend all approved memories to OpenAI on every overview/profile page hit before it checks whether the snapshot is already current.
  - The worker path depends on `CRON_SECRET`, but `CRON_SECRET` is not validated in `src/lib/env.ts` and is not present in `.env.example`, so production job processing can be misconfigured without a startup failure.
  - The app’s real runtime path is mostly unverified. Tests run against the PGlite/Drizzle test harness, not the request-scoped Supabase SSR path the shipped app actually uses.
- Biggest strengths:
  - The product contract is clear and mostly respected in domain shape: source records, candidates, approved memories, and snapshots are distinct.
  - Migrations are committed and the schema intent is serious about provenance, evidence, confidence, and review.
  - Lint, typecheck, unit tests, evaluation fixtures, build, and a production `next start` boot all succeed in the current workspace.

## Verification results

### Commands run
- `npm install`
  - Passed.
  - Result: `up to date, audited 531 packages in 3s`
- `npm run ci:repo`
  - Passed.
  - Result: `.env.local` ignore rules and tracked-secret scan passed.
- `npm run lint`
  - Passed.
- `npm run typecheck`
  - Passed.
- `npm run test:evaluation`
  - Passed.
  - Result: `1` file passed, `4` tests passed.
- `npm test`
  - Passed.
  - Result: `11` files passed, `38` tests passed.
- `npm run build`
  - Passed.
  - Result: Next.js 16.2.3 production build completed and generated `26` routes/pages.
- `npm audit --audit-level=moderate`
  - Failed.
  - Exact failure summary: `4 moderate severity vulnerabilities`, all rooted in `drizzle-kit` via `@esbuild-kit/*` and `esbuild <=0.24.2`.
- `npm run supabase:status`
  - Failed.
  - Exact failure summary: `Cannot connect to the Docker daemon at unix:///var/run/docker.sock. Is the docker daemon running?`
- `PORT=3100 npm run start`
  - Passed.
  - Verified responses:
    - `curl -I http://127.0.0.1:3100/` returned `307 Temporary Redirect` to `/login`
    - `curl -I http://127.0.0.1:3101/app` returned `307 Temporary Redirect` to `/login`
    - `curl http://127.0.0.1:3100/api/internal/jobs` returned `401 Unauthorized`
- `npx tsx -e "import { validateUpload } ..."`
  - Passed.
  - Result proved a bug:
    - `evil.exe` with empty MIME: accepted
    - `evil.exe` with `text/plain`: accepted
    - `report.pdf` with empty MIME: accepted

### What passed
- Static quality gate: lint, typecheck, build.
- Unit and fixture baseline.
- Anonymous protected-route redirect.
- Production server boot with the current local env files.

### What failed
- Vulnerability scan: moderate dev-tooling vulnerability in `drizzle-kit` transitive `esbuild`.
- Local Supabase CLI status: blocked by Docker daemon absence.

### What was not possible or intentionally not run
- `npm run supabase:start`
  - Not run because `npm run supabase:status` already proved Docker was unavailable in this environment.
- `npm run db:migrate:local`, `npm run db:reset:local`, `npm run db:seed`, `npm run db:migrate`
  - Not run because they mutate database state; this audit stayed read-first and avoided destructive or irreversible writes.
- Real sign-in, sign-out, upload, extraction, review, and profile browser flows against a live Supabase project
  - Not run because the local Supabase stack was unavailable and the existing env files may point at non-local state.
- Integration tests and e2e tests
  - No repo-native integration/e2e suite or script exists in `package.json`.

### Build/test/runtime status
- Build status: green.
- Unit-test status: green.
- Runtime boot status: green for anonymous startup and redirects only.
- Real runtime product-flow status: mostly unverified.

## Flow-by-flow status

### Auth / sign in / sign out
Status: partially working

Evidence:
- Auth pages and handlers exist in `src/app/login/page.tsx`, `src/app/login/sign-in/route.ts`, `src/app/login/register/route.ts`, and `src/app/logout/route.ts`.
- Session-gated route redirect works for anonymous access: `/app` returned `307` to `/login`.
- I did not execute a real sign-in or sign-out against a live Supabase project in this audit.
- There are no route-level integration tests or browser tests for the real auth path.
- The public registration flow contains an admin fallback that creates `email_confirm: true` users on rate-limit errors in `/Users/matepetki/Documents/UCLONE/src/lib/auth/auth.ts:150`.

### Protected routes
Status: working for anonymous redirects, authenticated path unverified

Evidence:
- `src/proxy.ts` and `src/lib/supabase/proxy.ts` guard `/app/*` and `/login`.
- Curl verification returned `307 /login` for `/app`.
- I did not verify the signed-in redirect-away-from-login branch with a live session.

### Creating a raw text entry
Status: partially working

Evidence:
- Route exists in `src/app/app/entries/text/route.ts`.
- Domain logic exists in `src/lib/data.ts` and `src/lib/data-supabase.ts`.
- PGlite-backed tests cover entry creation and follow-on extraction in `src/lib/data.test.ts` and `src/lib/data-actions.test.ts`.
- No live HTTP form submission or Supabase-backed runtime test was executed.

### Uploading a supported file
Status: partially working

Evidence:
- Route exists in `src/app/app/entries/upload/route.ts`.
- Upload persistence exists in `src/lib/uploads.ts`.
- The server starts and the upload screen renders.
- This flow is not test-ready because file-type enforcement is broken in `src/lib/guardrails.ts:110` and user-facing uploads are written with the service-role storage client in `src/lib/uploads.ts:53`.
- No live storage upload was executed during this audit.

### Persisting uploaded file metadata
Status: partially working

Evidence:
- `saveUploadedFile` exists in `src/lib/data-supabase.ts`.
- PGlite-backed test coverage exists for the file-record-to-entry link in `src/lib/data-actions.test.ts`.
- The real upload route performs storage upload, DB metadata insert, and raw-entry insert as separate steps with no rollback in `src/app/app/entries/upload/route.ts:35`.
- No live Supabase storage/object verification was executed.

### Triggering extraction
Status: partially working

Evidence:
- Queue route exists in `src/app/app/extract/route.ts`.
- Job creation logic exists in `src/lib/data-supabase.ts:782`.
- PGlite-backed tests cover job creation and processing on the test-only path.
- I did not run the worker against a live Supabase project.

### Extraction job lifecycle
Status: partially working

Evidence:
- Durable job rows, stale-job reclaim logic, and worker route exist.
- The worker route is protected in production by `CRON_SECRET` logic in `src/app/api/internal/jobs/route.ts:11`.
- The env layer does not validate `CRON_SECRET`, and `.env.example` omits it entirely.
- No end-to-end worker run was executed in a real Supabase environment.

### Memory candidate creation
Status: partially working

Evidence:
- Extraction-to-candidate persistence exists in `src/lib/data-supabase-worker.ts`.
- Mock extraction and fixture harness are well covered.
- Live OpenAI extraction plus Supabase persistence were not exercised in this audit.

### Memory review actions: approve, edit, reject, merge
Status: partially working

Evidence:
- UI and handlers exist in `src/app/app/review/page.tsx` and `src/app/app/review/*/route.ts`.
- PGlite tests cover approve/edit/reject/merge semantics in `src/lib/data-actions.test.ts`.
- The shipped runtime path is non-transactional in `src/lib/data-supabase.ts:951` and `src/lib/data-supabase.ts:1184`, so the flow is not durable enough for tester trust yet.

### Profile/dashboard generation from approved memories only
Status: partially working

Evidence:
- The code only sources approved memories in `src/lib/data-supabase.ts:1446`.
- Tests in `src/lib/profile.test.ts` validate approved-memory-only behavior.
- The real runtime path is not test-ready because it can call OpenAI for snapshot generation on every page hit before it checks if the snapshot is already current.

### Evidence traceability from profile cards back to source entries
Status: partially working

Evidence:
- Review and profile pages generate links back to raw-entry anchors.
- Entries page renders raw entries by id anchors.
- There is still no upload file retrieval/download/delete UX, and demo seed paths bypass real storage writes, so provenance is partly synthetic in demo mode.
- I did not browser-verify source-link behavior end-to-end.

### Error states and recovery states
Status: partially working

Evidence:
- There are inline notices, banner notices, extraction failure recording, and retry/backpressure messaging.
- Error handling is not production-safe because raw Supabase error text is surfaced to users and the global error page prints `error.message`.
- Recovery from partial writes is weak because several critical flows have no transaction or rollback boundary.

## Security and threat findings

### Finding 1
- Severity: critical
- Confidence: high
- Affected area: file upload validation
- Why it matters: unsupported files can be accepted and stored even though the UI and docs claim only TXT/Markdown/CSV/JSON are supported.
- How it could fail or be exploited: the server currently accepts any extension when MIME is missing, and it also accepts arbitrary extensions when MIME is `text/plain`. I verified this directly with `npx tsx` in this workspace; `evil.exe` and `report.pdf` were accepted.
- Exact file paths or modules involved:
  - `src/lib/guardrails.ts:110`
  - `src/lib/uploads.ts:31`
- Recommended fix direction: reject files unless both extension and MIME match an allowlist or, better, validate with content sniffing plus a strict allowlist. Treat missing MIME as suspicious, not trusted.

### Finding 2
- Severity: high
- Confidence: high
- Affected area: storage authorization / service-role exposure in normal user flow
- Why it matters: the code and docs say user-facing runtime uses the request-scoped Supabase session and storage policies, but uploads actually write through the admin client.
- How it could fail or be exploited: any bug in the app-side user/path checks becomes a service-role write to private storage. This also means storage RLS is not the active enforcement layer for a core user flow.
- Exact file paths or modules involved:
  - `src/lib/uploads.ts:53`
  - `docs/backend-architecture.md:7`
  - `README.md:105`
  - `README.md:223`
- Recommended fix direction: move normal uploads to the signed-in user client and make storage-policy correctness a hard requirement instead of bypassing it with the service role.

### Finding 3
- Severity: high
- Confidence: high
- Affected area: public registration flow
- Why it matters: a public route can create fully confirmed users with the admin client when Supabase signup hits an email-send rate limit.
- How it could fail or be exploited: this bypasses normal email verification semantics and turns a rate-limit condition into an account-creation shortcut.
- Exact file paths or modules involved:
  - `src/lib/auth/auth.ts:150`
  - `src/app/login/register/route.ts:1`
- Recommended fix direction: remove the admin fallback from the public signup path, or replace it with a clearly separate admin/invite-only flow that is never reachable from anonymous registration.

### Finding 4
- Severity: high
- Confidence: high
- Affected area: durable memory writes and review actions
- Why it matters: approval and merge are core trust boundaries, but the real Supabase runtime path performs them as multiple independent writes with no transaction.
- How it could fail or be exploited: if the second write fails, candidate state and approved-memory state diverge. Example: a candidate can be marked `approved` even though no approved memory row exists yet.
- Exact file paths or modules involved:
  - `src/lib/data-supabase.ts:951`
  - `src/lib/data-supabase.ts:1184`
- Recommended fix direction: move review mutations into a single Postgres transaction, likely via SQL function/RPC or a transaction-capable server-side path, and add tests that force mid-step failure.

### Finding 5
- Severity: high
- Confidence: high
- Affected area: profile generation privacy, latency, and cost
- Why it matters: the app can resend all approved memories to OpenAI on every overview/profile render even when the snapshot is already up to date.
- How it could fail or be exploited: repeated page loads can create unnecessary cost, latency, and external-data exposure. This is especially bad because overview already calls `getOrCreateLatestProfileSnapshot`.
- Exact file paths or modules involved:
  - `src/app/app/page.tsx:61`
  - `src/lib/data-supabase.ts:1442`
  - `src/lib/profile.ts:55`
- Recommended fix direction: compute the source signature first, compare it to the latest stored snapshot, and only invoke OpenAI when the signature changed.

### Finding 6
- Severity: high
- Confidence: high
- Affected area: production background jobs / deployment safety
- Why it matters: extraction and embedding work depend on the internal worker route, but the env layer does not require the secret that route needs in production.
- How it could fail or be exploited: production can boot successfully while the worker route rejects every cron request with `401`, leaving extraction jobs stuck in `pending`.
- Exact file paths or modules involved:
  - `src/app/api/internal/jobs/route.ts:11`
  - `src/lib/env.ts:74`
  - `.env.example:1`
- Recommended fix direction: add `CRON_SECRET` to env validation and `.env.example`, fail fast when it is missing in production, and add a deployment smoke test for `/api/internal/jobs`.

### Finding 7
- Severity: medium
- Confidence: high
- Affected area: embedding worker concurrency
- Why it matters: embedding jobs are listed first and marked `processing` afterward without an atomic claim step.
- How it could fail or be exploited: concurrent worker runs can process the same embedding jobs twice, duplicating external calls and producing last-write-wins similarity state.
- Exact file paths or modules involved:
  - `src/lib/embeddings/jobs.ts:561`
  - `src/lib/embeddings/jobs.ts:1080`
- Recommended fix direction: claim jobs atomically with a conditional update, SQL function, or `SKIP LOCKED` pattern before processing them.

### Finding 8
- Severity: medium
- Confidence: high
- Affected area: error handling / information leakage
- Why it matters: raw Supabase and internal error strings are shown to end users instead of being kept server-side.
- How it could fail or be exploited: database or platform internals can leak through notices and the global error page. That increases information disclosure and makes failures noisier than necessary.
- Exact file paths or modules involved:
  - `src/lib/data-supabase.ts:188`
  - `src/app/error.tsx:20`
  - `src/app/app/review/approve/route.ts:35`
  - similar route handlers in `src/app/app/*/route.ts`
- Recommended fix direction: normalize all user-visible failures to `AppError` codes with safe messages, keep raw provider details in logs only, and stop rendering `error.message` directly in the global error boundary.

### Finding 9
- Severity: medium
- Confidence: high
- Affected area: prompt injection / oversized source handling
- Why it matters: raw uploaded content is forwarded directly into OpenAI prompts with no chunking, no instruction stripping, and no practical size cap beyond a 5 MB file.
- How it could fail or be exploited: hostile or simply huge uploaded content can blow up token cost, cause timeouts, and steer extraction output in ways the structured-output schema does not fully prevent.
- Exact file paths or modules involved:
  - `src/lib/uploads.ts:71`
  - `src/app/app/entries/upload/route.ts:35`
  - `src/lib/extraction/openai.ts:19`
- Recommended fix direction: add a strict extracted-text length limit, chunk long text before extraction, and treat uploaded text as untrusted quoted data rather than direct prompt body.

### Finding 10
- Severity: medium
- Confidence: high
- Affected area: runtime security assurance and test coverage
- Why it matters: the shipped runtime path is Supabase SSR + REST, but tests mostly cover the PGlite/Drizzle test harness and string-level checks.
- How it could fail or be exploited: storage policy, RLS behavior, SSR-cookie auth, and route-handler behavior can all be broken in deployment while the test suite still passes.
- Exact file paths or modules involved:
  - `src/lib/db/runtime.ts:1`
  - `src/lib/data.test.ts:26`
  - `src/lib/access-control.test.ts:27`
  - `package.json`
- Recommended fix direction: add real Supabase-backed integration tests and at least one browser e2e smoke test for auth, upload, extraction, review, and profile.

## Reliability and data integrity findings
- Upload persistence is not atomic.
  - `src/app/app/entries/upload/route.ts:35` writes storage, then `uploaded_files`, then `raw_entries`. A failure in step 2 or 3 leaves orphaned storage objects or orphaned metadata rows.
- Review actions are not atomic.
  - `approveCandidate` and `mergeCandidateIntoApprovedMemory` in `src/lib/data-supabase.ts` can leave durable memory and candidate state out of sync.
- Snapshot creation is not atomic and lacks invariants.
  - `src/lib/data-supabase.ts:1483` unsets the previous latest snapshot before inserting the new one.
  - `src/lib/db/schema.ts:305` has no unique constraint for one latest snapshot per user and no uniqueness on `(user_id, version)`.
- Extraction worker steps are not atomic.
  - Candidate insertion, raw-entry `last_extracted_at` updates, and job completion happen as separate writes in `src/lib/data-supabase-worker.ts`.
  - A mid-step failure can leave candidates created while the job is marked failed.
- Embedding worker job claiming is race-prone.
  - `listRunnableEmbeddingJobs` plus `markJobsProcessing` is not an atomic claim flow.
- Every authenticated page hit writes to `public.users`.
  - `getCurrentUser()` calls `syncUserRecord()` in `src/lib/auth/auth.ts:321`, so reads are coupled to writes and can fail because of profile upsert problems unrelated to the page the user wanted.
- Runtime payloads are heavier than they need to be.
  - `listPendingCandidates` and `listApprovedMemories` use `select("*")` in `src/lib/data-supabase.ts:725` and `src/lib/data-supabase.ts:743`, which pulls embedding vectors and other large fields into ordinary page loads.
- Demo uploads are partly synthetic.
  - `src/lib/data.ts:447` and `scripts/seed-demo.ts:699` create `uploaded_files` rows directly instead of exercising the real storage upload path.

## Code quality and architecture findings
- The docs overstate runtime hardening.
  - `docs/backend-architecture.md` and `README.md` claim user-facing uploads use the signed-in session and that the service role is reserved for background-only work. `src/lib/uploads.ts` contradicts both.
- The tests also normalize that contradiction.
  - `src/lib/access-control.test.ts:27` explicitly expects the upload path to import the admin client.
- The canonical migration history is mixed with test-harness shims.
  - `supabase/migrations/20260409221000_uclone_core.sql` creates simplified `auth.*` and `storage.*` tables so PGlite can run. That is practical, but it means the “canonical” migration history is carrying test-environment scaffolding.
- The demo path is more curated than the product docs imply.
  - Demo seed helpers create records directly and do not prove the real storage/object path.
- There is no browser or route-handler test coverage.
  - The repo has unit tests and fixture tests, but no Playwright/Cypress suite and no route-level HTTP tests.
- The optimistic docs are now part of the risk.
  - `docs/current-state-audit.md`, `docs/backend-architecture.md`, and `README.md` describe a safer and more verified runtime than the code actually proves.

## Test coverage and readiness

### What is covered
- Lint and typecheck.
- PGlite-backed domain tests for extraction persistence and review actions.
- Mock extractor fixture regressions.
- Deterministic profile snapshot behavior.
- Some observability/error-state unit tests.
- Production build and anonymous route boot.

### What is not covered
- Real Supabase Auth cookie flow.
- Real Supabase RLS enforcement.
- Real Supabase Storage policy enforcement.
- Real upload route behavior against storage + DB.
- Real internal worker processing against queued rows.
- Live OpenAI extraction path.
- Live OpenAI profile path.
- Browser-level happy path and failure path flows.
- Concurrent-write and retry behavior on the real Supabase runtime.

### What absolutely needs tests before real users
- One browser e2e happy path:
  - register or sign in
  - create raw entry
  - upload file
  - trigger extraction
  - review approve
  - open profile
  - follow source link back to entry
- One browser e2e failure path:
  - worker unavailable or extraction failure
  - user sees safe error and retry path
- Supabase-backed integration tests for:
  - upload authorization
  - RLS negative tests between two users
  - worker secret enforcement
  - transactional review behavior
  - snapshot latest/version invariants

## Readiness verdict

### Local developer ready?
- Verdict: borderline
- Blockers:
  - Local app build/start works here, but the documented Supabase local stack could not be verified because Docker was unavailable.
  - The runtime path that ships is mostly untested compared with the PGlite test path.
- Confidence level: medium

### Internal demo ready?
- Verdict: borderline
- Blockers:
  - Demo data is partly synthetic.
  - Upload/storage behavior and worker behavior are not proven end-to-end.
  - Profile generation can be unexpectedly expensive/slower in OpenAI mode.
- Confidence level: medium

### Private alpha ready?
- Verdict: no
- Blockers:
  - Broken upload validation.
  - Service-role use in a normal user upload flow.
  - Non-transactional core review/profile writes.
  - Worker secret/config gap.
  - No real Supabase/e2e coverage.
- Confidence level: high

### Production ready?
- Verdict: no
- Blockers:
  - All private-alpha blockers.
  - No runtime-safe transactional guarantees around durable memory.
  - No strong proof that deployed auth/storage/RLS behavior matches the docs.
  - Moderate dependency vulnerability still present in the toolchain.
- Confidence level: high

## Priority blocker list

### 1. Upload validation accepts unsupported files
- Severity: critical
- Impact: invalid and potentially hostile files can enter the ingestion pipeline despite the product saying they are blocked.
- Why it comes before other issues: this is a direct trust and abuse boundary failure at user input.
- Fix scope estimate: small

### 2. Approval and merge are non-transactional on the real runtime path
- Severity: high
- Impact: durable memory can drift out of sync with candidate state.
- Why it comes before other issues: this breaks the product’s core promise that review safely controls durable memory.
- Fix scope estimate: medium

### 3. Profile snapshot generation can resend approved memories to OpenAI on every page hit
- Severity: high
- Impact: repeated cost, latency, and privacy exposure.
- Why it comes before other issues: it affects ordinary reads, not edge cases, and it scales with every tester session.
- Fix scope estimate: small

### 4. User-facing upload path writes through the service-role client
- Severity: high
- Impact: storage RLS is bypassed for a core product flow.
- Why it comes before other issues: the repo currently documents stronger storage isolation than it is actually enforcing.
- Fix scope estimate: medium

### 5. Production worker secret is not validated or documented in the env example
- Severity: high
- Impact: background extraction can silently fail in deployment.
- Why it comes before other issues: testers will hit “queued forever” behavior if this is missed.
- Fix scope estimate: small

### 6. Public registration can auto-confirm users through an admin fallback
- Severity: high
- Impact: email-confirmation semantics can be bypassed.
- Why it comes before other issues: it weakens the public auth boundary itself.
- Fix scope estimate: medium

### 7. Real Supabase runtime path has almost no direct automated coverage
- Severity: medium
- Impact: the most important shipped path can regress while tests stay green.
- Why it comes before other issues: this hides the rest of the failure surface.
- Fix scope estimate: large

### 8. Embedding worker job claiming is race-prone
- Severity: medium
- Impact: duplicate processing and inconsistent similarity state under concurrent workers.
- Why it comes before other issues: it becomes more likely as soon as cron or manual retries overlap.
- Fix scope estimate: medium

### 9. Upload/storage/DB steps can leave orphaned state
- Severity: medium
- Impact: orphaned storage objects, orphaned `uploaded_files`, or mismatched raw-entry state.
- Why it comes before other issues: this affects a prominent tester flow and creates cleanup debt immediately.
- Fix scope estimate: medium

### 10. Snapshot table lacks “one latest snapshot per user” invariants
- Severity: medium
- Impact: multiple latest snapshots and duplicate version numbers are possible under concurrency.
- Why it comes before other issues: profile reads depend on this table staying coherent.
- Fix scope estimate: medium

## Minimum ship bar for private testers
- Fix `validateUpload()` so unsupported files are actually rejected server-side, including missing/forged MIME cases.
- Remove the service-role client from normal upload writes, or explicitly defer testing until storage policies are properly bootstrapped and enforced.
- Make approve/merge/profile-snapshot writes transactional on the Supabase runtime path.
- Stop calling OpenAI for profile generation unless approved-memory source signature changed.
- Add and validate `CRON_SECRET` in `src/lib/env.ts` and `.env.example`.
- Run one real Supabase-backed smoke flow end-to-end: sign in, create entry, upload file, queue extraction, process worker, approve candidate, open profile.
- Add at least one browser e2e smoke test for the full happy path.
- Add at least one two-user RLS/storage isolation check.
- Replace raw DB/provider error leakage with safe user-facing messages.
- Confirm the demo flow no longer relies on synthetic upload records if it is going to be used as evidence of readiness.

## Recommended next milestone
- Milestone: harden the real Supabase runtime path for private-alpha safety.
- Why this milestone: the repo already has enough product surface and enough happy-path domain logic. The blocker is that the shipped path is weaker than the docs, weaker than the tests imply, and not yet safe enough to trust with real testers.

## Ready-to-paste Codex remediation prompt
- `Read AGENTS.md and docs/release-readiness-audit.md first. Fix only the highest-priority milestone: harden the real Supabase runtime path for private-alpha safety. Do not add new product features. Implement these changes end to end: (1) make server-side upload validation strict so unsupported files are rejected even with empty or forged MIME types; (2) remove service-role storage writes from the normal user upload path and rely on the signed-in user client plus storage policies; (3) make approve/merge/profile-snapshot creation atomic on the shipped Supabase path, using the smallest maintainable transaction-capable approach available in this repo; (4) stop regenerating profile snapshots with OpenAI unless the approved-memory source signature changed; (5) require and validate CRON_SECRET in production and add it to .env.example; (6) add tests that prove the fixed upload validation, prove the profile snapshot short-circuit, and cover the new transactional behavior as far as the repo’s test harness allows. Update only the docs that become false because of these fixes, and keep the scope tightly focused on this milestone.` 
