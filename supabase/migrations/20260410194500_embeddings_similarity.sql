create extension if not exists vector;

alter table public.memory_candidates
  add column if not exists normalized_text text not null default '',
  add column if not exists normalized_text_hash text not null default '',
  add column if not exists normalized_text_embedding vector(1536),
  add column if not exists embedding_status text not null default 'not_requested',
  add column if not exists embedding_error_message text,
  add column if not exists embedding_updated_at timestamptz,
  add column if not exists similarity_suggestions jsonb not null default '[]'::jsonb;

alter table public.approved_memories
  add column if not exists normalized_text text not null default '',
  add column if not exists normalized_text_hash text not null default '',
  add column if not exists normalized_text_embedding vector(1536),
  add column if not exists embedding_status text not null default 'not_requested',
  add column if not exists embedding_error_message text,
  add column if not exists embedding_updated_at timestamptz;

create table if not exists public.embedding_jobs (
  id uuid primary key,
  user_id uuid not null references public.users(id) on delete cascade,
  record_type text not null,
  record_id uuid not null,
  section text not null,
  status text not null default 'pending',
  model text not null,
  normalized_text text not null,
  normalized_text_hash text not null,
  retry_count integer not null default 0,
  available_at timestamptz not null default now(),
  last_attempted_at timestamptz,
  completed_at timestamptz,
  error_message text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.embedding_jobs enable row level security;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'memory_candidates_embedding_status_check'
      and conrelid = 'public.memory_candidates'::regclass
  ) then
    alter table public.memory_candidates
      add constraint memory_candidates_embedding_status_check
      check (embedding_status in ('not_requested', 'pending', 'processing', 'completed', 'failed'));
  end if;
end $$;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'approved_memories_embedding_status_check'
      and conrelid = 'public.approved_memories'::regclass
  ) then
    alter table public.approved_memories
      add constraint approved_memories_embedding_status_check
      check (embedding_status in ('not_requested', 'pending', 'processing', 'completed', 'failed'));
  end if;
end $$;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'embedding_jobs_record_type_check'
      and conrelid = 'public.embedding_jobs'::regclass
  ) then
    alter table public.embedding_jobs
      add constraint embedding_jobs_record_type_check
      check (record_type in ('memory_candidate', 'approved_memory'));
  end if;
end $$;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'embedding_jobs_status_check'
      and conrelid = 'public.embedding_jobs'::regclass
  ) then
    alter table public.embedding_jobs
      add constraint embedding_jobs_status_check
      check (status in ('pending', 'processing', 'completed', 'failed'));
  end if;
end $$;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'embedding_jobs_retry_count_nonnegative'
      and conrelid = 'public.embedding_jobs'::regclass
  ) then
    alter table public.embedding_jobs
      add constraint embedding_jobs_retry_count_nonnegative
      check (retry_count >= 0);
  end if;
end $$;

create unique index if not exists embedding_jobs_record_idx
  on public.embedding_jobs (record_type, record_id);

create index if not exists embedding_jobs_user_status_available_idx
  on public.embedding_jobs (user_id, status, available_at);

create index if not exists embedding_jobs_user_section_status_idx
  on public.embedding_jobs (user_id, section, status, available_at);

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'embedding_jobs' and policyname = 'embedding_jobs_self_access'
  ) then
    create policy embedding_jobs_self_access
      on public.embedding_jobs
      for all
      to public
      using (user_id = nullif(current_setting('request.jwt.claim.sub', true), '')::uuid)
      with check (user_id = nullif(current_setting('request.jwt.claim.sub', true), '')::uuid);
  end if;
end $$;
