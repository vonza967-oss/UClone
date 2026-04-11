with ranked_jobs as (
  select
    id,
    row_number() over (
      partition by user_id, section, source_signature
      order by updated_at desc, created_at desc, id desc
    ) as duplicate_rank
  from public.extraction_jobs
)
update public.extraction_jobs as job
set source_signature = job.source_signature || ':' || job.id::text
from ranked_jobs
where ranked_jobs.id = job.id
  and ranked_jobs.duplicate_rank > 1;

drop index if exists public.extraction_jobs_user_signature_idx;

create unique index if not exists extraction_jobs_user_section_signature_idx
  on public.extraction_jobs (user_id, section, source_signature);

create index if not exists extraction_jobs_status_updated_idx
  on public.extraction_jobs (status, updated_at, created_at);
