grant usage on schema public to anon, authenticated, service_role;
grant all on all tables in schema public to anon, authenticated, service_role;
grant all on all sequences in schema public to anon, authenticated, service_role;

grant execute on function public.uclone_request_user_id() to authenticated, service_role;
grant execute on function public.uclone_to_facts_json(text) to authenticated, service_role;
grant execute on function public.uclone_distinct_jsonb_array(jsonb) to authenticated, service_role;
grant execute on function public.uclone_approve_candidate(uuid, uuid, text, text, text, real) to authenticated, service_role;
grant execute on function public.uclone_merge_candidate_into_memory(uuid, uuid, text, text, text, real) to authenticated, service_role;
grant execute on function public.uclone_create_profile_snapshot(uuid, text, jsonb, jsonb) to authenticated, service_role;

notify pgrst, 'reload schema';
