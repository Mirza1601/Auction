-- One-time upgrade of the existing unpublished-to-bidders auction.
-- Run inside a transaction with v2_input defined by the preparation script.
do $upgrade$
declare
 payload jsonb := current_setting('auction.v2_input')::jsonb;
 pub jsonb := payload->'publication';
 new_id uuid := (pub->>'id')::uuid;
 live public.auction_state%rowtype;
 prior public.rating_runs%rowtype;
 updated jsonb;
 cards jsonb;
begin
 select * into strict live from public.auction_state where id=1 for update;
 select * into strict prior from public.rating_runs where status='published' for update;
 if prior.published_cards is distinct from live.state_json#>'{market,publication}'
 or prior.id::text is distinct from payload->>'expectedRun'
 or live.auction_status is distinct from 'upcoming'
 or live.state_json#>>'{market,locked}' is distinct from 'false'
 or live.state_json->>'activePlayerId' is not null or live.state_json->>'currentBidder' is not null
 or live.state_json->'bidLog' <> '[]' or live.state_json->'auctionHistory' <> '[]'
 or live.state_json#>'{market,captains}' <> '{}' or live.state_json#>'{market,ledger}' <> '[]'
 or live.state_json#>'{teamA,players}' <> '[]' or live.state_json#>'{teamB,players}' <> '[]'
 or exists(select 1 from public.auctions where status='live')
 or exists(select 1 from public.team_captains where auction_id=live.active_auction_id)
 or not exists(select 1 from public.lifetime_stats where id=1 and updated_at=(payload->>'updatedAt')::timestamptz
 and matches_counted=jsonb_array_length(payload->'included') and to_jsonb(source_hashes) @> (payload->'included'))
 then raise exception 'Publication or auction changed. Aborting upgrade.'; end if;
 -- Carry forward every pinned price. The new price schedule applies on the next explicit publication.
 select jsonb_agg(n.value||jsonb_build_object('basePriceLakh',o.value->'basePriceLakh','priceOverride',o.value->'priceOverride') order by n.ord)
 into cards from jsonb_array_elements(pub->'cards') with ordinality n(value,ord)
 join jsonb_array_elements(prior.published_cards->'cards') o on n.value->>'id'=o.value->>'id';
 if cards is null or jsonb_array_length(cards)<>jsonb_array_length(prior.published_cards->'cards')
 or pub->'settings' is distinct from prior.published_cards->'settings' then raise exception 'Roster or prices changed'; end if;
 pub:=pub||jsonb_build_object('cards',cards,'publishedAt',now());
 updated:=jsonb_set(jsonb_set(live.state_json,'{market,publication}',pub),'{market,runId}',to_jsonb(new_id))
 ||jsonb_build_object('revision',(live.state_json->>'revision')::bigint+1);
 update public.rating_runs set status='archived' where id=prior.id;
 insert into public.rating_runs(id,status,published_at,settings_snapshot,matches_included,engine_version,published_cards)
 values(new_id,'published',now(),payload->'settings',payload->'included','V2',pub);
 update public.auctions set published_rating_run_id=new_id,state_json=updated||jsonb_build_object('auctionStatus',live.auction_status),updated_at=now()
 where id=live.active_auction_id and published_rating_run_id=prior.id and status='upcoming';
 if not found then raise exception 'Missing matching auction'; end if;
 update public.auction_state set state_json=updated,updated_at=now() where id=1;
 insert into public.ratings_audit(action,details) values('publish',jsonb_build_object('run',new_id,'previous',prior.id,'auction',live.active_auction_id,'version','V2','pricesPreserved',true));
 if jsonb_array_length(public.get_lifetime_stats()#>'{publication,cards}') is distinct from jsonb_array_length(cards)
 then raise exception 'Failed public readback'; end if;
end $upgrade$;
