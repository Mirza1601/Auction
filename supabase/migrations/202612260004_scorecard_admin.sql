begin;

-- Keep existing dates, order and match numbers. Clients can only sync uploads
-- and manage download preferences. The registry stays private to admins.
create or replace function public.scorecard_admin(op text default 'list', p jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  snapshot jsonb;
begin
  if auth.jwt()->'app_metadata'->>'ratings_admin' is distinct from 'true'
     or op is null or op not in ('list','sync','settings') then
    raise insufficient_privilege;
  end if;
  snapshot := public.manage_days(op,p);
  return jsonb_build_object(
    'updated', snapshot->'updated',
    'registry', snapshot->'registry',
    'latest', snapshot#>>'{days,0,date}',
    'formats', snapshot->'formats',
    'allow', snapshot->'allow'
  );
end $$;
revoke all on function public.scorecard_admin(text,jsonb) from public,anon;
grant execute on function public.scorecard_admin(text,jsonb) to authenticated;
revoke all on function public.manage_days(text,jsonb) from public,anon,authenticated;
notify pgrst,'reload schema';
commit;
