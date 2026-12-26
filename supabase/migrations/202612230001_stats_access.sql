begin;
alter table public.lifetime_stats add column if not exists source_hashes text[] not null default '{}';
revoke all on public.lifetime_stats from anon, authenticated, public;

-- Derive the public format from typed records. Unknown fields at any depth are dropped.
create or replace function public.stats_projection(input jsonb) returns jsonb
language sql immutable set search_path='' as $$
select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'name',p.name,'matches',p.matches,
 'batting',(select to_jsonb(a) from jsonb_to_record(p.batting) a(innings int,runs int,balls int,fours int,sixes int,dismissals int,"notOuts" int,"strikeRate" numeric,average numeric,"highestScore" int,"highestNotOut" boolean,"highestLabel" text,milestones int,"boundaryPct" numeric,"lowSample" boolean)),
 'bowling',(select to_jsonb(a) from jsonb_to_record(p.bowling) a("matchesBowled" int,balls int,overs text,runs int,wickets int,economy numeric,average numeric,"strikeRate" numeric,"bestWickets" int,"bestRuns" int,"bestFigures" text,hauls int,"lowSample" boolean)),
 'fielding',(select to_jsonb(a) from jsonb_to_record(p.fielding) a(matches int,catches int,"runOuts" int,stumpings int,contributions int,"perMatch" numeric)),
 'runsSeries',(select coalesce(jsonb_agg(to_jsonb(a)),'[]') from jsonb_to_recordset(p."runsSeries") a(label text,runs int,"notOut" boolean)),
 'wicketsSeries',(select coalesce(jsonb_agg(to_jsonb(a)),'[]') from jsonb_to_recordset(p."wicketsSeries") a(label text,wickets int)),
 'log',(
 select coalesce(jsonb_agg(jsonb_build_object(
 'matchNumber',l."matchNumber",'playedOn',l."playedOn",'teamA',l."teamA",'teamB',l."teamB",'result',l.result,
 'batting',(select coalesce(jsonb_agg(to_jsonb(b)),'[]') from jsonb_to_recordset(l.batting) b(side int,runs int,balls int,fours int,sixes int,"notOut" boolean,"dismissalType" text)),
 'bowling',(select coalesce(jsonb_agg(to_jsonb(w)),'[]') from jsonb_to_recordset(l.bowling) w(side int,balls int,overs text,runs int,wickets int)),
 'fielding',(select to_jsonb(f) from jsonb_to_record(l.fielding) f(catches int,"runOuts" int,stumpings int))
 ) order by l."matchNumber"),'[]')
 from jsonb_to_recordset(p.log) l("matchNumber" int,"playedOn" text,"teamA" text,"teamB" text,result text,batting jsonb,bowling jsonb,fielding jsonb)
))), '[]') from jsonb_to_recordset(input) p(id text,name text,log jsonb,matches int,batting jsonb,bowling jsonb,fielding jsonb,"runsSeries" jsonb,"wicketsSeries" jsonb)
$$;
revoke all on function public.stats_projection(jsonb) from public,anon,authenticated;

create or replace function public.get_lifetime_stats() returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('matchesCounted',matches_counted,'updatedAt',updated_at,
 'players',public.stats_projection(stats_json->'players'))
 from public.lifetime_stats where id=1 and coalesce((settings_json->>'lifetime_stats_public')::boolean,true)
$$;
revoke all on function public.get_lifetime_stats() from public;
grant execute on function public.get_lifetime_stats() to anon,authenticated;

create or replace function public.save_lifetime_stats(payload jsonb, hashes text[]) returns void
language plpgsql security definer set search_path='' as $$
declare n int := (payload->>'matchesCounted')::int;
begin
 if (auth.jwt()->'app_metadata'->>'ratings_admin') is distinct from 'true' then
 raise exception 'Verified admin required' using errcode='42501';
 end if;
 if hashes is null or n is null or n<0 or n>cardinality(hashes) or jsonb_typeof(payload->'players') is distinct from 'array' then
 raise exception 'Invalid stats snapshot';
 end if;
 -- A partial CSV import must never replace the complete history.
 insert into public.lifetime_stats(id,matches_counted,stats_json,source_hashes,updated_at)
 values(1,n,jsonb_build_object('players',public.stats_projection(payload->'players')),hashes,now())
 on conflict(id) do update set matches_counted=excluded.matches_counted,stats_json=excluded.stats_json,
 source_hashes=excluded.source_hashes,updated_at=excluded.updated_at
 where public.lifetime_stats.source_hashes <@ excluded.source_hashes;
 if not found then raise exception 'Load the complete scoresheet export before updating public stats'; end if;
end $$;
revoke all on function public.save_lifetime_stats(jsonb,text[]) from public,anon;
grant execute on function public.save_lifetime_stats(jsonb,text[]) to authenticated;
commit;
