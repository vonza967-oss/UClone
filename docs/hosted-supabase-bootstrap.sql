-- Hosted Supabase bootstrap and reconciliation for UClone Core.
-- Safe for the SQL Editor: it does not create auth.users or touch storage.objects.

do $$
begin
  create extension if not exists vector with schema extensions;
exception
  when others then
    null;
end $$;

create table if not exists public.users (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null,
  email text not null unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.uploaded_files (
  id uuid primary key,
  user_id uuid not null references public.users(id) on delete cascade,
  section text not null,
  bucket_name text not null,
  original_name text not null,
  stored_name text not null,
  mime_type text not null,
  byte_size integer not null,
  storage_path text not null,
  extracted_text text,
  created_at timestamptz not null default now()
);

create table if not exists public.raw_entries (
  id uuid primary key,
  user_id uuid not null references public.users(id) on delete cascade,
  section text not null,
  input_method text not null,
  title text not null,
  content_text text not null,
  content_hash text not null,
  uploaded_file_id uuid references public.uploaded_files(id) on delete set null,
  metadata jsonb not null default '{}'::jsonb,
  last_extracted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.extraction_jobs (
  id uuid primary key,
  user_id uuid not null references public.users(id) on delete cascade,
  section text not null,
  status text not null,
  model text not null,
  source_signature text not null,
  raw_entry_ids jsonb not null default '[]'::jsonb,
  candidate_count integer not null default 0,
  retry_count integer not null default 0,
  error_message text,
  failure_details jsonb not null default '{}'::jsonb,
  result_summary jsonb not null default '{}'::jsonb,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.memory_candidates (
  id uuid primary key,
  user_id uuid not null references public.users(id) on delete cascade,
  extraction_job_id uuid not null references public.extraction_jobs(id) on delete cascade,
  section text not null,
  status text not null,
  kind text not null,
  label text not null,
  value text not null,
  summary text not null,
  facts jsonb not null default '[]'::jsonb,
  evidence jsonb not null default '[]'::jsonb,
  confidence real not null,
  confidence_rationale text not null,
  source_entry_id uuid not null references public.raw_entries(id) on delete cascade,
  source_excerpt text not null,
  signal text not null default 'confirmed',
  review_flag text not null default 'standard',
  deduplication_key text not null,
  idempotency_key text not null,
  merge_target_memory_id uuid,
  contradiction_memory_ids jsonb not null default '[]'::jsonb,
  needs_user_confirmation boolean not null default true,
  source_record_ids jsonb not null default '[]'::jsonb,
  normalized_text text not null default '',
  normalized_text_hash text not null default '',
  embedding_status text not null default 'not_requested',
  embedding_error_message text,
  embedding_updated_at timestamptz,
  similarity_suggestions jsonb not null default '[]'::jsonb,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.approved_memories (
  id uuid primary key,
  user_id uuid not null references public.users(id) on delete cascade,
  memory_candidate_id uuid references public.memory_candidates(id) on delete set null,
  section text not null,
  kind text not null,
  label text not null,
  value text not null,
  summary text not null,
  facts jsonb not null default '[]'::jsonb,
  evidence jsonb not null default '[]'::jsonb,
  confidence real not null,
  confidence_rationale text not null,
  source_entry_id uuid not null references public.raw_entries(id) on delete cascade,
  source_excerpt text not null,
  needs_user_confirmation boolean not null default false,
  source_record_ids jsonb not null default '[]'::jsonb,
  normalized_text text not null default '',
  normalized_text_hash text not null default '',
  embedding_status text not null default 'not_requested',
  embedding_error_message text,
  embedding_updated_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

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

create table if not exists public.profile_snapshots (
  id uuid primary key,
  user_id uuid not null references public.users(id) on delete cascade,
  version integer not null,
  source_signature text not null,
  snapshot jsonb not null,
  generated_from_memory_ids jsonb not null default '[]'::jsonb,
  is_latest boolean not null default true,
  created_at timestamptz not null default now()
);

do $$
begin
  if exists (select 1 from pg_extension where extname = 'vector') then
    if not exists (
      select 1
      from information_schema.columns
      where table_schema = 'public'
        and table_name = 'memory_candidates'
        and column_name = 'normalized_text_embedding'
    ) then
      alter table public.memory_candidates
        add column normalized_text_embedding extensions.vector(1536);
    end if;

    if not exists (
      select 1
      from information_schema.columns
      where table_schema = 'public'
        and table_name = 'approved_memories'
        and column_name = 'normalized_text_embedding'
    ) then
      alter table public.approved_memories
        add column normalized_text_embedding extensions.vector(1536);
    end if;
  end if;
end $$;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'users_name_not_blank'
      and conrelid = 'public.users'::regclass
  ) then
    alter table public.users
      add constraint users_name_not_blank
      check (length(btrim(name)) > 0);
  end if;
end $$;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'users_email_not_blank'
      and conrelid = 'public.users'::regclass
  ) then
    alter table public.users
      add constraint users_email_not_blank
      check (length(btrim(email)) > 0);
  end if;
end $$;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'uploaded_files_section_check'
      and conrelid = 'public.uploaded_files'::regclass
  ) then
    alter table public.uploaded_files
      add constraint uploaded_files_section_check
      check (
        section in (
          'identity',
          'values',
          'communication',
          'preferences',
          'goals',
          'people',
          'work-study',
          'timeline',
          'vault'
        )
      );
  end if;
end $$;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'uploaded_files_byte_size_nonnegative'
      and conrelid = 'public.uploaded_files'::regclass
  ) then
    alter table public.uploaded_files
      add constraint uploaded_files_byte_size_nonnegative
      check (byte_size >= 0);
  end if;
end $$;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'raw_entries_section_check'
      and conrelid = 'public.raw_entries'::regclass
  ) then
    alter table public.raw_entries
      add constraint raw_entries_section_check
      check (
        section in (
          'identity',
          'values',
          'communication',
          'preferences',
          'goals',
          'people',
          'work-study',
          'timeline',
          'vault'
        )
      );
  end if;
end $$;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'raw_entries_input_method_check'
      and conrelid = 'public.raw_entries'::regclass
  ) then
    alter table public.raw_entries
      add constraint raw_entries_input_method_check
      check (input_method in ('write', 'paste', 'upload'));
  end if;
end $$;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'raw_entries_title_not_blank'
      and conrelid = 'public.raw_entries'::regclass
  ) then
    alter table public.raw_entries
      add constraint raw_entries_title_not_blank
      check (length(btrim(title)) > 0);
  end if;
end $$;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'raw_entries_content_text_not_blank'
      and conrelid = 'public.raw_entries'::regclass
  ) then
    alter table public.raw_entries
      add constraint raw_entries_content_text_not_blank
      check (length(btrim(content_text)) > 0);
  end if;
end $$;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'extraction_jobs_section_check'
      and conrelid = 'public.extraction_jobs'::regclass
  ) then
    alter table public.extraction_jobs
      add constraint extraction_jobs_section_check
      check (
        section in (
          'identity',
          'values',
          'communication',
          'preferences',
          'goals',
          'people',
          'work-study',
          'timeline',
          'vault'
        )
      );
  end if;
end $$;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'extraction_jobs_status_check'
      and conrelid = 'public.extraction_jobs'::regclass
  ) then
    alter table public.extraction_jobs
      add constraint extraction_jobs_status_check
      check (status in ('pending', 'processing', 'completed', 'failed'));
  end if;
end $$;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'extraction_jobs_candidate_count_nonnegative'
      and conrelid = 'public.extraction_jobs'::regclass
  ) then
    alter table public.extraction_jobs
      add constraint extraction_jobs_candidate_count_nonnegative
      check (candidate_count >= 0);
  end if;
end $$;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'extraction_jobs_retry_count_nonnegative'
      and conrelid = 'public.extraction_jobs'::regclass
  ) then
    alter table public.extraction_jobs
      add constraint extraction_jobs_retry_count_nonnegative
      check (retry_count >= 0);
  end if;
end $$;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'memory_candidates_section_check'
      and conrelid = 'public.memory_candidates'::regclass
  ) then
    alter table public.memory_candidates
      add constraint memory_candidates_section_check
      check (
        section in (
          'identity',
          'values',
          'communication',
          'preferences',
          'goals',
          'people',
          'work-study',
          'timeline',
          'vault'
        )
      );
  end if;
end $$;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'memory_candidates_status_check'
      and conrelid = 'public.memory_candidates'::regclass
  ) then
    alter table public.memory_candidates
      add constraint memory_candidates_status_check
      check (status in ('pending', 'approved', 'rejected'));
  end if;
end $$;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'memory_candidates_kind_check'
      and conrelid = 'public.memory_candidates'::regclass
  ) then
    alter table public.memory_candidates
      add constraint memory_candidates_kind_check
      check (
        kind in (
          'fact',
          'preference',
          'goal',
          'person',
          'relationship',
          'project',
          'event',
          'habit',
          'value',
          'boundary',
          'tone_pattern',
          'uncertainty'
        )
      );
  end if;
end $$;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'memory_candidates_signal_check'
      and conrelid = 'public.memory_candidates'::regclass
  ) then
    alter table public.memory_candidates
      add constraint memory_candidates_signal_check
      check (signal in ('confirmed', 'tentative', 'open_question'));
  end if;
end $$;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'memory_candidates_review_flag_check'
      and conrelid = 'public.memory_candidates'::regclass
  ) then
    alter table public.memory_candidates
      add constraint memory_candidates_review_flag_check
      check (review_flag in ('standard', 'duplicate', 'contradiction', 'uncertain'));
  end if;
end $$;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'memory_candidates_confidence_range'
      and conrelid = 'public.memory_candidates'::regclass
  ) then
    alter table public.memory_candidates
      add constraint memory_candidates_confidence_range
      check (confidence >= 0 and confidence <= 1);
  end if;
end $$;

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
    where conname = 'approved_memories_section_check'
      and conrelid = 'public.approved_memories'::regclass
  ) then
    alter table public.approved_memories
      add constraint approved_memories_section_check
      check (
        section in (
          'identity',
          'values',
          'communication',
          'preferences',
          'goals',
          'people',
          'work-study',
          'timeline',
          'vault'
        )
      );
  end if;
end $$;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'approved_memories_kind_check'
      and conrelid = 'public.approved_memories'::regclass
  ) then
    alter table public.approved_memories
      add constraint approved_memories_kind_check
      check (
        kind in (
          'fact',
          'preference',
          'goal',
          'person',
          'relationship',
          'project',
          'event',
          'habit',
          'value',
          'boundary',
          'tone_pattern',
          'uncertainty'
        )
      );
  end if;
end $$;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'approved_memories_confidence_range'
      and conrelid = 'public.approved_memories'::regclass
  ) then
    alter table public.approved_memories
      add constraint approved_memories_confidence_range
      check (confidence >= 0 and confidence <= 1);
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

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'profile_snapshots_version_positive'
      and conrelid = 'public.profile_snapshots'::regclass
  ) then
    alter table public.profile_snapshots
      add constraint profile_snapshots_version_positive
      check (version > 0);
  end if;
end $$;

create index if not exists uploaded_files_user_section_idx
  on public.uploaded_files (user_id, section, created_at desc);

create index if not exists raw_entries_user_section_idx
  on public.raw_entries (user_id, section, created_at desc);

create index if not exists raw_entries_user_content_hash_idx
  on public.raw_entries (user_id, content_hash);

create index if not exists extraction_jobs_user_created_idx
  on public.extraction_jobs (user_id, created_at desc);

create index if not exists extraction_jobs_status_updated_idx
  on public.extraction_jobs (status, updated_at desc, created_at desc);

create index if not exists extraction_jobs_user_section_status_idx
  on public.extraction_jobs (user_id, section, status, created_at desc);

create unique index if not exists extraction_jobs_user_section_signature_idx
  on public.extraction_jobs (user_id, section, source_signature);

create index if not exists memory_candidates_user_status_idx
  on public.memory_candidates (user_id, status, created_at desc);

create index if not exists memory_candidates_user_section_status_idx
  on public.memory_candidates (user_id, section, status, created_at desc);

create index if not exists memory_candidates_user_source_entry_idx
  on public.memory_candidates (user_id, source_entry_id, created_at desc);

create unique index if not exists memory_candidates_user_section_idempotency_idx
  on public.memory_candidates (user_id, section, idempotency_key);

create index if not exists approved_memories_user_section_idx
  on public.approved_memories (user_id, section, created_at desc);

create index if not exists approved_memories_user_source_entry_idx
  on public.approved_memories (user_id, source_entry_id, created_at desc);

create unique index if not exists embedding_jobs_record_idx
  on public.embedding_jobs (record_type, record_id);

create index if not exists embedding_jobs_user_status_available_idx
  on public.embedding_jobs (user_id, status, available_at);

create index if not exists embedding_jobs_user_section_status_idx
  on public.embedding_jobs (user_id, section, status, available_at);

create index if not exists profile_snapshots_user_latest_idx
  on public.profile_snapshots (user_id, is_latest, created_at desc);

create unique index if not exists approved_memories_memory_candidate_unique_idx
  on public.approved_memories (memory_candidate_id)
  where memory_candidate_id is not null;

create unique index if not exists profile_snapshots_user_single_latest_idx
  on public.profile_snapshots (user_id)
  where is_latest = true;

create or replace function public.uclone_request_user_id()
returns uuid
language sql
stable
as $$
  select coalesce(
    auth.uid(),
    nullif(current_setting('request.jwt.claim.sub', true), '')::uuid,
    nullif(
      coalesce(
        current_setting('request.jwt.claims', true)::jsonb ->> 'sub',
        ''
      ),
      ''
    )::uuid
  );
$$;

create or replace function public.uclone_to_facts_json(p_value text)
returns jsonb
language sql
immutable
as $$
  select coalesce(
    to_jsonb(
      array(
        select regexp_replace(btrim(line), '^- ', '')
        from unnest(
          regexp_split_to_array(
            replace(coalesce(p_value, ''), E'\r', ''),
            E'\n'
          )
        ) as line
        where btrim(line) <> ''
      )
    ),
    '[]'::jsonb
  );
$$;

create or replace function public.uclone_distinct_jsonb_array(p_values jsonb)
returns jsonb
language sql
immutable
as $$
  with expanded as (
    select value, min(ord) as first_ord
    from jsonb_array_elements(coalesce(p_values, '[]'::jsonb)) with ordinality as items(value, ord)
    group by value
  )
  select coalesce(jsonb_agg(value order by first_ord), '[]'::jsonb)
  from expanded;
$$;

create or replace function public.uclone_approve_candidate(
  p_candidate_id uuid,
  p_memory_id uuid,
  p_kind text,
  p_label text,
  p_value text,
  p_confidence real
)
returns table (
  memory_id uuid,
  candidate_id uuid,
  section text,
  approval_mode text
)
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_user_id uuid := public.uclone_request_user_id();
  v_candidate public.memory_candidates%rowtype;
  v_existing_memory public.approved_memories%rowtype;
  v_now timestamptz := now();
  v_confidence_rationale text;
begin
  if v_user_id is null then
    raise exception 'Please sign in first.';
  end if;

  select *
  into v_candidate
  from public.memory_candidates
  where id = p_candidate_id
    and user_id = v_user_id
  for update;

  if not found then
    raise exception 'Candidate not found.';
  end if;

  if v_candidate.status not in ('pending', 'approved') then
    raise exception 'Candidate is no longer available for approval.';
  end if;

  v_confidence_rationale :=
    case
      when p_confidence = v_candidate.confidence then v_candidate.confidence_rationale
      else 'Reviewer adjusted the confidence during approval.'
    end;

  update public.memory_candidates
  set
    status = 'approved',
    kind = p_kind,
    label = p_label,
    value = p_value,
    summary = p_value,
    facts = public.uclone_to_facts_json(p_value),
    confidence = p_confidence,
    confidence_rationale = v_confidence_rationale,
    signal = case when p_confidence < 0.7 then 'tentative' else 'confirmed' end,
    review_flag = case when p_confidence < 0.7 then 'uncertain' else 'standard' end,
    needs_user_confirmation = false,
    reviewed_at = v_now,
    updated_at = v_now
  where id = v_candidate.id;

  select *
  into v_existing_memory
  from public.approved_memories
  where user_id = v_user_id
    and memory_candidate_id = v_candidate.id
  for update;

  if found then
    update public.approved_memories
    set
      kind = p_kind,
      label = p_label,
      value = p_value,
      summary = p_value,
      facts = public.uclone_to_facts_json(p_value),
      confidence = p_confidence,
      confidence_rationale = v_confidence_rationale,
      needs_user_confirmation = false,
      deleted_at = null,
      updated_at = v_now
    where id = v_existing_memory.id;

    return query
    select v_existing_memory.id, v_candidate.id, v_candidate.section, 'restore_existing'::text;
    return;
  end if;

  memory_id := p_memory_id;

  insert into public.approved_memories (
    id,
    user_id,
    memory_candidate_id,
    section,
    kind,
    label,
    value,
    summary,
    facts,
    evidence,
    confidence,
    confidence_rationale,
    source_entry_id,
    source_excerpt,
    needs_user_confirmation,
    source_record_ids,
    deleted_at,
    created_at,
    updated_at
  )
  values (
    memory_id,
    v_user_id,
    v_candidate.id,
    v_candidate.section,
    p_kind,
    p_label,
    p_value,
    p_value,
    public.uclone_to_facts_json(p_value),
    v_candidate.evidence,
    p_confidence,
    v_confidence_rationale,
    v_candidate.source_entry_id,
    v_candidate.source_excerpt,
    false,
    v_candidate.source_record_ids,
    null,
    v_now,
    v_now
  );

  return query
  select memory_id, v_candidate.id, v_candidate.section, 'new_memory'::text;
end;
$$;

create or replace function public.uclone_merge_candidate_into_memory(
  p_candidate_id uuid,
  p_target_memory_id uuid,
  p_kind text,
  p_label text,
  p_value text,
  p_confidence real
)
returns table (
  candidate_id uuid,
  target_memory_id uuid,
  section text
)
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_user_id uuid := public.uclone_request_user_id();
  v_candidate public.memory_candidates%rowtype;
  v_target_memory public.approved_memories%rowtype;
  v_now timestamptz := now();
  v_confidence_rationale text;
begin
  if v_user_id is null then
    raise exception 'Please sign in first.';
  end if;

  select *
  into v_candidate
  from public.memory_candidates
  where id = p_candidate_id
    and user_id = v_user_id
  for update;

  if not found then
    raise exception 'Candidate not found.';
  end if;

  if v_candidate.status not in ('pending', 'approved') then
    raise exception 'Candidate is no longer available for merge.';
  end if;

  if v_candidate.status = 'approved'
    and v_candidate.merge_target_memory_id is not null
    and v_candidate.merge_target_memory_id <> p_target_memory_id then
    raise exception 'Candidate has already been merged into a different approved memory.';
  end if;

  select *
  into v_target_memory
  from public.approved_memories
  where id = p_target_memory_id
    and user_id = v_user_id
    and deleted_at is null
  for update;

  if not found then
    raise exception 'Merge target not found.';
  end if;

  if v_candidate.section <> v_target_memory.section then
    raise exception 'Candidates can only merge into approved memory from the same section.';
  end if;

  v_confidence_rationale :=
    case
      when p_confidence = v_candidate.confidence then v_candidate.confidence_rationale
      else 'Reviewer adjusted the confidence during merge.'
    end;

  update public.memory_candidates
  set
    status = 'approved',
    kind = p_kind,
    label = p_label,
    value = p_value,
    summary = p_value,
    facts = public.uclone_to_facts_json(p_value),
    confidence = p_confidence,
    confidence_rationale = v_confidence_rationale,
    signal = case when p_confidence < 0.7 then 'tentative' else 'confirmed' end,
    review_flag = 'duplicate',
    merge_target_memory_id = v_target_memory.id,
    needs_user_confirmation = false,
    reviewed_at = v_now,
    updated_at = v_now
  where id = v_candidate.id;

  update public.approved_memories
  set
    kind = p_kind,
    label = p_label,
    value = p_value,
    summary = p_value,
    facts = public.uclone_distinct_jsonb_array(
      coalesce(v_target_memory.facts, '[]'::jsonb)
      || coalesce(v_candidate.facts, '[]'::jsonb)
      || public.uclone_to_facts_json(p_value)
    ),
    evidence = public.uclone_distinct_jsonb_array(
      coalesce(v_target_memory.evidence, '[]'::jsonb)
      || coalesce(v_candidate.evidence, '[]'::jsonb)
    ),
    confidence = p_confidence,
    confidence_rationale = v_confidence_rationale,
    source_excerpt = v_target_memory.source_excerpt,
    source_record_ids = public.uclone_distinct_jsonb_array(
      coalesce(v_target_memory.source_record_ids, '[]'::jsonb)
      || coalesce(v_candidate.source_record_ids, '[]'::jsonb)
    ),
    updated_at = v_now
  where id = v_target_memory.id;

  return query
  select v_candidate.id, v_target_memory.id, v_candidate.section;
end;
$$;

create or replace function public.uclone_create_profile_snapshot(
  p_snapshot_id uuid,
  p_source_signature text,
  p_snapshot jsonb,
  p_generated_from_memory_ids jsonb
)
returns public.profile_snapshots
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_user_id uuid := public.uclone_request_user_id();
  v_latest_snapshot public.profile_snapshots%rowtype;
  v_result public.profile_snapshots%rowtype;
begin
  if v_user_id is null then
    raise exception 'Please sign in first.';
  end if;

  perform pg_advisory_xact_lock(hashtext('uclone_profile_snapshot'), hashtext(v_user_id::text));

  select *
  into v_latest_snapshot
  from public.profile_snapshots
  where user_id = v_user_id
    and is_latest = true
  order by created_at desc
  limit 1
  for update;

  if found and v_latest_snapshot.source_signature = p_source_signature then
    return v_latest_snapshot;
  end if;

  update public.profile_snapshots
  set is_latest = false
  where user_id = v_user_id
    and is_latest = true;

  insert into public.profile_snapshots (
    id,
    user_id,
    version,
    source_signature,
    snapshot,
    generated_from_memory_ids,
    is_latest,
    created_at
  )
  values (
    p_snapshot_id,
    v_user_id,
    case when found then v_latest_snapshot.version + 1 else 1 end,
    p_source_signature,
    p_snapshot,
    coalesce(p_generated_from_memory_ids, '[]'::jsonb),
    true,
    now()
  )
  returning *
  into v_result;

  return v_result;
end;
$$;

grant usage on schema public to anon, authenticated, service_role;
grant all on all tables in schema public to anon, authenticated, service_role;
grant all on all sequences in schema public to anon, authenticated, service_role;
grant execute on function public.uclone_request_user_id() to authenticated, service_role;
grant execute on function public.uclone_to_facts_json(text) to authenticated, service_role;
grant execute on function public.uclone_distinct_jsonb_array(jsonb) to authenticated, service_role;
grant execute on function public.uclone_approve_candidate(uuid, uuid, text, text, text, real) to authenticated, service_role;
grant execute on function public.uclone_merge_candidate_into_memory(uuid, uuid, text, text, text, real) to authenticated, service_role;
grant execute on function public.uclone_create_profile_snapshot(uuid, text, jsonb, jsonb) to authenticated, service_role;

insert into storage.buckets (id, name, public)
values ('uclone-raw-uploads', 'uclone-raw-uploads', false)
on conflict (id) do nothing;

alter table public.users enable row level security;
alter table public.uploaded_files enable row level security;
alter table public.raw_entries enable row level security;
alter table public.extraction_jobs enable row level security;
alter table public.memory_candidates enable row level security;
alter table public.approved_memories enable row level security;
alter table public.embedding_jobs enable row level security;
alter table public.profile_snapshots enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'users' and policyname = 'users_self_access'
  ) then
    create policy users_self_access
      on public.users
      for all
      to authenticated
      using (id = auth.uid())
      with check (id = auth.uid());
  end if;
end $$;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'uploaded_files' and policyname = 'uploaded_files_self_access'
  ) then
    create policy uploaded_files_self_access
      on public.uploaded_files
      for all
      to authenticated
      using (user_id = auth.uid())
      with check (user_id = auth.uid());
  end if;
end $$;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'raw_entries' and policyname = 'raw_entries_self_access'
  ) then
    create policy raw_entries_self_access
      on public.raw_entries
      for all
      to authenticated
      using (user_id = auth.uid())
      with check (user_id = auth.uid());
  end if;
end $$;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'extraction_jobs' and policyname = 'extraction_jobs_self_access'
  ) then
    create policy extraction_jobs_self_access
      on public.extraction_jobs
      for all
      to authenticated
      using (user_id = auth.uid())
      with check (user_id = auth.uid());
  end if;
end $$;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'memory_candidates' and policyname = 'memory_candidates_self_access'
  ) then
    create policy memory_candidates_self_access
      on public.memory_candidates
      for all
      to authenticated
      using (user_id = auth.uid())
      with check (user_id = auth.uid());
  end if;
end $$;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'approved_memories' and policyname = 'approved_memories_self_access'
  ) then
    create policy approved_memories_self_access
      on public.approved_memories
      for all
      to authenticated
      using (user_id = auth.uid())
      with check (user_id = auth.uid());
  end if;
end $$;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'embedding_jobs' and policyname = 'embedding_jobs_self_access'
  ) then
    create policy embedding_jobs_self_access
      on public.embedding_jobs
      for all
      to authenticated
      using (user_id = auth.uid())
      with check (user_id = auth.uid());
  end if;
end $$;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'profile_snapshots' and policyname = 'profile_snapshots_self_access'
  ) then
    create policy profile_snapshots_self_access
      on public.profile_snapshots
      for all
      to authenticated
      using (user_id = auth.uid())
      with check (user_id = auth.uid());
  end if;
end $$;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'storage' and tablename = 'objects' and policyname = 'storage_objects_select_own'
  ) then
    create policy storage_objects_select_own
      on storage.objects
      for select
      to authenticated
      using (
        bucket_id = 'uclone-raw-uploads'
        and split_part(name, '/', 1) = auth.uid()::text
      );
  end if;
end $$;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'storage' and tablename = 'objects' and policyname = 'storage_objects_insert_own'
  ) then
    create policy storage_objects_insert_own
      on storage.objects
      for insert
      to authenticated
      with check (
        bucket_id = 'uclone-raw-uploads'
        and split_part(name, '/', 1) = auth.uid()::text
      );
  end if;
end $$;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'storage' and tablename = 'objects' and policyname = 'storage_objects_update_own'
  ) then
    create policy storage_objects_update_own
      on storage.objects
      for update
      to authenticated
      using (
        bucket_id = 'uclone-raw-uploads'
        and split_part(name, '/', 1) = auth.uid()::text
      )
      with check (
        bucket_id = 'uclone-raw-uploads'
        and split_part(name, '/', 1) = auth.uid()::text
      );
  end if;
end $$;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'storage' and tablename = 'objects' and policyname = 'storage_objects_delete_own'
  ) then
    create policy storage_objects_delete_own
      on storage.objects
      for delete
      to authenticated
      using (
        bucket_id = 'uclone-raw-uploads'
        and split_part(name, '/', 1) = auth.uid()::text
      );
  end if;
end $$;

notify pgrst, 'reload schema';
