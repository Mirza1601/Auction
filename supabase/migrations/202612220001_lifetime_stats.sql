-- Read-only public lifetime stats snapshot (derived from committed, non-voided matches only).
-- Stores ONLY whitelisted display fields: no raw PDFs, file names, raw name text, aliases,
-- scouting priors, rating/price overrides, impact internals, or audit logs.
begin;

create table if not exists public.lifetime_stats (
  id integer primary key check (id = 1),
  matches_counted integer not null default 0,
  settings_json jsonb not null default '{"min_balls_faced_stats":12,"min_balls_bowled_stats":12,"batting_milestone":20,"bowling_haul":2,"lifetime_stats_public":true}'::jsonb,
  stats_json jsonb not null default '{"matchesCounted":0,"players":[],"updatedAt":null}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.lifetime_stats enable row level security;

revoke all on public.lifetime_stats from public, anon, authenticated;
grant select on public.lifetime_stats to anon, authenticated;
grant insert, update, delete on public.lifetime_stats to authenticated;

drop policy if exists lifetime_stats_public_read on public.lifetime_stats;
create policy lifetime_stats_public_read on public.lifetime_stats
  for select to anon, authenticated
  using (
    coalesce((settings_json->>'lifetime_stats_public')::boolean, true) = true
    or (select auth.jwt()->'app_metadata'->>'ratings_admin') = 'true'
  );

drop policy if exists lifetime_stats_admin_write on public.lifetime_stats;
create policy lifetime_stats_admin_write on public.lifetime_stats
  for all to authenticated
  using ((select auth.jwt()->'app_metadata'->>'ratings_admin') = 'true')
  with check ((select auth.jwt()->'app_metadata'->>'ratings_admin') = 'true');

-- Read-only RPC returning whitelisted public stats (respects lifetime_stats_public).
create or replace function public.get_lifetime_stats()
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select case
    when exists (select 1 from public.lifetime_stats where id = 1)
      then (select jsonb_build_object(
        'matchesCounted', s.matches_counted,
        'settings', s.settings_json,
        'updatedAt', s.updated_at,
        'players', coalesce(s.stats_json->'players', '[]'::jsonb)
      ) from public.lifetime_stats s where s.id = 1)
    else jsonb_build_object(
      'matchesCounted', 0,
      'settings', '{"min_balls_faced_stats":12,"min_balls_bowled_stats":12,"batting_milestone":20,"bowling_haul":2,"lifetime_stats_public":true}'::jsonb,
      'updatedAt', null,
      'players', '[]'::jsonb
    )
  end;
$$;

revoke all on function public.get_lifetime_stats() from public;
grant execute on function public.get_lifetime_stats() to anon, authenticated;

commit;
