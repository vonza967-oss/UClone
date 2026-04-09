# AGENTS.md

## Project

**Name:** UClone Core

**Mission:** Build a web app that helps users create a structured, evidence-backed model of themselves.

This file is the working brief for humans and coding agents contributing to this repository. Default to the rules here unless a more specific task document overrides them.

## Product Summary

UClone Core lets a user collect personal information, turn that information into structured memory candidates, review those candidates, and generate a profile from approved memory.

The product is not a chat app. It is not an autonomous assistant. It is a user-controlled memory and profile system.

## V1 Scope

### In Scope

- Users can write personal information directly into the app
- Users can paste personal information into the app
- Users can upload personal information into the app
- Information is organized into structured sections
- The system extracts structured memory candidates from user-provided data
- Users can review extracted memories before they become durable memory
- Users can approve, edit, or reject each memory candidate
- A profile is generated from approved memory

### Out of Scope

- No replies
- No automation
- No sending messages
- No agents

If a proposed feature adds assistant behavior, proactive outreach, autonomous workflows, or message delivery, it is out of scope for V1.

## Core Product Principles

- User control first: nothing becomes long-term memory without a clear review path
- Evidence over inference: memories must be grounded in source material
- Structured over vague: prefer explicit schemas and typed records over freeform blobs
- Editable by default: every durable memory must support user edits and deletion
- Database as source of truth: long-term memory must live in the database, not only in prompts, caches, or vector stores
- Transparent confidence: extracted memories must carry confidence and evidence so users can judge reliability

## Required Sections

V1 must support these sections:

- `identity`
- `values`
- `communication`
- `preferences`
- `goals`
- `people`
- `work-study`
- `timeline`
- `vault`

These section ids should stay stable across frontend, backend, API contracts, and database records unless there is a deliberate migration plan.

## Functional Flow

### 1. Ingestion

Users provide data by:

- writing
- pasting
- uploading

Each input should be associated with:

- a user
- a section
- the raw source content or uploaded asset reference
- timestamps
- metadata needed for traceability

### 2. Extraction

The system processes user-provided data and proposes structured memory candidates.

Extraction must:

- use the OpenAI Responses API
- use structured JSON outputs
- produce schema-valid memory candidates
- attach source evidence for each candidate
- attach a confidence value for each candidate

### 3. Review

Users review memory candidates and can:

- approve
- edit
- reject

Review UX should make evidence visible and preserve the distinction between proposed memory and approved memory.

### 4. Durable Memory

Approved memories become long-term memory stored in the database.

Every stored memory must:

- be editable
- be deletable
- preserve source evidence
- preserve confidence
- remain attributable to the source material it came from

### 5. Profile Generation

A user profile is generated from approved memory only.

Do not generate the canonical profile from unreviewed candidate memory unless a task explicitly introduces a clearly labeled draft mode.

## Technical Rules

These are non-negotiable unless explicitly changed by product direction:

- Use the OpenAI Responses API
- Use structured JSON outputs for extraction
- Store all long-term memory in the database
- Every memory must include source evidence and confidence
- Every memory must be editable and deletable

## Data Model Expectations

The exact schema can evolve, but the domain model should include the following concepts.

### Source Records

Represents raw user-provided material.

Suggested properties:

- `id`
- `user_id`
- `section`
- `source_type` such as `text`, `paste`, or `upload`
- `raw_content` or file reference
- `created_at`
- `updated_at`

### Memory Candidates

Represents extracted proposals awaiting user decision.

Suggested properties:

- `id`
- `user_id`
- `section`
- `title` or short label
- `content` or structured payload
- `evidence`
- `confidence`
- `status` such as `pending`, `approved`, `rejected`
- `source_record_ids`
- `created_at`
- `updated_at`

### Approved Memories

Represents durable long-term memory.

Suggested properties:

- `id`
- `user_id`
- `section`
- `content` or structured payload
- `evidence`
- `confidence`
- `source_record_ids`
- `created_at`
- `updated_at`
- `deleted_at` for soft-delete support if used

### Profiles

Represents a generated profile view derived from approved memory.

Suggested properties:

- `id`
- `user_id`
- `version`
- `content`
- `generated_from_memory_version` or equivalent provenance link
- `created_at`

## Extraction Contract Guidance

When implementing extraction:

- define explicit schemas per section where practical
- keep outputs stable and machine-validated
- prefer nullable structured fields over unbounded prose
- include evidence snippets or references that point back to the source material
- include confidence at the memory level at minimum
- reject or flag unsupported output rather than silently coercing malformed model responses

Do not rely on loose text parsing when structured JSON output can enforce the contract directly.

## UX Guidance

- Make the review step central, not hidden
- Show users why a memory was extracted
- Let users fix wording before approval
- Keep deletion straightforward and reversible if the product supports undo
- Distinguish clearly between source data, candidate memory, approved memory, and generated profile

## Architecture Guidance

- Keep ingestion, extraction, review, memory storage, and profile generation as separate concerns
- Design APIs and services so extraction can be retried without corrupting durable memory
- Make provenance easy to trace from profile to memory to source
- Avoid hidden state in prompts; the database should contain the durable application state
- Prefer idempotent background-safe operations even if V1 does not yet introduce automation

## Non-Goals for Contributors

Do not introduce:

- chat reply systems
- autonomous agent behavior
- outbound messaging flows
- proactive reminders
- automated follow-up actions
- hidden memory writes without user review

If a task seems adjacent to any of the above, pause and verify whether it belongs in a later phase rather than V1.

## Definition of Done

A feature is not complete unless it respects the product contract above. In particular:

- extracted memories are structured
- memories include evidence
- memories include confidence
- durable memory is stored in the database
- users can edit durable memory
- users can delete durable memory
- approved memory and unapproved candidates are not conflated

## Default Build Direction

Unless later documents say otherwise, optimize for:

- correctness of structured extraction
- clear review workflows
- durable provenance
- simple, inspectable system design

Favor boring, maintainable implementation choices over clever ones. Reliability and traceability matter more than novelty.

## Local Framework Note

This repo uses a recent Next.js release. Before introducing framework-specific patterns that could have changed, verify the local package APIs in `node_modules` rather than relying on memory alone.
