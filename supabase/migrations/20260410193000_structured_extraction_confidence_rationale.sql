alter table public.memory_candidates
  add column if not exists confidence_rationale text not null
  default 'Imported from an earlier extraction before confidence rationale was stored.';

alter table public.approved_memories
  add column if not exists confidence_rationale text not null
  default 'Imported from an earlier extraction before confidence rationale was stored.';
