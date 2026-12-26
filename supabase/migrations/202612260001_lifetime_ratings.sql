begin;
-- Never send the auction state or the settings and overrides in the publication.
create or replace function public.get_lifetime_stats() returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('matchesCounted',matches_counted,'updatedAt',updated_at,
 'players',public.stats_projection(stats_json->'players'),
 'scorecards',public.scorecard_projection(stats_json->'scorecards'),
 'publication',(
  select jsonb_build_object('status','published','cards',(
   select jsonb_agg(jsonb_build_object('id',c.id,'name',c.name,'overall',c.overall,
     'bat',c.bat,'bowl',c.bowl,'field',c.field,'ar',c.ar,
     'tags',array_remove(array[initcap(c.tier),case when c.provisional then 'Provisional' end,
                        case when c."pureBatter" then 'Pure batter' end],null)) order by c.pos)
   from rows from(jsonb_to_recordset(case when stats_json->>'ratingsBaseRun' = a.state_json #>> '{market,runId}' then coalesce(stats_json->'lifetimeCards',a.state_json #> '{market,publication,cards}') else a.state_json #> '{market,publication,cards}' end) as (id text,name text,overall numeric,bat numeric,bowl numeric,field numeric,ar numeric,tier text,provisional boolean,"pureBatter" boolean)) with ordinality c(id,name,overall,bat,bowl,field,ar,tier,provisional,"pureBatter",pos)))
  from public.auction_state a where a.id=1 and a.state_json #>> '{market,publication,status}'='published'
 ))
 from public.lifetime_stats where id=1 and coalesce((settings_json->>'lifetime_stats_public')::boolean,true)
$$;
revoke all on function public.get_lifetime_stats() from public;
grant execute on function public.get_lifetime_stats() to anon, authenticated;

notify pgrst,'reload schema';
commit;
