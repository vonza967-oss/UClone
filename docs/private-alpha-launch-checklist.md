# Private Alpha Launch Checklist

Updated: 2026-04-11

## Scope Lock

- V1 only: ingestion, extraction, review, durable memory, profile.
- No replies, chat behavior, automation, reminders, outbound messaging, or agents.
- Do not add new sections beyond the stable V1 section ids.
- Do not treat unreviewed candidates as approved memory.

## Before Inviting Testers

- Confirm target tester list has 3-5 people.
- Pre-provision one Supabase Auth account per tester.
- Send testers the app URL, session length, upload limits, and their assigned credentials through a private channel.
- Prepare one supported upload file for backup.
- Prepare the opening script from `docs/alpha-test-plan.md`.
- Open `docs/tester-feedback-template.md` for notes.
- Confirm `NEXT_PUBLIC_ALPHA_FEEDBACK_URL` opens the real Alpha feedback capture form.

## Environment Checks

Run and record:

- `npm run lint`
- `npm run typecheck`
- `npm run test`
- `npm run test:evaluation`
- `npm run build`
- `npm run verify:hosted-supabase`
- `npm run smoke:alpha-trust`

Do not start sessions if any of these fail.

## Hosted Supabase Checks

- Hosted project is linked to the expected project.
- Migration history is aligned.
- Storage bucket `uclone-raw-uploads` exists.
- Authenticated upload to the user's own prefix works.
- `raw_entries`, `uploaded_files`, `extraction_jobs`, `memory_candidates`, `approved_memories`, and `profile_snapshots` are reachable.
- Required RPCs are reachable:
  - `uclone_approve_candidate`
  - `uclone_merge_candidate_into_memory`
  - `uclone_create_profile_snapshot`

## Tester Task Script

Ask the tester to:

1. Sign in with the pre-provisioned account.
2. Read Overview and state the next step.
3. Add one written or pasted raw entry.
4. Upload one supported text-like file.
5. Confirm extraction starts automatically for one section.
6. Review one candidate using evidence and confidence.
7. Approve, edit, merge, or reject that candidate.
8. Open Profile and confirm only approved memory appears.
9. Open a source link from Profile.
10. Leave feedback through the Alpha feedback link.

## Watch For

- confusion about what each section is for
- missed upload limits
- unclear extraction pending/processing/completed state
- evidence links that testers do not notice
- confidence wording that feels like certainty instead of uncertainty
- profile copy that makes testers think pending candidates are included
- any expectation that the app will reply, message, remind, or act autonomously

## Go Criteria

Proceed with the 3-5 person alpha only if:

- all verification commands pass
- supported browser upload works
- hosted Supabase verifier passes
- the review page clearly displays evidence and confidence
- the profile page states that output comes from approved memory only
- the feedback path is visible from the authenticated app shell and opens the configured form
- public self-registration is not presented as the normal alpha route

## Stop Criteria

Pause the alpha if:

- sign in, upload, extraction, candidate approval, or profile view fails for a supported flow
- profile output includes unapproved candidate memory
- testers cannot find evidence/source links without direct guidance
- testers repeatedly interpret the product as a chat or automation tool
- logs for core funnel events are missing during completed sessions
