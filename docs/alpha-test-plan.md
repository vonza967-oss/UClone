# UClone Core Private Alpha Test Plan

Updated: 2026-04-11

## Purpose

Run 3-5 private alpha sessions to confirm that a first-time tester can complete the UClone Core loop with minimal founder guidance:

1. sign in with a pre-provisioned tester account
2. add source material by writing, pasting, and uploading
3. let extraction start automatically for saved source material
4. review extracted memory candidates with evidence and confidence visible
5. approve, edit, merge, or reject candidates
6. inspect the profile generated from approved memory only
7. follow source links back to raw evidence

Keep the test inside V1 scope. Do not test chat replies, automation, reminders, outbound messaging, or agent behavior.

## Who To Test With

Use 3-5 people who are willing to share a small amount of real or realistic personal context and think aloud while using an unfinished product.

Good testers:

- understand that this is a private alpha, not a polished public launch
- can complete a 20-30 minute session without multitasking
- are comfortable using a pre-provisioned web app account
- can provide concrete feedback about trust, evidence, and unclear steps
- include at least one less technical user so founder hand-holding risk is visible

Avoid testers who need document formats outside the current upload scope or expect a chatbot/assistant experience.

## Session Setup

Before each session:

- confirm the hosted app is using the hosted Supabase project
- confirm `npm run verify:hosted-supabase` passed for the target environment
- confirm the tester's Supabase Auth account is pre-provisioned and sign-in has been verified
- confirm `NEXT_PUBLIC_ALPHA_FEEDBACK_URL` opens the real feedback capture form
- keep a supported upload file ready: `.txt`, `.md`, `.markdown`, `.csv`, or `.json`, UTF-8, under `5 MB`
- prepare one short written or pasted source item
- open `docs/tester-feedback-template.md` for note-taking
- tell the tester that the product stores approved memory only after review

Suggested opening script:

> UClone Core helps you collect source material, extract memory candidates, review them, and generate a profile from approved memory only. It is not a chat app and it will not send messages or take actions for you. Please think aloud when anything feels unclear.

## Tasks Testers Should Complete

Ask each tester to complete these tasks with as little live guidance as possible:

1. Sign in with the pre-provisioned alpha account.
2. Read the overview and say what they think the next step is.
3. Open Entries and choose one section.
4. Add one written or pasted raw entry with a clear title.
5. Upload one supported text-like file in the same or another section.
6. Confirm extraction starts automatically for the saved section.
7. Wait for extraction to complete or use the visible job state to understand what is happening.
8. Open Review and inspect at least one candidate.
9. Use the evidence trail and confidence note to decide whether to approve, edit, merge, or reject.
10. Open Profile and confirm that only approved memory is represented.
11. Open at least one source link from Profile back to Entries.
12. Leave feedback through the Alpha feedback link.

## Feedback To Collect

Capture:

- first point where the tester hesitated
- whether the overview made the core loop understandable
- whether section intake copy made it easy to choose where source material belongs
- whether upload limits and upload success/error states were clear
- whether extraction loading/job states made sense
- whether review made evidence and source links obvious enough
- whether confidence and uncertainty wording helped or confused the decision
- whether the tester understood that approval is required before durable memory exists
- whether the profile felt clearly generated from approved memory only
- whether edit and delete controls felt safe
- what the tester expected the product to do that it intentionally does not do

Record exact quotes when possible.

## Known Limitations

- Supported uploads are UTF-8 `.txt`, `.md`, `.markdown`, `.csv`, and `.json` files under `5 MB`.
- Saving a raw entry or supported upload starts extraction automatically for the relevant section.
- PDF, DOCX, image, OCR, preview, download, and upload delete flows are not part of this alpha.
- Extraction quality depends on concrete, section-specific source material.
- Similarity and contradiction checks are review aids, not proof.
- The product does not reply, send messages, trigger automations, or act as an assistant.
- The profile is not useful until at least one memory candidate has been approved.
- Background extraction depends on the worker route being reachable in the environment.

## Funnel Events To Check

The app emits basic structured product logs for:

- `sign_in`
- `raw_entry_created`
- `upload_started`
- `upload_succeeded`
- `upload_failed`
- `extraction_completed`
- `candidate_approved`
- `profile_viewed`

During the alpha, use these logs only to understand funnel completion and obvious failures. Do not treat them as analytics-quality instrumentation.

## How To Judge The First 5 Sessions

Call the alpha successful enough to continue if:

- at least 4 of 5 testers complete the core loop without founder intervention beyond the opening script
- at least 4 of 5 can explain the difference between raw entry, candidate, approved memory, and profile
- at least 4 of 5 can find evidence/source links during review or profile inspection
- at least 3 of 5 say confidence/uncertainty cues helped them decide what to do
- no tester believes the app is a chat assistant, messaging tool, or automation tool after using it
- no data persistence, upload, extraction, review, or profile blocker appears twice

Pause and fix before inviting more testers if:

- 2 or more testers cannot get through sign in, source entry, upload, extraction, review, and profile
- 2 or more testers approve memory without noticing evidence or confidence
- any tester sees pending candidates presented as approved profile output
- any tester hits a recurring upload or extraction failure inside supported limits
- event logs do not show the expected funnel events for completed sessions
