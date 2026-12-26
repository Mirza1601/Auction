begin;
set local role authenticated;
do $$begin
 perform public.save_lifetime_stats('{}','{}');
 raise exception 'non-admin write succeeded';
exception when insufficient_privilege then null;
end$$;
reset role;
set local test.claim='{"app_metadata":{"ratings_admin":true}}';
do $$declare s public.lifetime_stats;
begin
 select * into strict s from public.lifetime_stats;
 perform public.save_lifetime_stats(s.stats_json||jsonb_build_object('matchesCounted',s.matches_counted),s.source_hashes);
 begin
 perform public.save_lifetime_stats('{"players":[],"matchesCounted":0}','{}');
 raise exception 'partial overwrite succeeded' using errcode='22000';
 exception when raise_exception then null;
 end;
 update public.lifetime_stats set settings_json='{"lifetime_stats_public":false}';
 if public.get_lifetime_stats() is not null then raise exception 'hidden leak'; end if;
 if public.stats_projection('[{"name":"Test","id":"1","aliases":["secret"],"log":[{"file":"secret","batting":[{"raw":"secret"}],"bowling":[],"fielding":{}}]}]')::text like '%secret%' then raise exception 'projection leak';end if;
end$$;
rollback;
