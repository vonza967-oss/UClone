create schema if not exists auth;
create schema if not exists storage;

create table if not exists auth.users (
  id uuid primary key
);

create table if not exists storage.buckets (
  id text primary key,
  name text not null,
  public boolean not null default false,
  file_size_limit bigint,
  allowed_mime_types text[]
);

create table if not exists storage.objects (
  id uuid primary key,
  bucket_id text not null,
  name text not null,
  owner uuid
);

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
  content_hash text not null default '',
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
  source_signature text not null default '',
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
  source_entry_id uuid not null references public.raw_entries(id) on delete cascade,
  source_excerpt text not null,
  signal text not null default 'confirmed',
  review_flag text not null default 'standard',
  deduplication_key text not null default '',
  merge_target_memory_id uuid,
  contradiction_memory_ids jsonb not null default '[]'::jsonb,
  needs_user_confirmation boolean not null default true,
  source_record_ids jsonb not null default '[]'::jsonb,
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
  source_entry_id uuid not null references public.raw_entries(id) on delete cascade,
  source_excerpt text not null,
  needs_user_confirmation boolean not null default false,
  source_record_ids jsonb not null default '[]'::jsonb,
  deleted_at timestamptz,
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

create index if not exists uploaded_files_user_section_idx
  on public.uploaded_files (user_id, section, created_at desc);

create index if not exists raw_entries_user_section_idx
  on public.raw_entries (user_id, section, created_at desc);

create index if not exists extraction_jobs_user_created_idx
  on public.extraction_jobs (user_id, created_at desc);

create index if not exists extraction_jobs_user_signature_idx
  on public.extraction_jobs (user_id, section, source_signature, created_at desc);

create index if not exists memory_candidates_user_status_idx
  on public.memory_candidates (user_id, status, created_at desc);

create index if not exists memory_candidates_user_dedupe_idx
  on public.memory_candidates (user_id, deduplication_key, created_at desc);

create index if not exists approved_memories_user_section_idx
  on public.approved_memories (user_id, section, created_at desc);

create index if not exists profile_snapshots_user_latest_idx
  on public.profile_snapshots (user_id, is_latest, created_at desc);

insert into storage.buckets (id, name, public)
values ('uclone-raw-uploads', 'uclone-raw-uploads', false)
on conflict (id) do nothing;

alter table public.raw_entries
  add column if not exists content_hash text not null default '';

alter table public.extraction_jobs
  add column if not exists source_signature text not null default '',
  add column if not exists retry_count integer not null default 0,
  add column if not exists failure_details jsonb not null default '{}'::jsonb;

alter table public.memory_candidates
  add column if not exists signal text not null default 'confirmed',
  add column if not exists review_flag text not null default 'standard',
  add column if not exists deduplication_key text not null default '',
  add column if not exists merge_target_memory_id uuid,
  add column if not exists contradiction_memory_ids jsonb not null default '[]'::jsonb;

alter table public.users enable row level security;
alter table public.uploaded_files enable row level security;
alter table public.raw_entries enable row level security;
alter table public.extraction_jobs enable row level security;
alter table public.memory_candidates enable row level security;
alter table public.approved_memories enable row level security;
alter table public.profile_snapshots enable row level security;
alter table storage.objects enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'users' and policyname = 'users_self_access'
  ) then
    create policy users_self_access
      on public.users
      for all
      to public
      using (id = nullif(current_setting('request.jwt.claim.sub', true), '')::uuid)
      with check (id = nullif(current_setting('request.jwt.claim.sub', true), '')::uuid);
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
      to public
      using (
        bucket_id = 'uclone-raw-uploads'
        and split_part(name, '/', 1) = nullif(current_setting('request.jwt.claim.sub', true), '')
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
      to public
      with check (
        bucket_id = 'uclone-raw-uploads'
        and split_part(name, '/', 1) = nullif(current_setting('request.jwt.claim.sub', true), '')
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
      to public
      using (
        bucket_id = 'uclone-raw-uploads'
        and split_part(name, '/', 1) = nullif(current_setting('request.jwt.claim.sub', true), '')
      )
      with check (
        bucket_id = 'uclone-raw-uploads'
        and split_part(name, '/', 1) = nullif(current_setting('request.jwt.claim.sub', true), '')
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
      to public
      using (
        bucket_id = 'uclone-raw-uploads'
        and split_part(name, '/', 1) = nullif(current_setting('request.jwt.claim.sub', true), '')
      );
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
      to public
      using (user_id = nullif(current_setting('request.jwt.claim.sub', true), '')::uuid)
      with check (user_id = nullif(current_setting('request.jwt.claim.sub', true), '')::uuid);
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
      to public
      using (user_id = nullif(current_setting('request.jwt.claim.sub', true), '')::uuid)
      with check (user_id = nullif(current_setting('request.jwt.claim.sub', true), '')::uuid);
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
      to public
      using (user_id = nullif(current_setting('request.jwt.claim.sub', true), '')::uuid)
      with check (user_id = nullif(current_setting('request.jwt.claim.sub', true), '')::uuid);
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
      to public
      using (user_id = nullif(current_setting('request.jwt.claim.sub', true), '')::uuid)
      with check (user_id = nullif(current_setting('request.jwt.claim.sub', true), '')::uuid);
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
      to public
      using (user_id = nullif(current_setting('request.jwt.claim.sub', true), '')::uuid)
      with check (user_id = nullif(current_setting('request.jwt.claim.sub', true), '')::uuid);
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
      to public
      using (user_id = nullif(current_setting('request.jwt.claim.sub', true), '')::uuid)
      with check (user_id = nullif(current_setting('request.jwt.claim.sub', true), '')::uuid);
  end if;
end $$;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'storage' and tablename = 'objects' and policyname = 'storage_objects_self_access'
  ) then
    create policy storage_objects_self_access
      on storage.objects
      for all
      to public
      using (
        bucket_id = 'uclone-raw-uploads'
        and split_part(name, '/', 1) = nullif(current_setting('request.jwt.claim.sub', true), '')
      )
      with check (
        bucket_id = 'uclone-raw-uploads'
        and split_part(name, '/', 1) = nullif(current_setting('request.jwt.claim.sub', true), '')
      );
  end if;
end $$;
