# UClone Core Current State Audit

Audit date: 2026-04-10

Scope of this audit:
- Read-only codebase audit of the current repository state.
- Repo structure, routes, libraries, migrations, scripts, docs, and tests inspected.
- Verification commands run: `npm install --ignore-scripts --no-fund --no-audit`, `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`.
- No application code was changed for this audit. This file is the only new artifact.

## Follow-Up Architecture Update

This audit identified the runtime data-path split as the highest-priority backend risk. That follow-up milestone has now been implemented.

Current intended backend design:
- user-facing runtime reads and writes go through the request-scoped Supabase SSR client
- local development and deployed runtime both rely on Supabase Auth + RLS instead of a local Drizzle runtime shortcut
- service-role access is reserved for server-side privileged work only, such as background embedding processing and seed/admin scripts
- the short backend summary now lives in `docs/backend-architecture.md`

## Follow-Up Durable Pipeline Update

The extraction hardening work identified in this audit has now also been implemented.

Current intended background design:
- user requests queue durable `extraction_jobs` rows instead of running extraction inline
- an internal worker endpoint processes extraction jobs and then pending embedding jobs
- failed jobs stay persisted with explicit status, retry counts, and failure details
- duplicate submissions reuse the same `(user, section, source signature)` job instead of duplicating candidate creation

## Product Status Summary

### For a non-technical founder

UClone Core is already a real product prototype, not just a mockup. A user can sign in, add source material, run extraction, review proposed memories, approve or reject them, and see a profile built from approved memories only.

The main idea is implemented and demoable now, especially in local demo mode. The biggest gaps are not screen design. They are production-path hardening, background job reliability, and the fact that the deployed data path is less tested and less secure-by-default than the schema suggests.

### For an engineer taking over the repo

This is a Next.js 16 App Router app with Supabase Auth, Supabase Postgres, Supabase Storage, a Drizzle schema, committed SQL migrations, and an OpenAI integration layer. The app has the core V1 loop implemented end-to-end.

The most important architectural fact is that there are currently two runtime data paths:
- `src/lib/data.ts` for Drizzle-backed runtime when `DATABASE_URL` or `PGLITE_DATA_DIR` is set.
- `src/lib/data-supabase.ts` for Supabase admin REST runtime when those are not set.

That split is the repo's biggest technical risk. The local/tests path is mostly the Drizzle path. The deployed/default path is mostly the Supabase admin REST path. The two are similar, but not identical.

## Ship Readiness

### Can this be demoed now?

Yes.

Best current demo mode:
- local setup with seeded demo account
- mock extraction enabled
- use the existing flow documented in `README.md`

Why:
- the happy path is implemented
- demo helpers exist
- screenshots and seeded data exist
- typecheck, lint, tests, and build all pass in the current workspace

### Can this be tested by one private user?

Yes, cautiously.

Conditions:
- Supabase project configured
- required env vars present
- either `EXTRACTION_PROVIDER=openai` with a valid OpenAI key, or `mock` if the goal is only UI/product flow testing

Current caveats:
- deployed runtime uses the less-tested Supabase admin REST path
- extraction is synchronous in the request
- embedding processing relies on `after()` rather than a durable worker

### What blocks broader testing?

- The deployed runtime mostly bypasses RLS by using the Supabase service-role client in `src/lib/data-supabase.ts`. User isolation depends on app code filters, not the active runtime data client.
- Extraction and embedding work are not backed by a durable async job system. Extraction runs inline in the request, and embedding work runs via `after()`.
- The production-path data layer is less tested than the local Drizzle path.
- There are no browser/e2e tests covering auth, upload, extraction, review, and profile on a real Supabase-backed environment.
- Upload handling is intentionally narrow: only text-like files are supported, with no PDF/DOC parsing and no file retrieval UX.

## End-to-End Product Flow

What the app currently does end-to-end:

1. A user lands on `/`, which redirects to `/login` unless already authenticated.
2. The user registers or signs in with Supabase Auth.
3. The app syncs the auth user into `public.users`.
4. The user goes to `/app/entries` and adds raw source material by:
   - typing
   - pasting
   - uploading a supported text-like file
5. Each submission becomes a `raw_entries` row. Uploads also create an `uploaded_files` row and a Storage object.
6. The user runs extraction for one section.
7. The app creates an `extraction_jobs` row, extracts structured candidates, stores them in `memory_candidates`, and marks the source entries as extracted.
8. The user goes to `/app/review` and:
   - edits a candidate
   - approves it as new durable memory
   - merges it into existing approved memory
   - rejects it
9. Approved items become `approved_memories`.
10. The app builds or refreshes a `profile_snapshots` row derived from approved memories only.
11. The user sees the latest state on `/app` and `/app/profile`.

## What Is Fully Working

Flows that appear fully working in the current repo:

- Email/password registration, sign-in, sign-out, and session-gated navigation with Supabase Auth.
- Auth redirect protection for `/app/*` and redirect away from `/login` for signed-in users.
- Raw text entry creation for all defined sections.
- File upload for supported file types: `.txt`, `.md`, `.markdown`, `.csv`, `.json`.
- Persisting uploads to Supabase Storage and mirroring them into raw entries.
- Per-section extraction job creation and candidate persistence.
- Review flow for pending candidates:
  - edit
  - approve as new memory
  - merge into approved memory
  - reject
- Profile/dashboard rendering from approved memory only.
- Editing and soft-deleting approved memories.
- Local demo seed flow.
- Internal evaluation harness for offline fixture-based regression checking.

## What Is Partially Implemented

Flows or subsystems that work, but are not fully production-ready:

- OpenAI-backed extraction.
  - The integration exists and uses the Responses API with structured outputs.
  - The app also falls back to local heuristics if OpenAI fails.
  - Automated tests do not validate the live OpenAI path.

- OpenAI-backed profile synthesis.
  - The integration exists.
  - The app falls back to deterministic local snapshot generation.
  - Tests mainly validate deterministic behavior, not live OpenAI behavior.

- Similarity suggestions and merge hints.
  - Embedding rows and jobs exist.
  - Suggestions are computed and shown in review UI.
  - Background processing is request-triggered and not durable.

- Security model.
  - RLS policies exist in SQL migrations.
  - But the default deployed/runtime data path uses the service-role client, which bypasses RLS.
  - So the schema is hardened, but the active app runtime does not rely on that hardening.

- Demo seeding.
  - The demo flow works at the record level.
  - Some demo upload records are seeded directly rather than created through the real upload pipeline.

## What Is Broken Or Missing

Missing or materially incomplete areas:

- No durable async job runner.
  - `extraction_jobs` and `embedding_jobs` are database records, not a true worker system.

- No raw entry edit/delete flow.
  - Users can create raw entries, but not manage them after creation.

- No uploaded file retrieval/download/delete UX.
  - Upload records exist, but the user cannot inspect or manage stored files directly.

- No richer file ingestion.
  - No PDF, DOCX, OCR, or structured document parsing.

- No password reset, magic link, invite flow, or user account settings.

- No end-to-end browser tests.

- No explicit staging/deployment automation in CI for real Supabase/OpenAI smoke coverage.

## Current Architecture

High-level architecture:

- Frontend/runtime:
  - Next.js 16 App Router
  - React 19
  - Mostly server-rendered pages
  - Forms post to route handlers
  - No Next server actions are used for the core product writes

- Auth:
  - Supabase Auth
  - SSR cookie handling in `src/lib/supabase/server.ts`
  - Request/session gate in `src/proxy.ts` via `src/lib/supabase/proxy.ts`

- Data:
  - Canonical schema history in `supabase/migrations`
  - Drizzle schema mirror in `src/lib/db/schema.ts`
  - Dual runtime data access:
    - Drizzle path in `src/lib/data.ts`
    - Supabase admin REST path in `src/lib/data-supabase.ts`

- Storage:
  - Supabase Storage bucket `uclone-raw-uploads`

- Extraction:
  - Service layer in `src/lib/extraction/service.ts`
  - OpenAI path in `src/lib/extraction/openai.ts`
  - Local/mock path in `src/lib/extraction/mock.ts` and `src/lib/extraction/local-pipeline.ts`

- Profile generation:
  - `src/lib/profile.ts`
  - deterministic fallback in `src/lib/profile-deterministic.ts`

- Similarity/merge suggestions:
  - `src/lib/embeddings/*`
  - optional OpenAI embeddings
  - fallback local hash embeddings

- Observability:
  - structured logs in `src/lib/observability.ts`
  - optional OTel bootstrap in `src/instrumentation.ts` and `src/instrumentation.node.ts`

Architectural note:
- The repo is not a chat app and does not introduce autonomous assistant flows in V1.
- The product loop is structured around source records, extraction, review, durable memory, and approved-memory-only profile generation.

## Database Schema

Primary tables and current purpose:

- `auth.users`
  - Supabase auth identity table.
  - `public.users.id` references this table.

- `public.users`
  - Application-level user profile record.
  - Synced after auth events.
  - Used for app-owned user metadata like `name` and `email`.

- `public.uploaded_files`
  - Metadata for uploaded assets.
  - Stores bucket/path, MIME type, extracted text, and ownership.
  - Acts as the database-side trace for uploads.

- `public.raw_entries`
  - Canonical source records.
  - One row per typed, pasted, or uploaded source submission.
  - Includes section, title, content, content hash, metadata, and `last_extracted_at`.

- `public.extraction_jobs`
  - Audit/log record for extraction runs.
  - Stores section, status, model, source signature, raw entry ids, summary counts, and failure metadata.
  - This is not a durable worker queue by itself.

- `public.memory_candidates`
  - Review-stage structured memories.
  - Stores extracted candidate payload, evidence, confidence, rationale, source record links, contradiction hints, merge target hint, review status, and embedding/similarity state.

- `public.approved_memories`
  - Durable long-term memory.
  - Stores approved memory content, evidence, confidence, source references, and soft-delete state.

- `public.embedding_jobs`
  - Queue-like table for embedding refresh work.
  - Tracks record type, normalized text, retry count, status, and availability time.
  - Processing is still request-triggered, not worker-backed.

- `public.profile_snapshots`
  - Saved generated profile views derived from approved memories only.
  - Stores version, source signature, snapshot payload, generated memory ids, and latest flag.

- `storage.buckets`
  - Supabase Storage system table.
  - Bucket row seeded for `uclone-raw-uploads`.

- `storage.objects`
  - Supabase Storage system table for uploaded objects.
  - SQL policies scope access to the owning user's prefix.

Important schema characteristics:

- RLS is enabled for all user-data tables and storage objects.
- SQL constraints enforce section enums, status enums, confidence ranges, and core field hygiene.
- Vector fields and embedding job tables exist for similarity suggestions.
- The schema is stricter than the original MVP baseline and is reasonably well-constrained.

## Auth Flow

Current auth flow:

- `/login` renders separate sign-in and registration forms.
- `POST /login/sign-in` calls `signInUser`.
- `POST /login/register` calls `registerUser`.
- `POST /logout` calls `signOutCurrentUser`.
- In development only, `POST /login/demo` signs in with seeded demo credentials.

How it works under the hood:

- `src/proxy.ts` runs on `/app/*` and `/login`.
- It refreshes the Supabase session and:
  - redirects unauthenticated `/app/*` requests to `/login`
  - redirects authenticated `/login` requests to `/app`

- `getCurrentUser()`:
  - reads the Supabase auth user via the SSR client
  - syncs that user into `public.users`

- `requireCurrentUser()`:
  - wraps `getCurrentUser()`
  - redirects to `/login` if no user is present

Current limitations:

- No password reset.
- No profile settings UI.
- No email confirmation UX in the app.
- Email confirmation behavior depends on Supabase project config. Local config currently has `enable_confirmations = false`.

## File Upload Flow

Current upload flow:

1. User submits the upload form on `/app/entries`.
2. `POST /app/entries/upload`:
   - ensures the user is authenticated
   - applies rate limiting
   - validates `section` and `title`
   - validates a file is present
3. `persistUpload()` in `src/lib/uploads.ts`:
   - validates file size and type
   - uploads bytes to Supabase Storage using the service-role client
   - extracts text only for text-like files
   - otherwise stores a metadata string as extracted text
4. The app saves:
   - an `uploaded_files` row
   - a `raw_entries` row with `input_method = upload`
5. Pages are revalidated and the user is redirected back to `/app/entries`.

What is currently supported:

- TXT
- Markdown
- CSV
- JSON

What is not supported:

- PDF
- DOCX
- images
- OCR
- file preview/download/delete from the UI

Operational note:
- Real user uploads are fully wired to Supabase Storage.
- Demo-seeded upload rows are not always created through this same real upload path.

## Extraction Flow

Current extraction flow:

1. User clicks `Run extraction for {section}` on `/app/entries`.
2. `POST /app/extract`:
   - validates the user
   - validates section
   - enforces section/job backpressure
   - calls `createExtractionJobForSection`
3. `createExtractionJobForSection`:
   - loads raw entries for the section
   - filters to entries that changed since `last_extracted_at`
   - creates an `extraction_jobs` row
   - runs extraction inline
4. Extraction provider selection:
   - `EXTRACTION_PROVIDER=openai` or auto-OpenAI if a key exists
   - otherwise `mock`
5. OpenAI extraction path:
   - per-entry extraction
   - consolidation pass
   - open-question generation pass
   - local fallback if OpenAI fails
6. Mock extraction path:
   - heuristic sentence splitting
   - local kind inference
   - local consolidation
   - local open-question generation
7. The app:
   - dedupes candidates
   - suggests merge targets
   - flags contradictions
   - stores pending `memory_candidates`
   - updates `raw_entries.last_extracted_at`
   - finalizes the `extraction_jobs` row
8. Candidate embedding jobs are queued, then scheduled with `after()`.

What is good:

- Structured output contract exists.
- Candidates include evidence and confidence rationale.
- Approved memory is still separated from pending candidates.
- Failure details are recorded on extraction job rows.

What is weak:

- Extraction is synchronous in the request.
- No durable worker or retry daemon exists.
- The production-path Supabase implementation does not fully match the Drizzle implementation.

## Memory Review Flow

Current review flow:

- `/app/review` lists pending candidates.
- Each candidate shows:
  - section
  - kind
  - confidence
  - evidence snippets
  - confidence rationale
  - contradiction warnings
  - similarity suggestions
  - merge target hint

User actions available:

- `POST /app/review/edit`
  - updates pending candidate fields

- `POST /app/review/approve`
  - marks the candidate approved
  - creates or updates an approved memory

- `POST /app/review/merge`
  - marks the candidate approved
  - merges its information into an existing approved memory

- `POST /app/review/reject`
  - marks the candidate rejected

Strengths:

- Review step is explicit and central.
- Evidence is visible.
- Approval and merge are distinct.
- Approved memory preserves evidence and provenance.

Weak spots:

- Candidate lifecycle details differ between the Drizzle and Supabase implementations.
- Similarity indexing depends on page-triggered background work.

## Profile And Dashboard Flow

Current overview/dashboard flow at `/app`:

- Loads:
  - raw entries
  - pending candidates
  - approved memories
  - recent extraction jobs
  - latest profile snapshot

- Shows:
  - high-level counts
  - section coverage
  - recent extraction jobs
  - a latest profile summary
  - local demo walkthrough content in development

Current profile flow at `/app/profile`:

- Loads approved memories and latest snapshot.
- Groups memories into UI buckets like:
  - who you are
  - communication style
  - values
  - goals
  - people
  - timeline
  - open questions

- Supports:
  - editing approved memories
  - deleting approved memories
  - auditing source evidence

Snapshot generation behavior:

- `getOrCreateLatestProfileSnapshot()` is called during page rendering.
- Snapshot content is built from approved memories only.
- If OpenAI is available, the app may use OpenAI for profile synthesis.
- If not, or if OpenAI fails, the app uses deterministic local profile generation.

Important note:
- Profile snapshot generation currently happens on reads, not in a background job.
- That means GET page loads can cause writes to `profile_snapshots`.

## Major Routes And Pages

Current major routes:

- `GET /`
  - redirects to `/login` or `/app`

- `GET /login`
  - auth screen with sign-in and registration forms

- `POST /login/sign-in`
  - sign in with Supabase Auth

- `POST /login/register`
  - register with Supabase Auth

- `POST /login/demo`
  - dev-only demo sign-in

- `POST /logout`
  - sign out

- `GET /app`
  - overview/dashboard

- `GET /app/entries`
  - raw entry creation and section-by-section source listing

- `POST /app/entries/text`
  - save typed/pasted raw entry

- `POST /app/entries/upload`
  - upload file, save upload record, save raw entry

- `POST /app/extract`
  - run extraction for one section

- `GET /app/review`
  - review pending candidates

- `POST /app/review/approve`
  - approve candidate as new durable memory

- `POST /app/review/edit`
  - edit pending candidate

- `POST /app/review/merge`
  - merge candidate into approved memory

- `POST /app/review/reject`
  - reject candidate

- `GET /app/profile`
  - profile dashboard and approved memory management

- `POST /app/profile/update-memory`
  - edit approved memory

- `POST /app/profile/delete-memory`
  - soft-delete approved memory

- `POST /app/demo/seed`
  - dev-only demo seeding for the current user

- `GET /app/internal/evaluation`
  - dev-only offline evaluation harness

## Key Server Actions, API Routes, And Jobs

Important implementation note:
- There are no Next server actions in the core product loop right now.
- Writes are implemented as route handlers, not server actions.

Key route handlers:

- Auth:
  - `src/app/login/sign-in/route.ts`
  - `src/app/login/register/route.ts`
  - `src/app/login/demo/route.ts`
  - `src/app/logout/route.ts`

- Entries:
  - `src/app/app/entries/text/route.ts`
  - `src/app/app/entries/upload/route.ts`

- Extraction:
  - `src/app/app/extract/route.ts`

- Review:
  - `src/app/app/review/approve/route.ts`
  - `src/app/app/review/edit/route.ts`
  - `src/app/app/review/merge/route.ts`
  - `src/app/app/review/reject/route.ts`

- Approved memory:
  - `src/app/app/profile/update-memory/route.ts`
  - `src/app/app/profile/delete-memory/route.ts`

- Demo:
  - `src/app/app/demo/seed/route.ts`

Key service layers:

- `src/lib/auth/auth.ts`
  - auth session and user sync

- `src/lib/data.ts`
  - Drizzle-backed app data operations

- `src/lib/data-supabase.ts`
  - Supabase admin REST-backed app data operations

- `src/lib/extraction/*`
  - extraction contracts and providers

- `src/lib/profile.ts`
  - snapshot generation

- `src/lib/embeddings/jobs.ts`
  - queue-like embedding processing and similarity suggestions

Current jobs model:

- `extraction_jobs`
  - record of extraction runs
  - not processed by a worker

- `embedding_jobs`
  - queue-like records for embedding refresh work
  - now processed by the internal worker endpoint
  - previously this was request-triggered via `after()`

## Environment Variables Currently Required

Required for the app to start in a normal Supabase-backed environment:

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`

Conditionally required:

- `OPENAI_API_KEY`
  - required if `EXTRACTION_PROVIDER=openai`

Runtime configuration:

- `OPENAI_MODEL`
  - defaults to `gpt-5.4-mini`

- `EXTRACTION_PROVIDER`
  - `openai` or `mock`

Optional but important:

- `DATABASE_URL`
  - enables the Drizzle/Postgres runtime path
  - used by migrations and local runtime
  - if omitted, the app uses the Supabase admin REST data path

- `UCLONE_TELEMETRY_DISABLED`
  - disables OTel bootstrap

Internal/runtime selectors:

- `PGLITE_DATA_DIR`
  - used for local/test PGlite runtime

## External Dependencies And Services In Use

External services:

- Supabase Auth
- Supabase Postgres
- Supabase Storage
- OpenAI Responses API
- OpenAI Embeddings API
- Vercel hosting is the documented primary deployment target

Major libraries/frameworks:

- Next.js 16
- React 19
- Tailwind CSS 4
- Drizzle ORM
- `pg`
- `@electric-sql/pglite`
- `zod`
- `openai`
- `@supabase/ssr`
- `@supabase/supabase-js`
- `@vercel/otel`
- `vitest`

## Known Technical Risks

Highest-risk technical themes:

- Dual data-layer implementation drift.
  - `src/lib/data.ts` and `src/lib/data-supabase.ts` duplicate major business logic.
  - They already differ in behavior.

- Service-role runtime path for user data.
  - The default deployed path uses `getSupabaseAdminClient()`.
  - This bypasses RLS at runtime.
  - Safety relies on correct `user_id` filters in application code.

- Non-durable job execution.
  - Extraction runs inline in a request.
  - Embedding work runs via `after()`.
  - This is fragile under real latency, retries, and serverless lifecycle constraints.

- Production-path test gap.
  - Automated tests mostly exercise the Drizzle/PGlite path and mock extraction.
  - The live Supabase admin REST path and live OpenAI path are not equally covered.

- Read-triggered writes.
  - Overview/profile page reads can create `profile_snapshots`.
  - Review/profile page loads can trigger embedding processing.

## Likely Bugs Or Weak Spots

Most likely concrete weak spots from the current code:

- `src/lib/data-supabase.ts` does not match `src/lib/data.ts` in extraction-job behavior.
  - The Drizzle path checks for an existing non-failed job with the same source signature and tracks prior attempts.
  - The Supabase path does not do the same dedupe/retry accounting.

- `src/lib/data-supabase.ts` and `src/lib/data.ts` do not update the exact same candidate state fields during review actions.
  - The Drizzle path updates fields like `signal` and `reviewFlag` in some review operations.
  - The Supabase path does less of that bookkeeping.
  - This can create runtime-path inconsistency.

- RLS is present in SQL, but the active deployed runtime path mostly bypasses it.
  - That weakens the security story significantly.

- Demo upload seeding is not fully real.
  - Demo rows can exist without a corresponding true Storage object lifecycle.

- Snapshot generation is side-effectful on page load.
  - This can create race conditions or unnecessary writes/cost.

- Similarity work is coupled to page traffic.
  - If no relevant page/route runs, pending embedding work may remain unprocessed.

## What Is Mock/Fake Vs Fully Wired

Fully wired today:

- Supabase Auth for sign-up, sign-in, sign-out, and SSR session handling
- Supabase Postgres persistence for user records, raw entries, extraction jobs, memory candidates, approved memories, embedding jobs, and profile snapshots
- Supabase Storage for actual supported file uploads
- OpenAI Responses API integration for extraction and profile generation when configured
- OpenAI embeddings integration when configured

Mock/fake or fallback behavior:

- Default local extraction provider is `mock`
- Local extraction logic is heuristic, not model-based
- Profile generation falls back to deterministic local logic
- Embeddings fall back to local hash embeddings when OpenAI is unavailable
- The internal evaluation harness is entirely offline and fixture-based
- Dev/demo seeding inserts some demo records directly rather than reproducing every real-world side effect

Practical meaning:

- The core loop is real.
- But the most convenient local/demo path is still partly synthetic.
- The production/OpenAI path exists, but is less proven by automated coverage.

## Verification Results

Commands run during this audit:

- `npm install --ignore-scripts --no-fund --no-audit`
  - Passed
  - Result: `up to date in 1s`

- `npm run typecheck`
  - Passed

- `npm run lint`
  - Passed

- `npm test`
  - Passed
  - Result: `11` test files passed, `36` tests passed

- `npm run build`
  - Passed
  - Next.js production build completed successfully

What this verification does and does not prove:

- It proves the repo currently installs, typechecks, lints, tests, and builds in this workspace.
- It does not prove:
  - live OpenAI extraction quality
  - live OpenAI profile quality
  - deployed Supabase admin REST behavior under real traffic
  - browser-level end-to-end behavior
  - durable background processing under serverless conditions

## Which User Flows Are Fully Working, Partially Implemented, Or Missing

Fully working:

- local auth and app access
- local demo login
- create typed raw entries
- create pasted raw entries
- upload supported text-like files
- run section extraction
- review candidates
- approve candidate
- merge candidate
- reject candidate
- edit approved memory
- delete approved memory
- view overview and profile dashboards

Partially implemented:

- OpenAI extraction path
- OpenAI profile synthesis path
- similarity/merge suggestion reliability
- security posture in deployed runtime
- deployment readiness for broader user testing

Broken or missing:

- durable async workers
- raw entry edit/delete
- file retrieval/delete UX
- rich document ingestion
- account recovery/settings
- end-to-end browser coverage

## Five Highest-Priority Next Steps

1. Collapse the app onto one authoritative production data path and stop relying on service-role CRUD for ordinary user reads/writes.
   Reason: this is the biggest security and correctness risk, and the current deployed path bypasses RLS while being less tested.

2. Replace request-scoped extraction and embedding orchestration with a durable background execution model.
   Reason: broader testing will expose latency, retry, and reliability issues quickly; `after()` and inline extraction are not enough.

3. Add real end-to-end smoke coverage against Supabase auth/storage and the actual deployed runtime path.
   Reason: current automated coverage is strong for local logic, but weak for the production-shaped path.

4. Finish source-record lifecycle management.
   Reason: real users need to edit/delete raw entries, inspect uploads, and trust provenance management beyond creation only.

5. Harden beta operations before broader testing.
   Reason: staged deployment, monitoring, failure surfacing, and concurrency cleanup around snapshots/jobs are needed before inviting more than a tiny test group.

## Recommended Next Milestone

Recommended next milestone:

Private beta hardening of the real Supabase/OpenAI runtime path.

Definition of this milestone:

- one authoritative runtime data path
- no ordinary user-data CRUD through the service-role bypass path
- durable extraction and embedding execution
- at least one real browser smoke test for auth -> entry -> extraction -> review -> profile
- safe beta deployment path documented and reproducible

## Recommended Prompt For Codex To Implement That Milestone

Recommended prompt for Codex to implement that milestone:

> Harden UClone Core for a private beta on the real Supabase/OpenAI path. Do not add new product features. Unify the runtime data layer so user-data reads/writes no longer depend on the current service-role CRUD path, preserve the existing product contract, and eliminate the current behavior drift between `src/lib/data.ts` and `src/lib/data-supabase.ts`. Replace request-scoped extraction/embedding follow-up work with a durable execution approach suitable for deployment, then add an end-to-end smoke test covering auth, raw entry creation, extraction, review approval, and profile rendering against a real Supabase-backed environment. Keep approved-memory-only profile generation, preserve evidence/confidence fields everywhere, and document the new operational flow in the repo.
