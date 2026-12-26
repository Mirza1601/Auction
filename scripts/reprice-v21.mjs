import fs from 'node:fs'
import assert from 'node:assert/strict'
import { priceLakh, pricingDefaults } from '../src/ratings/pricing.js'

const url = process.env.VITE_SUPABASE_URL
const key = process.env.VITE_SUPABASE_ANON_KEY
assert.ok(url && key, 'Missing Supabase env vars')

const [live] = await (
  await fetch(
    url +
      '/rest/v1/auction_state?id=eq.1&select=rev:state_json->revision,runId:state_json->market->runId,cards:state_json->market->publication->cards',
    { headers: { apikey: key } },
  )
).json()
assert.ok(live?.runId && Array.isArray(live.cards), 'Missing live publication')

const newRunId = crypto.randomUUID()
const repriced = live.cards.map((c) => {
  const basePriceLakh = priceLakh(c.overall, pricingDefaults, null)
  return { id: c.id, name: c.name, old: c.basePriceLakh, next: basePriceLakh }
})
const changed = repriced.filter((r) => r.old !== r.next)
console.log(`Repricing ${changed.length}/${repriced.length} cards`)
console.table(repriced.map((r) => ({ name: r.name, old: r.old, next: r.next, changed: r.old !== r.next ? 'YES' : '' })))

const textLit = (v) => "'" + String(v).replaceAll("'", "''") + "'"
const jsonLit = (v) => "'" + JSON.stringify(v).replaceAll("'", "''") + "'::jsonb"

const priceMap = Object.fromEntries(repriced.map((r) => [r.id, r.next]))

const sqlBody = `begin;
do $reprice$
declare
 live public.auction_state%rowtype;
 prior public.rating_runs%rowtype;
 new_id uuid := ${textLit(newRunId)}::uuid;
 prices jsonb := ${jsonLit(priceMap)};
 cards jsonb;
 pool jsonb;
 pub jsonb;
 updated jsonb;
begin
 select * into strict live from public.auction_state where id=1 for update;
 select * into strict prior from public.rating_runs where status='published' for update;
 if prior.id::text is distinct from ${textLit(live.runId)}
 or prior.published_cards is distinct from live.state_json#>'{market,publication}'
 or live.auction_status is distinct from 'upcoming'
 or live.state_json#>>'{market,locked}' is distinct from 'false'
 or live.state_json->>'activePlayerId' is not null or live.state_json->>'currentBidder' is not null
 or live.state_json->'bidLog' <> '[]' or live.state_json->'auctionHistory' <> '[]'
 or live.state_json#>'{market,captains}' <> '{}' or live.state_json#>'{market,ledger}' <> '[]'
 or live.state_json#>'{teamA,players}' <> '[]' or live.state_json#>'{teamB,players}' <> '[]'
 or exists(select 1 from public.auctions where status='live')
 or exists(select 1 from public.team_captains where auction_id=live.active_auction_id)
 then raise exception 'Auction or publication changed. Aborting reprice.'; end if;

 select jsonb_agg(
   c.value || jsonb_build_object(
     'basePriceLakh', (prices->>(c.value->>'id'))::int,
     'priceOverride', false
   ) order by c.ord
 ) into cards
 from jsonb_array_elements(prior.published_cards->'cards') with ordinality c(value, ord);

 if cards is null or jsonb_array_length(cards) <> jsonb_array_length(prior.published_cards->'cards')
 then raise exception 'Card count mismatch during reprice.'; end if;

 -- Keep playerPool base prices in sync with the new published cards.
 select coalesce(jsonb_agg(
   case when p.value->>'masterPlayerId' is not null and prices ? (p.value->>'masterPlayerId')
     then p.value || jsonb_build_object(
       'basePriceLakh', (prices->>(p.value->>'masterPlayerId'))::int,
       'basePrice', ((prices->>(p.value->>'masterPlayerId'))::numeric / 100),
       'price', ((prices->>(p.value->>'masterPlayerId'))::numeric / 100)
     )
     else p.value
   end order by p.ord
 ), '[]'::jsonb) into pool
 from jsonb_array_elements(coalesce(live.state_json->'playerPool', '[]'::jsonb)) with ordinality p(value, ord);

 pub := prior.published_cards || jsonb_build_object('id', new_id, 'cards', cards, 'publishedAt', now());
 updated := jsonb_set(
   jsonb_set(
     jsonb_set(live.state_json, '{market,publication}', pub),
     '{market,runId}', to_jsonb(new_id)
   ),
   '{playerPool}', pool
 ) || jsonb_build_object('revision', (live.state_json->>'revision')::bigint + 1);

 update public.rating_runs set status='archived' where id=prior.id;
 insert into public.rating_runs(id, status, published_at, settings_snapshot, matches_included, engine_version, published_cards)
 values(new_id, 'published', now(), prior.settings_snapshot, prior.matches_included, prior.engine_version, pub);
 update public.auctions set published_rating_run_id=new_id, state_json=updated || jsonb_build_object('auctionStatus', live.auction_status), updated_at=now()
 where id=live.active_auction_id and published_rating_run_id=prior.id and status='upcoming';
 if not found then raise exception 'Missing matching upcoming auction.'; end if;
 update public.auction_state set state_json=updated, updated_at=now() where id=1;
 insert into public.ratings_audit(action, details)
 values('reprice', jsonb_build_object('run', new_id, 'previous', prior.id, 'auction', live.active_auction_id, 'changed', ${changed.length}, 'formula', 'priceLakh_2.0_4.8_50_500_step50'));
end $reprice$;
`

for (const op of ['rollback', 'commit']) {
  fs.writeFileSync(`reports/reprice-v21-${op}.sql`, `${sqlBody}\n${op};\n`)
}
console.log('Wrote reports/reprice-v21-rollback.sql and reports/reprice-v21-commit.sql')
