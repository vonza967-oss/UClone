# Private Alpha Readiness Check Round 3

Date: April 11, 2026

Environment:
- App mode: `npm run build` + `PORT=3200 CRON_SECRET=... npm run start`
- Hosted Supabase project: `fdoshdxpvrsnksdpxscj`
- Verification command: `npm run verify:hosted-supabase`
- Browser: Playwright CLI driving a real Chromium session against `http://localhost:3200`

## Scope

Round 3 was a live verification pass against the fixed hosted Supabase stack to answer one question:

Can a real tester complete the UClone Core core loop end to end in a usable app session?

## Small fixes made during verification

These were small, verification-driven fixes only:

1. Hosted auth/session propagation was corrected so authenticated SSR and RPC/database calls actually run as the signed-in user.
2. Hosted `uclone_request_user_id()` was updated to resolve user identity correctly in the hosted environment.
3. Structured extraction schema/prompt alignment was fixed so hosted OpenAI extraction jobs no longer fail on optional-field schema mismatch.
4. Background worker reads for approved memories and pending candidates were moved onto service-role-safe worker queries so hosted jobs can finish.
5. Hosted verification was tightened so RPCs must actually succeed, not just be reachable.
6. A minimal browser smoke script was added:
   - `scripts/smoke-core-loop.sh`
   - `npm run smoke:core-loop`

One additional attempted fix was made to the upload form submit button wiring, but it did not resolve the hosted upload failure described below.

## What was verified live

### Auth and session

- Sign up succeeded for a real hosted account.
- Sign in succeeded for two different hosted accounts.
- Protected route blocking worked:
  - unauthenticated `/app`
  - unauthenticated `/app/profile`
  both redirected to `/login`
- A second account did not see the first account's entries, approved memories, review queue, or profile state in the app UI.

### Core loop from text entry

- Raw text entry creation worked live.
- Extraction job creation worked live.
- Extraction status was visible in the UI as `pending`, then `completed`.
- Worker execution succeeded against the hosted stack.
- Candidate review actions all worked live:
  - approve
  - edit
  - reject
  - merge
- Approved memories were written durably and appeared in the profile.
- Profile content reflected approved memories only.
- Rejected candidate content did not appear in the approved profile.
- Evidence links from profile cards navigated back to the correct raw source entries.

### Hosted platform verification

- `npm run verify:hosted-supabase` passed on April 11, 2026 at `09:03:15Z`.
- Authenticated RPC checks passed, including:
  - `uclone_request_user_id`
  - `uclone_create_profile_snapshot`
- Authenticated storage upload and metadata persistence passed in the verifier.

### Browser smoke coverage

There was no existing browser-level smoke coverage in the repo.

Added:
- `npm run smoke:core-loop`

What it covers:
- clean unauthenticated browser state
- protected route redirect to `/login`
- sign in
- authenticated load of `/app`, `/app/entries`, `/app/review`, `/app/profile`

Result:
- passed locally against the hosted stack

## What passed

- Hosted Supabase auth/session wiring is now usable in a real app session.
- Text-entry-based core loop works end to end on the hosted stack.
- Review-to-durable-memory path works on the hosted stack.
- Profile generation from approved memory only is working.
- Provenance/audit links from profile back to source entries are working.
- Basic negative auth/access checks passed.

## What failed

### Supported file upload failed in the real browser session

Observed behavior:

- Invalid upload rejection did trigger for `.exe`, which is good.
- But the upload flow then dropped into a `Server action not found.` error state.
- A valid Markdown upload also failed with the same user-facing error path:
  - notice: `Only UTF-8 TXT, Markdown, CSV, and JSON files are supported right now.`
  - followed by `Server action not found.`

Impact:

- The advertised supported-file upload path is not currently trustworthy for private alpha testers.
- This is a blocker for claiming the full intended ingestion flow is working end to end.

## What remains unverified

- Successful supported file upload from browser through to durable raw entry on the hosted stack
- Upload-driven extraction and review path from a real uploaded file
- Manual reproduction of the upload failure outside the automated browser harness
- Direct storage-object isolation probing beyond app-level cross-account checks

## Blockers

1. Supported browser upload is not reliably working.
2. The upload failure can leave the user on a broken `Server action not found.` page.

## Go / No-Go

No-go for inviting 3-5 private testers to the full private alpha as it stands.

Reason:
- the hosted text-entry loop is now genuinely usable
- but supported file upload, which is part of the stated alpha flow, is still broken in live browser verification

If testers were explicitly constrained to text-entry-only exploration, the app is close. For the intended alpha scope, upload needs to be fixed first.
