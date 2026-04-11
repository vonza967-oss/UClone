# Upload Fix Report

Date: 2026-04-11

## Summary

Browser upload is now reliable for the published alpha-safe file types:

- valid UTF-8 `.txt`, `.md`, `.markdown`, `.csv`, and `.json` uploads work in the browser
- invalid uploads fail with a normal inline notice
- the broken `Server action not found.` path is eliminated
- successful uploads still follow the intended V1 flow:
  - storage object write
  - `uploaded_files` metadata row
  - `raw_entries` row
  - manual extraction queueing by section

## Exact root causes

### 1. Valid `.md` uploads were rejected because real browser multipart uploads arrived as `application/octet-stream`

What actually happened:

1. In Chromium, the selected Markdown file surfaced in the browser with `File.type === ""`.
2. Standards-based multipart serialization then emitted the file part with `Content-Type: application/octet-stream`.
3. `validateUpload()` in `src/lib/guardrails.ts` treated any non-empty MIME outside the allowlist as invalid, even when:
   - the extension was allowed
   - the bytes were valid UTF-8 text
4. The route returned the upload-invalid notice path, so valid Markdown was rejected.

Evidence used to trace this:

- real browser repro showed the selected `.md` file had an empty browser MIME
- a local `FormData` serialization of the same empty-typed `.md` file produced:
  - `Content-Type: application/octet-stream`
- the upload route then returned the invalid-type notice instead of persisting the file

### 2. `Server action not found.` was caused by a `307` POST redirect replaying into an app page

What actually happened:

1. `POST /app/entries/upload` returned a redirect through `redirectWithNotice()`.
2. `NextResponse.redirect()` defaults to `307`.
3. With `307`, the browser followed the redirect as another `POST`, not a `GET`.
4. The redirected target was `/app/entries?...`, which is an app page, not a route handler.
5. Next treated that page `POST` like a server-action POST and returned:
   - `404`
   - `x-nextjs-action-not-found: 1`
   - body: `Server action not found.`

Evidence used to trace this:

- real browser trace showed:
  - `POST /app/entries/upload`
  - `307 Location: /app/entries?...`
  - followed by `POST /app/entries?...`
  - returning `404` with `x-nextjs-action-not-found: 1`

## Final fix

### Validation fix

Allowed the browser-generic multipart MIME `application/octet-stream` for already-allowed text-like extensions, while still enforcing:

- supported extension
- size limit
- UTF-8 decoding
- no binary/control-byte payloads
- valid JSON for `.json`

The stored canonical MIME still comes from the supported extension mapping, so persisted metadata stays stable.

### Redirect fix

Changed notice redirects used by POST route handlers from the default redirect behavior to `303 See Other`.

That makes the browser follow the redirect with `GET`, which is the correct production-safe post-submit behavior for app pages.

## Exact files changed

- `src/lib/guardrails.ts`
- `src/lib/http.ts`
- `src/lib/db/client.ts`
- `src/lib/guardrails.test.ts`
- `src/lib/uploads.test.ts`
- `src/lib/data-actions.test.ts`
- `src/lib/http.test.ts`
- `src/app/app/entries/text/route.test.ts`
- `src/lib/schemas.test.ts`
- `scripts/smoke-upload-flow.sh`
- `package.json`

## Why the final fix is production-safe

- It keeps the browser upload on the existing stable route-handler path.
- It does not add new product behavior or hidden automation.
- It accepts only the browser's generic fallback MIME for already-supported extensions.
- Content validation still blocks binary payloads disguised as text uploads.
- Redirects after POST now use the correct `303` semantics for page navigation.
- Storage write, DB metadata write, and raw-entry creation remain unchanged and traceable.
- Extraction remains a separate user-triggered step, which matches V1 scope and the product contract in `AGENTS.md`.

## Remaining upload limitations

- Only UTF-8 `.txt`, `.md`, `.markdown`, `.csv`, and `.json` are supported.
- Maximum upload size remains `5 MB`.
- Upload does not auto-run extraction; the user must still queue extraction for the section.
- No PDF, DOCX, image, OCR, preview, download, or delete flow was added.
- The browser smoke script depends on `CRON_SECRET` so it can drive the existing internal worker route after queueing extraction.
