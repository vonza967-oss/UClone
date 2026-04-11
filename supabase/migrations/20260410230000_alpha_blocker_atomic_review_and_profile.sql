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
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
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
