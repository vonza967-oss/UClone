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

notify pgrst, 'reload schema';
