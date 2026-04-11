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
    where conname = 'profile_snapshots_version_positive'
      and conrelid = 'public.profile_snapshots'::regclass
  ) then
    alter table public.profile_snapshots
      add constraint profile_snapshots_version_positive
      check (version > 0);
  end if;
end $$;

create index if not exists raw_entries_user_content_hash_idx
  on public.raw_entries (user_id, content_hash);

create index if not exists extraction_jobs_user_section_status_idx
  on public.extraction_jobs (user_id, section, status, created_at desc);

create index if not exists memory_candidates_user_section_status_idx
  on public.memory_candidates (user_id, section, status, created_at desc);

create index if not exists memory_candidates_user_source_entry_idx
  on public.memory_candidates (user_id, source_entry_id, created_at desc);

create index if not exists approved_memories_user_source_entry_idx
  on public.approved_memories (user_id, source_entry_id, created_at desc);
