# Private Alpha Readiness Check Round 5

Date: April 11, 2026

Environment:

- App mode: `npm run build` + `PORT=3200 CRON_SECRET=local-worker-secret-1234 npm run start`
- Hosted Supabase project: `fdoshdxpvrsnksdpxscj`
- Browser: Playwright CLI driving a real Chromium session against `http://localhost:3200`
- Browser smoke command: `npm run smoke:upload-flow`
- Hosted verifier: `npm run verify:hosted-supabase`

## Scope

Round 5 checked the two live product bugs found after round 4:

1. Does `Save raw entry` stay inside the current Entries app experience?
2. Does extraction start and complete automatically after raw entry or valid upload save?

## What Was Verified Live

The browser smoke was rerun against a production build with a freshly registered tester account.

The live browser flow covered:

1. register into a real hosted-backed session
2. open Entries
3. save a typed raw entry in `values`
4. confirm the browser stayed on `/app/entries`
5. confirm the URL did not become `/app/entries?...notice=...`
6. confirm the current section remained visible
7. confirm automatic extraction job status appeared
8. attempt invalid `.exe` upload
9. confirm invalid upload stayed in-app and showed the intended inline rejection
10. upload a valid Markdown file
11. confirm valid upload stayed in-app
12. confirm upload started extraction automatically
13. open Review and wait for reviewable `values` candidates
14. return to Entries and confirm completed extraction state

Server logs during the run confirmed the typed raw-entry job moved through:

- `pending`
- `processing`
- `completed`

The completed raw-entry job created 3 candidates. The automatic processor reported one processed job and 3 candidates created.

## What Passed

- Raw-entry save no longer leaves the current app experience.
- Raw-entry save no longer lands on the unscoped `/app/entries?...notice=...` URL in the enhanced browser path.
- The submitted section remains visible after save.
- Inline success and error feedback are visible.
- Valid raw-entry save starts extraction automatically.
- Invalid upload rejection stays inside Entries and does not show `Server action not found.`
- Valid upload persists and starts extraction automatically.
- Review candidates appear without pressing a separate manual extraction button.
- Entries shows completed extraction state after processing.
- Production build passed.
- Typecheck passed.
- Lint passed.
- Full test suite passed.
- Browser smoke passed.
- Hosted Supabase verifier passed.

## What Failed

No failures were observed in round 5.

One behavior to keep in mind: automatic processing runs through the durable queue. If there are older pending jobs, the automatic processor may drain those before or alongside the newly created job. That is acceptable for alpha because it prevents stale queue buildup, but it means logs can sometimes show more than one processed job for a single user action.

## Whether Raw Entry Save Is Now Trustworthy

Yes.

The primary browser path now uses an in-app JSON submission flow, preserves the current section, shows inline feedback, refreshes server data, and avoids the broken fallback-looking notice URL.

The no-JavaScript fallback still exists, but it is scoped to the submitted section instead of being the normal enhanced path.

## Whether Extraction Is Now Truly Automatic

Yes, for the alpha happy path.

Saving a raw entry or a supported upload now creates or reuses the section extraction job and schedules the worker processing immediately. The user no longer needs to press `Run extraction` in normal usage.

Cron and `/api/internal/jobs` remain as a safety mechanism, not as the only way a normal save becomes reviewable candidates.

## Test Results

Passed on April 11, 2026:

- `npm run lint`
- `npm run typecheck`
- `npm run test`
- `npm run build`
- `npm run smoke:upload-flow`
- `npm run verify:hosted-supabase`

## Go / No-Go

Go for inviting 3-5 private testers.

Reason:

- the raw-entry save blocker is fixed in a real browser session
- the upload flow remains valid and regression-free in smoke
- extraction now starts automatically after supported source saves
- reviewable candidates appear without a manual extraction step
- hosted Supabase verification still passes
- tests and production build are green

## Tester Notes

Update tester guidance:

- add source material by writing, pasting, or uploading
- expect extraction to start automatically after a successful save
- use Review when candidates appear
- use retry only if a job visibly fails
