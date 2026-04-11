# Backend Architecture

Updated: 2026-04-10

## Canonical Data Path

UClone Core now uses one canonical user-data access model in real app runtime:

- request-scoped Supabase SSR client
- authenticated user session from Supabase Auth cookies
- row-level security enforced on `public.*` tables
- private Storage policies enforced on the `uclone-raw-uploads` bucket

This is true in both local development and deployed runtime.

The app no longer chooses between a local Drizzle runtime path and a deployed admin REST path for ordinary user flows.

## What Uses Which Client

User-facing reads and writes:

- module entrypoint: [src/lib/data.ts](/Users/matepetki/Documents/UCLONE/src/lib/data.ts)
- runtime implementation: [src/lib/data-supabase.ts](/Users/matepetki/Documents/UCLONE/src/lib/data-supabase.ts)
- auth/session guard: [src/lib/supabase/user.ts](/Users/matepetki/Documents/UCLONE/src/lib/supabase/user.ts)
- storage uploads: [src/lib/uploads.ts](/Users/matepetki/Documents/UCLONE/src/lib/uploads.ts)

These paths use the signed-in user's own Supabase session and re-check that the requested `userId` matches the authenticated user before reading or writing.
Uploads now validate extension, MIME compatibility, and UTF-8/text content on the server before any storage write is attempted. The storage write itself uses the signed-in user's storage session, not the service role.

Multi-step review/profile mutations on the Supabase runtime path now use small Postgres RPC transaction boundaries:

- `uclone_approve_candidate`
- `uclone_merge_candidate_into_memory`
- `uclone_create_profile_snapshot`

Privileged or background-only operations:

- service-role client: [src/lib/supabase/admin.ts](/Users/matepetki/Documents/UCLONE/src/lib/supabase/admin.ts)
- allowed usage only:
  - durable extraction worker processing
  - embedding job processing
  - seeded/demo or operator-driven maintenance flows
  - test reset / cleanup flows that remove already-owned storage objects server-side

The service-role client must not be used for normal user-facing CRUD.

## Local Development

Local development should run against the local Supabase stack:

1. `npm run supabase:start`
2. `npm run supabase:env`
3. `npm run db:migrate:local`
4. `npm run db:seed`
5. `npm run dev`

The browser app then uses the same Supabase Auth, RLS, and Storage behavior as deployment.

## Tests

Unit tests still use the Drizzle + PGlite harness as a test adapter.

That adapter is test-only. It exists so the domain logic can be exercised quickly without a live Supabase instance. It is not a second runtime production path.

## Security Rules

- Every user-facing table access must run through the authenticated Supabase session.
- Every upload path must stay under `{userId}/...`.
- Every upload must pass server-side validation for size, extension, MIME compatibility, and UTF-8/text content before the storage write.
- `uploaded_files` and `raw_entries.uploaded_file_id` links must belong to the same user.
- Auth mismatches fail closed.
- Service-role access stays server-side only.

## Practical Consequences

- Local and deployed app behavior are aligned for auth and data isolation.
- RLS is now the active enforcement layer for normal user-scoped reads and writes.
- Storage isolation is enforced by both bucket policies and app-side path checks.
- Background extraction and embedding follow-up remain server-side only and are treated as privileged support work rather than the canonical user CRUD path.
