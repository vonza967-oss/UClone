# UClone Core

UClone Core is a Next.js web app for building a structured, evidence-backed model of a user.

V1 focuses only on understanding the user:

- users can write, paste, and upload information into structured sections
- all source material is saved as raw entries
- extraction jobs turn raw entries into structured memory candidates
- users can approve, edit, or reject candidates
- a profile dashboard is generated from approved memories only

## Stack

- Next.js 16 + TypeScript + Tailwind CSS 4
- Drizzle-typed Postgres schema
- Embedded PGlite for local Postgres-compatible development by default
- Optional external PostgreSQL via `DATABASE_URL`
- OpenAI Responses API with Structured Outputs through a dedicated service layer
- Vitest for typed unit tests

## Implemented Tables

- `users`
- `raw_entries`
- `uploaded_files`
- `extraction_jobs`
- `memory_candidates`
- `approved_memories`
- `profile_snapshots`

## Product Sections

- `identity`
- `values`
- `communication`
- `preferences`
- `goals`
- `people`
- `work-study`
- `timeline`
- `vault`

## Local Development

1. Install dependencies:

```bash
npm install
```

2. Copy the environment file:

```bash
cp .env.example .env.local
```

3. Start the app:

```bash
npm run dev
```

4. Open [http://localhost:3000](http://localhost:3000) and create an account from the login page.

## Database Notes

- If `DATABASE_URL` is empty, the app uses an embedded PGlite data directory at `.data/pglite`.
- If `DATABASE_URL` is set, the app bootstraps the schema against that PostgreSQL database instead.
- Schema creation is automatic on first request.

## Extraction Modes

The extraction service lives in `src/lib/extraction`.

- `EXTRACTION_PROVIDER=openai` uses the OpenAI Responses API with structured outputs.
- `EXTRACTION_PROVIDER=mock` uses a deterministic local extractor for offline development and tests.
- If `OPENAI_API_KEY` is present and `EXTRACTION_PROVIDER` is unset, the app defaults to OpenAI.

Recommended production setup:

```env
EXTRACTION_PROVIDER=openai
OPENAI_API_KEY=your_key
OPENAI_MODEL=gpt-4o-mini
```

## App Flow

1. Register or sign in.
2. Add raw entries by writing, pasting, or uploading files into any section.
3. Run extraction for a section.
4. Review and approve, edit, or reject memory candidates.
5. Open the profile page to see the latest snapshot generated from approved memories only.

## Scripts

```bash
npm run dev
npm run build
npm run start
npm run lint
npm run typecheck
npm run test
```

## Testing

The current test suite covers:

- typed schema validation
- mock extraction output shape and evidence handling
- profile snapshot generation from approved memories

Run the suite with:

```bash
npm run test
```

## Important Constraints

- no reply drafting
- no task execution
- no sending emails or messages
- no autonomous agents
- every durable memory keeps source evidence and confidence
- durable memory stays editable and deletable
- profile snapshots are derived from approved memories only
