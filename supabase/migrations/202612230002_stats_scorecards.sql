begin;
create or replace function public.scorecard_projection(input jsonb) returns jsonb
language sql immutable set search_path='' as $$
 select coalesce(jsonb_agg(to_jsonb(c) order by c."matchNumber", c.side),'[]')
 from jsonb_to_recordset(input) c("matchNumber" int,side int,team text,runs int,wickets int,overs text,extras int)
$$;
revoke all on function public.scorecard_projection(jsonb) from public,anon,authenticated;

-- Never send the auction state or the settings and overrides in the publication.
create or replace function public.get_lifetime_stats() returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('matchesCounted',matches_counted,'updatedAt',updated_at,
 'players',public.stats_projection(stats_json->'players'),
 'scorecards',public.scorecard_projection(stats_json->'scorecards'),
 'publication',(
  select jsonb_build_object('status','published','cards',(
   select jsonb_agg(jsonb_build_object('id',c.id,'name',c.name,'overall',c.overall,
     'tags',array_remove(array[initcap(c.tier),case when c.provisional then 'Provisional' end,
                        case when c."pureBatter" then 'Pure batter' end],null)))
   from jsonb_to_recordset(a.state_json #> '{market,publication,cards}')
   c(id text,name text,overall numeric,tier text,provisional boolean,"pureBatter" boolean)))
  from public.auction_state a where a.id=1 and a.state_json #>> '{market,publication,status}'='published'
 ))
 from public.lifetime_stats where id=1 and coalesce((settings_json->>'lifetime_stats_public')::boolean,true)
$$;
revoke all on function public.get_lifetime_stats() from public;
grant execute on function public.get_lifetime_stats() to anon, authenticated;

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
 values(1,n,jsonb_build_object('scorecards',public.scorecard_projection(payload->'scorecards'),'players',public.stats_projection(payload->'players')),hashes,now())
 on conflict(id) do update set matches_counted=excluded.matches_counted,stats_json=excluded.stats_json,
 source_hashes=excluded.source_hashes,updated_at=excluded.updated_at
 where public.lifetime_stats.source_hashes <@ excluded.source_hashes;
 if not found then raise exception 'Load the complete scoresheet export before updating public stats'; end if;
end $$;
revoke all on function public.save_lifetime_stats(jsonb,text[]) from public,anon;
grant execute on function public.save_lifetime_stats(jsonb,text[]) to authenticated;
commit;
