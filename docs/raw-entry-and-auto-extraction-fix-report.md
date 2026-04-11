# Raw Entry And Auto Extraction Fix Report

Date: April 11, 2026

## Scope

This fix addressed two private-alpha blockers observed in live use:

1. `Save raw entry` left the current Entries experience and landed on `/app/entries?...notice=...`.
2. `Run extraction` created or referenced pending jobs, but normal users did not get a completed extraction without a separate worker invocation.

The fix keeps the V1 product contract intact: source material is still stored as raw entries, extracted memories are still candidates, and nothing becomes durable memory without review.

## Root Cause: Broken Raw-Entry Save Page Behavior

The raw-entry form on `/app/entries` was a plain HTML form:

- `action="/app/entries/text"`
- `method="post"`

The target route handler, `POST /app/entries/text`, saved the entry and returned a `303` redirect to:

- `/app/entries?notice=...`

That meant a successful save used the browser fallback navigation path instead of staying in the active section UI. The success redirect also did not include the submitted section as scoped context, so the browser could land at the top-level Entries route with a global notice query instead of preserving the section flow.

This was not an OpenAI issue, not a Supabase persistence issue, and not a duplicate page issue. The exact cause was a route-handler/native-form redirect path being used for the primary interactive app flow.

## Root Cause: Pending Extraction Not Auto-Processing

Extraction had two separate steps:

1. `POST /app/extract` created or requeued an `extraction_jobs` row.
2. `POST /api/internal/jobs` processed pending jobs by calling `processPendingExtractionJobs()`.

Normal user actions depended on the manual `Run extraction` button to create the job, and then depended on cron or an explicit worker call to process it. If the worker route was not invoked, the section could remain `pending` / `awaiting extraction` even though the app had accepted the source material.

So the broken path was a queue without a guaranteed happy-path processor. Cron remains useful as a fallback, but it was too weak as the normal alpha path.

## Files Changed

- `src/app/app/entries/page.tsx`
- `src/app/app/entries/text/route.ts`
- `src/app/app/entries/text/route.test.ts`
- `src/app/app/entries/upload/route.ts`
- `src/app/app/entries/upload/route.test.ts`
- `src/app/app/extract/route.ts`
- `src/app/app/page.tsx`
- `src/app/app/review/page.tsx`
- `src/app/app/feedback/page.tsx`
- `src/app/login/page.tsx`
- `src/components/entries-mutation-forms.tsx`
- `src/components/extraction-status-poller.tsx`
- `src/lib/extraction/auto.ts`
- `src/lib/mutation-response.ts`
- `scripts/smoke-upload-flow.sh`
- `docs/alpha-test-plan.md`
- `docs/deployment.md`
- `docs/private-alpha-launch-checklist.md`
- `docs/private-alpha-readiness-check-round-5.md`
- `docs/raw-entry-and-auto-extraction-fix-report.md`

## Final Solution

Raw entry and upload forms now submit through an in-app fetch flow. Successful saves return JSON for the enhanced path, update inline status, preserve the current section, refresh server-rendered data, and avoid redirecting the browser to a notice URL.

The route handlers still keep a no-JavaScript fallback, but that fallback now redirects to the section anchor and carries scoped notice metadata instead of a top-level unscoped success page.

Successful raw-entry saves and successful valid uploads now call `queueAutomaticExtractionForSection()`. That helper:

- creates or reuses the durable extraction job through the existing idempotent job API
- schedules `processPendingExtractionJobs()` with Next.js `after()`
- logs automatic processing success or failure
- keeps the existing cron/worker route as a safety fallback

The manual `Run extraction` button was removed from the happy path. Failed jobs still expose a retry action, and that retry now uses the same automatic processing helper instead of only requeueing.

The Entries screen now polls while extraction jobs are `pending` or `processing`, so users can see status move from queued/processing to completed/failed without a dead-end state.

## Why This Is Safe For Alpha

- It does not add a new product feature; it repairs the existing ingestion-to-review loop.
- Durable source records, jobs, candidates, evidence, confidence, and review boundaries remain unchanged.
- Job creation remains idempotent by section and source signature.
- Cron and `/api/internal/jobs` remain in place as a fallback.
- The upload rollback behavior for failed uploads is preserved.
- The no-JavaScript form fallback remains usable, but it is no longer the primary in-app UX.
- The manual extraction control is downgraded to retry-only for failed jobs.

## Verification

Passed on April 11, 2026:

- `npm run lint`
- `npm run typecheck`
- `npm run test`
- `npm run build`
- `npm run smoke:upload-flow`
- `npm run verify:hosted-supabase`

Live browser smoke used `npm run build` plus `PORT=3200 CRON_SECRET=local-worker-secret-1234 npm run start` and a real Playwright Chromium session against `http://localhost:3200`.

The smoke verified:

- saving a raw entry stayed on `/app/entries`
- the enhanced save path did not produce a `notice=` redirect URL
- the current `values` section remained visible
- automatic extraction job status appeared after raw save
- invalid upload stayed in the Entries experience and showed inline rejection
- valid upload stayed in the Entries experience
- valid upload started extraction automatically
- review candidates appeared without pressing a manual extraction button
- Entries later showed completed extraction state
