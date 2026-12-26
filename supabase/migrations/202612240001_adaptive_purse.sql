-- Adaptive Purse per Auction migration
-- Existing auctions keep their current purse with purse_source = 'legacy'.
begin;

alter table public.auctions
  add column if not exists purse_lakh integer,
  add column if not exists purse_source text not null default 'legacy',
  add column if not exists purse_snapshot jsonb,
  add column if not exists purse_locked boolean not null default false;

alter table public.auctions
  drop constraint if exists auctions_purse_source_check;
alter table public.auctions
  add constraint auctions_purse_source_check
  check (purse_source in ('formula', 'manual', 'legacy'));

update public.auctions
set
  purse_lakh = coalesce(
    purse_lakh,
    (state_json->'market'->>'purseLakh')::integer,
    round(coalesce(team_a_purse, 100) * 100)::integer,
    10000
  ),
  purse_source = coalesce(nullif(purse_source, ''), 'legacy'),
  purse_locked = coalesce(purse_locked, captains_locked, false)
where purse_lakh is null;

create or replace function public.commit_rated_auction(
  proposed jsonb,
  expected_revision bigint,
  operation text,
  run_settings jsonb,
  included jsonb
) returns void language plpgsql security definer set search_path='' as $$
declare
 live public.auction_state%rowtype;
 m jsonb := proposed->'market';
 prior jsonb;
 pub jsonb := m->'publication';
 auction text := m->>'id';
 run uuid := (m->>'runId')::uuid;
 next_status text := proposed->>'auctionStatus';
 old_locked boolean;
 old_purse_locked boolean;
 old_purse integer;
 next_purse integer;
 next_source text;
 next_purse_locked boolean;
 next_snapshot jsonb;
 cap jsonb; old_cap jsonb; person jsonb; card jsonb; item jsonb; squad jsonb;
 side text; pid text; price integer; funds integer; n integer;
 max_cap_price integer := 0;
begin
 if (auth.jwt()->'app_metadata'->>'ratings_admin') is distinct from 'true' then
  raise exception 'Use a Supabase account with ratings_admin access';
 end if;
 select * into strict live from public.auction_state where id=1 for update;
 prior := live.state_json->'market';
 old_locked := coalesce((prior->>'locked')::boolean, false);
 old_purse_locked := coalesce((prior->>'purseLocked')::boolean, old_locked, false);
 old_purse := (prior->>'purseLakh')::integer;
 next_purse := (m->>'purseLakh')::integer;
 next_source := coalesce(m->>'purseSource', 'legacy');
 next_purse_locked := coalesce((m->>'purseLocked')::boolean, false);
 next_snapshot := m->'purseSnapshot';

 if expected_revision is distinct from coalesce((live.state_json->>'revision')::bigint, 0)
    or (proposed->>'revision')::bigint is distinct from expected_revision + 1 then
  raise exception 'Auction changed. Refresh and retry.';
 end if;
 if auction is null or run is null or (pub->>'id')::uuid is distinct from run or pub->>'status' is distinct from 'published'
 or next_purse is null or next_purse <= 0 or (next_purse % 50) <> 0
 or next_source not in ('formula', 'manual', 'legacy')
 or next_status is null or next_status not in ('upcoming', 'live', 'paused', 'completed')
 or operation is null or operation not in ('new', 'publish', 'captain', 'size', 'purse', 'update')
 or jsonb_typeof(m->'captains') is distinct from 'object' or jsonb_typeof(m->'ledger') is distinct from 'array'
 or (m->'captains')-'A'-'B' <> '{}'::jsonb then
  raise exception 'Invalid pin or auction';
 end if;

 if operation = 'new' then
  if prior->>'id' is null or auction = prior->>'id' or live.auction_status in ('live', 'paused')
   or next_status <> 'upcoming' or m->'captains' <> '{}'::jsonb or m->'ledger' <> '[]'::jsonb then
   raise exception 'End this auction before starting another';
  end if;
 elsif prior->>'id' is not null and prior->>'id' <> auction then
  raise exception 'Cannot replace the current auction';
 end if;

 if operation = 'purse' then
  if old_locked or old_purse_locked or live.auction_status <> 'upcoming' or next_status <> 'upcoming' then
   raise exception 'Purse is locked for this auction';
  end if;
  select coalesce(max((value->>'price')::integer), 0) into max_cap_price
  from jsonb_each(coalesce(m->'captains', '{}'::jsonb));
  if next_purse < max_cap_price then
   raise exception 'Purse cannot be below the highest captain price';
  end if;
 elsif operation <> 'new' and prior->>'id' is not null then
  if old_purse is not null and next_purse is distinct from old_purse then
   raise exception 'Use the purse operation to change the auction purse';
  end if;
  if old_purse_locked and not next_purse_locked then
   raise exception 'Purse is locked and cannot be unlocked';
  end if;
 end if;

 if operation = 'publish' then
  if live.auction_status <> 'upcoming' or next_status <> 'upcoming' or old_locked
   or live.state_json->>'currentBidder' is not null or jsonb_array_length(coalesce(live.state_json->'auctionHistory', '[]')) > 0
   or coalesce(prior->'captains', '{}') <> '{}'::jsonb or m->'captains' <> '{}'::jsonb
   or exists(select 1 from public.team_captains where auction_id = auction)
   then raise exception 'Clear captains first and publish before bidding starts'; end if;
  if coalesce(jsonb_array_length(live.state_json->'teamA'->'players'), 0) > 0 or
     coalesce(jsonb_array_length(live.state_json->'teamB'->'players'), 0) > 0 then
   raise exception 'Start a fresh auction before publishing';
  end if;
  if run_settings is null or coalesce(jsonb_array_length(included), 0) = 0 or coalesce(jsonb_array_length(pub->'cards'), 0) = 0 then
   raise exception 'A committed rating run is required';
  end if;
  if exists(select 1 from public.auctions where status = 'live' and published_rating_run_id is not null) then
   raise exception 'A rated auction is live';
  end if;
  update public.rating_runs set status = 'archived' where status = 'published';
  insert into public.rating_runs(id, status, published_at, settings_snapshot, matches_included, engine_version, published_cards)
   values(run, 'published', now(), run_settings, included, 'V2', pub);
  insert into public.ratings_audit(action, details) values('publish', jsonb_build_object('run', run, 'auction', auction));
 elsif pub is distinct from prior->'publication' or not exists(
    select 1 from public.rating_runs where id = run and status = 'published' and published_cards = pub)
 then
  raise exception 'Published ratings are frozen';
 end if;

 if operation <> 'new' and (operation <> 'captain' or old_locked or live.auction_status <> 'upcoming' or next_status <> 'upcoming')
 and m->'captains' is distinct from coalesce(prior->'captains', '{}') then
  raise exception 'Captains are locked';
 end if;
 if (m->>'locked')::boolean is distinct from ((old_locked and operation <> 'new') or next_status = 'live')
 or (old_locked and operation <> 'new' and (next_status = 'upcoming' or m->>'squadSize' is distinct from prior->>'squadSize'))
 then
  raise exception 'Invalid lock change';
 end if;
 if next_status = 'live' then
  next_purse_locked := true;
 end if;

 if operation = 'new' or prior->>'id' is null then
  insert into public.auctions(id, title, purse_lakh, purse_source, purse_snapshot, purse_locked)
  values(auction, 'Rated auction ' || auction, next_purse, next_source, next_snapshot, next_purse_locked);
 end if;

 update public.auctions set
  status = next_status,
  published_rating_run_id = run,
  captains_locked = (m->>'locked')::boolean,
  squad_size = (m->>'squadSize')::integer,
  purse_lakh = next_purse,
  purse_source = next_source,
  purse_snapshot = next_snapshot,
  purse_locked = next_purse_locked,
  team_a_name = proposed->'teamA'->>'teamName',
  team_b_name = proposed->'teamB'->>'teamName',
  team_a_captain = proposed->'teamA'->>'captain',
  team_b_captain = proposed->'teamB'->>'captain',
  state_json = proposed,
  updated_at = now()
 where id = auction;

 -- Existing entries are immutable. Refunds point to exactly one opposite debit.
 n := case when operation = 'new' then 0 else coalesce(jsonb_array_length(prior->'ledger'), 0) end;
 if jsonb_array_length(m->'ledger') < n or exists(
   select 1 from generate_series(0, n - 1) i where prior->'ledger'->i is distinct from m->'ledger'->i)
 then raise exception 'Cannot change purse history'; end if;
 for item in select value from jsonb_array_elements(m->'ledger') with ordinality where ordinality > n loop
  if item->>'type' not in ('captain', 'purchase', 'refund', 'trade') or
     (item->>'type' = 'captain' and operation <> 'captain') or
     (item->>'type' in ('purchase', 'captain') and (item->>'amount')::integer < 0) or
     (item->>'type' = 'refund' and not exists(select 1 from public.purse_ledger d where
       d.id = (item->>'reverses')::uuid and d.auction_id = auction and d.team_id = item->>'side'
       and d.amount_lakh = -(item->>'amount')::integer and d.entry_type in ('captain', 'purchase')
       and (d.entry_type <> 'captain' or operation = 'captain' and not old_locked)))
     then raise exception 'Invalid purse entry'; end if;
  pid := item->>'playerId';
  if pid is not null and not exists(select 1 from public.master_players where id = pid) then
   select value into strict person from jsonb_array_elements(proposed->'playerPool') where coalesce(value->>'masterPlayerId', value->>'id') = pid;
   insert into public.master_players(id, name, photo_url, from_scoresheet)
    values(pid, person->>'name', coalesce(person->>'image', ''), coalesce((person->>'fromScoresheet')::boolean, false)) on conflict do nothing;
  end if;
  insert into public.purse_ledger(id, auction_id, team_id, player_id, entry_type, amount_lakh, reverses)
    values((item->>'id')::uuid, auction, item->>'side', pid, item->>'type', (item->>'amount')::integer, (item->>'reverses')::uuid);
 end loop;

 if exists(select 1 from jsonb_array_elements(proposed->'playerPool') group by coalesce(value->>'masterPlayerId', value->>'id') having count(*) > 1)
  or exists(select 1 from jsonb_array_elements(proposed->'playerPool') group by value->>'id' having count(*) > 1)
 then raise exception 'Duplicate auction player'; end if;
 if exists(select 1 from jsonb_array_elements(proposed->'auctionHistory')
   where value->>'team' is not null group by value->>'playerId' having count(*) > 1)
 then raise exception 'Duplicate sale for a player'; end if;
 for person in select value from jsonb_array_elements(proposed->'playerPool') loop
  pid := coalesce(person->>'masterPlayerId', person->>'id');
  select value into card from jsonb_array_elements(pub->'cards') where value->>'id' = pid;
  price := coalesce((card->>'basePriceLakh')::integer, (pub->'settings'->>'min_lakh')::integer);
  if (person->>'basePriceLakh')::integer is distinct from price or (person->>'basePrice')::numeric * 100 is distinct from price::numeric
  then raise exception 'Cannot change frozen price'; end if;
 end loop;
 foreach side in array array['A', 'B'] loop
  squad := proposed->('team' || side);
  cap := m->'captains'->side;
  old_cap := case when operation = 'new' then null else prior->'captains'->side end;
  if (m->>'squadSize') is not null and jsonb_array_length(squad->'players') > (m->>'squadSize')::integer then
   raise exception 'Squad full';
  end if;
  if cap is not null then
   select value into strict person from jsonb_array_elements(proposed->'playerPool')
    where value->>'id' = cap->>'poolId' and coalesce(value->>'masterPlayerId', value->>'id') = cap->>'playerId';
   if person->>'status' is distinct from 'captain' or person->>'soldTo' is distinct from side or
      (person->>'basePriceLakh')::integer is distinct from (cap->>'price')::integer or
      not (squad->'players' ? (cap->>'poolId')) or proposed->>'activePlayerId' = cap->>'poolId'
      or proposed->(case side when 'A' then 'teamB' else 'teamA' end)->'players' ? (cap->>'poolId') or
      not exists(select 1 from public.purse_ledger where auction_id = auction and team_id = side
       and id = (cap->>'entry')::uuid and entry_type = 'captain' and player_id = cap->>'playerId' and amount_lakh = (cap->>'price')::integer)
   then raise exception 'Invalid captain or deduction'; end if;
  end if;
  if exists(select 1 from public.purse_ledger d where d.auction_id = auction and d.team_id = side and d.entry_type = 'captain'
    and (not exists(select 1 from public.purse_ledger r where r.reverses = d.id)) is distinct from
         coalesce(d.id = (cap->>'entry')::uuid, false))
  then raise exception 'Captain refund mismatch'; end if;
  if old_cap is distinct from cap then
   delete from public.team_captains where auction_id = auction and team_id = side;
   if cap is not null then
    insert into public.team_captains(auction_id, team_id, player_id, price_lakh) values(auction, side, cap->>'playerId', (cap->>'price')::integer);
   end if;
   insert into public.ratings_audit(action, details) values('captain', jsonb_build_object('auction', auction, 'side', side, 'before', old_cap, 'after', cap));
  end if;
  -- Reconcile every monetary effect with the corresponding application event.
  if (select coalesce(sum(amount_lakh), 0) from public.purse_ledger where auction_id = auction and team_id = side)
   <> coalesce((cap->>'price')::integer, 0)
    + (select coalesce(sum((value->>'amountLakh')::integer), 0) from jsonb_array_elements(proposed->'auctionHistory') where value->>'team' = side)
    + (select coalesce(sum((value->>'cashLakh')::integer * case when left(value->>'cashDir', 1) = side then 1 else -1 end), 0)
      from jsonb_array_elements(proposed->'trades'))
  then raise exception 'Purse ledger does not reconcile'; end if;
  -- The ONLY bid rule: remaining purse computed strictly from the ledger.
  select next_purse - coalesce(sum(amount_lakh), 0) into funds
  from public.purse_ledger where auction_id = auction and team_id = side;
  if funds < 0 or (squad->>'purseLakh')::integer is distinct from funds or (squad->>'purse')::numeric * 100 is distinct from funds::numeric then
   raise exception 'Not enough purse';
  end if;
  if proposed->>'currentBidder' = side and coalesce((proposed->>'currentBidLakh')::integer, 0) > funds then
   raise exception 'Not enough purse';
  end if;
 end loop;
 if operation = 'purse' then
  insert into public.ratings_audit(action, details)
  values('purse', jsonb_build_object('auction', auction, 'before', old_purse, 'after', next_purse, 'source', next_source, 'locked', next_purse_locked, 'snapshot', next_snapshot));
 end if;
 update public.auctions set team_a_purse = (proposed->'teamA'->>'purse')::numeric, team_b_purse = (proposed->'teamB'->>'purse')::numeric where id = auction;
 update public.auction_state set active_auction_id = auction, state_json = proposed - 'auctionStatus', auction_status = next_status, updated_at = now() where id = 1;
end $$;

revoke all on function public.commit_rated_auction(jsonb, bigint, text, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.commit_rated_auction(jsonb, bigint, text, jsonb, jsonb) to authenticated;

commit;
