# Private Alpha Readiness Check Round 4

Date: April 11, 2026

Environment:
- App mode: `npm run build` + `PORT=3200 CRON_SECRET=... npm run start`
- Hosted Supabase project: `fdoshdxpvrsnksdpxscj`
- Browser: Playwright CLI driving a real Chromium session against `http://localhost:3200`
- Browser smoke command added: `npm run smoke:upload-flow`
- Hosted verifier: `npm run verify:hosted-supabase`

## Scope

Round 4 was a tightly scoped readiness pass for the last round-3 blocker:

Can a real browser session complete the supported upload path safely enough for private alpha?

## What was verified live

### Browser upload flow

Live browser smoke rerun covered:

1. sign up into a real hosted-backed session
2. invalid upload attempt with `.exe`
3. valid Markdown upload
4. raw-entry persistence after upload
5. manual extraction queueing from the uploaded section
6. worker processing
7. arrival in reviewable candidate state

Observed live on April 11, 2026:

- invalid upload showed the intended rejection notice
- invalid upload did **not** land on `Server action not found.`
- valid Markdown upload persisted successfully
- uploaded file metadata and raw entry were written
- extraction queued successfully from the uploaded section
- worker processing completed successfully
- review page showed pending candidates from the uploaded content

### Direct hosted verification

`npm run verify:hosted-supabase` passed on April 11, 2026 at `09:38:38Z`.

That verifier again confirmed:

- authenticated storage upload to own prefix
- authenticated `uploaded_files` insert
- authenticated `raw_entries` insert
- authenticated `extraction_jobs` insert
- authenticated RPC reachability for the required profile/review functions

## What passed

- Valid browser Markdown upload now works.
- Invalid upload rejection now fails clearly without breaking navigation.
- The `Server action not found.` failure path is gone from upload error handling.
- Upload rules are now aligned across:
  - browser file selection
  - server validation
  - storage persistence
  - DB metadata persistence
  - extraction-ready raw entry content
- Successful upload reaches the intended reviewable system state after the user queues extraction.
- Production build passed.
- Typecheck passed.
- Full test suite passed.
- Upload browser smoke passed.
- Hosted Supabase verifier passed.

## What failed

No upload-path failures were observed in round 4.

One unrelated repo-level lint warning remains:

- `scripts/verify-hosted-supabase.ts`
  - `isMissingTableError` is defined but unused

This warning did not block build, tests, typecheck, hosted verification, or browser upload.

## Whether browser upload is now trustworthy

Yes, within the published V1 limits.

Specifically:

- supported UTF-8 text-like files now behave correctly in a real browser session
- invalid files fail in a normal user-visible way
- uploaded content reaches storage, metadata persistence, raw-entry persistence, extraction queueing, and review

## Go / No-Go

Go for inviting 3-5 private testers.

Reason:

- the text-entry core loop was already live-verified in round 3
- the remaining upload blocker is now fixed and re-verified live
- there is no longer a broken browser upload path inside the intended alpha flow

## Notes for testers

Keep testers inside the stated upload limits:

- use `.txt`, `.md`, `.markdown`, `.csv`, or `.json`
- keep files UTF-8 and under `5 MB`
- queue extraction after upload; upload itself does not auto-run extraction
