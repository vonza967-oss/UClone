alter table public.memory_candidates
  add column if not exists idempotency_key text;

with ranked_candidates as (
  select
    candidate.id,
    candidate.user_id,
    candidate.section,
    md5(coalesce(job.source_signature, '') || '|' || candidate.deduplication_key) as base_key,
    row_number() over (
      partition by
        candidate.user_id,
        candidate.section,
        md5(coalesce(job.source_signature, '') || '|' || candidate.deduplication_key)
      order by candidate.created_at, candidate.id
    ) as duplicate_rank
  from public.memory_candidates as candidate
  left join public.extraction_jobs as job
    on job.id = candidate.extraction_job_id
)
update public.memory_candidates as candidate
set idempotency_key =
  case
    when ranked_candidates.duplicate_rank = 1 then ranked_candidates.base_key
    else ranked_candidates.base_key || ':' || ranked_candidates.duplicate_rank::text
  end
from ranked_candidates
where candidate.id = ranked_candidates.id
  and coalesce(candidate.idempotency_key, '') = '';

alter table public.memory_candidates
  alter column idempotency_key set not null;

create unique index if not exists memory_candidates_user_section_idempotency_idx
  on public.memory_candidates (user_id, section, idempotency_key);
