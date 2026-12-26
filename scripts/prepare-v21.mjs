import fs from 'node:fs'
import assert from 'node:assert/strict'
import { fromCSV, restoreIdentities } from '../src/ratings/csv.js'
import { collect, resolve, catalog } from '../src/ratings/identities.js'
import { defaults, ratingCSV } from '../src/ratings/engine.js'
import { calculateV2 } from '../src/ratings/v2.js'
import { publicSnapshot } from '../src/ratings/pricing.js'
import { computeLifetimeStats } from '../src/stats/lifetime.js'

const read = (f) => fs.readFileSync(f, 'utf8')
const url = process.env.VITE_SUPABASE_URL
const key = process.env.VITE_SUPABASE_ANON_KEY
assert.ok(url && key, 'Missing Supabase env vars')

const data = await (
  await fetch(url + '/rest/v1/rpc/get_lifetime_stats', {
    headers: { apikey: key },
  })
).json()
const prior = data.publication
const [current] = await (
  await fetch(url + '/rest/v1/auction_state?id=eq.1&select=active:state_json->market->runId', {
    headers: { apikey: key },
  })
).json()
assert.ok(current.active, 'Missing active runId')

const rows = fromCSV(read('reports/scoresheets.reviewed.csv'))
const book = restoreIdentities(read('reports/player-names.csv'))
book.pureBatters = prior.cards.filter((c) => c.tags.includes('Pure batter')).map((c) => c.id)
const players = catalog(book.directory || [], [], book.created)
const index = collect(rows)
const state = resolve(index, book, players)
const snapshot = computeLifetimeStats(index, state, players)
assert.equal(snapshot.matchesCounted, rows.filter((r) => r.committed && !r.voided).length)

const calc = calculateV2(index, state, players, book, defaults, {}, prior.cards)
const { publication } = publicSnapshot(
  { ...calc, profiles: {}, id: crypto.randomUUID(), status: 'draft', settings: defaults },
  prior,
)
const byId = new Map(publication.cards.map((c) => [c.id, c]))
for (const card of prior.cards) assert(byId.has(card.id), 'Missing ' + card.name)
publication.cards = publication.cards.filter((c) => prior.cards.some((p) => p.id === c.id))

fs.writeFileSync('reports/scoresheets.v21.csv', ratingCSV(calc.ratings))
fs.writeFileSync(
  'reports/scoresheets.v21.json',
  JSON.stringify({ publication, included: calc.included, settings: { ...defaults, engine: 'V2' } }),
)

console.table(
  publication.cards.map((c) =>
    Object.fromEntries(
      ['name', 'overall', 'bat', 'bowl', 'field', 'ar', 'basePriceLakh'].map((k) => [
        k,
        typeof c[k] === 'number' && k !== 'basePriceLakh' ? (c[k] / 20).toFixed(2) : c[k],
      ]),
    ),
  ),
)

const literal = (v) => "'" + JSON.stringify(v).replaceAll("'", "''") + "'"
const textLiteral = (v) => "'" + String(v).replaceAll("'", "''") + "'"
const hashes = rows.filter((r) => r.committed && !r.voided).map((r) => r.hash)

const statsPayload = { players: snapshot.players }
const ratingsInput = {
  expectedRun: current.active,
  publication,
  included: calc.included,
  settings: { ...defaults, engine: 'V2' },
}

const sqlBody = `begin;
-- Atomic update of corrected Match 3 lifetime stats + V2.1 ratings publish.
do $stats$
declare
 live public.auction_state%rowtype;
 prior public.rating_runs%rowtype;
begin
 select * into strict live from public.auction_state where id=1 for update;
 select * into strict prior from public.rating_runs where status='published' for update;
 if prior.id::text is distinct from ${textLiteral(current.active)}
 or live.auction_status is distinct from 'upcoming'
 or live.state_json#>>'{market,locked}' is distinct from 'false'
 or live.state_json->>'activePlayerId' is not null or live.state_json->>'currentBidder' is not null
 or live.state_json->'bidLog' <> '[]' or live.state_json->'auctionHistory' <> '[]'
 or live.state_json#>'{market,captains}' <> '{}' or live.state_json#>'{market,ledger}' <> '[]'
 or live.state_json#>'{teamA,players}' <> '[]' or live.state_json#>'{teamB,players}' <> '[]'
 or exists(select 1 from public.auctions where status='live')
 or exists(select 1 from public.team_captains where auction_id=live.active_auction_id)
 then raise exception 'Auction or publication changed before stats update. Aborting.'; end if;
 if not exists(select 1 from public.lifetime_stats where id=1 and updated_at=${textLiteral(data.updatedAt)}::timestamptz
 and matches_counted=${snapshot.matchesCounted})
 then raise exception 'Lifetime stats changed concurrently. Aborting.'; end if;
 update public.lifetime_stats set
  matches_counted=${snapshot.matchesCounted},
  stats_json=jsonb_build_object(
   'scorecards',public.scorecard_projection(${literal(snapshot.scorecards)}::jsonb),
   'players',public.stats_projection(${literal(statsPayload)}::jsonb->'players')
  ),
  source_hashes=array(select jsonb_array_elements_text(${literal(hashes)}::jsonb)),
  updated_at=now()
 where id=1;
end $stats$;

set local auction.v2_input = ${literal(ratingsInput)};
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
 or not exists(select 1 from public.lifetime_stats where id=1
 and matches_counted=jsonb_array_length(payload->'included') and to_jsonb(source_hashes) @> (payload->'included'))
 then raise exception 'Publication or stats changed. Aborting upgrade.'; end if;
 -- Carry forward every pinned price.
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
 insert into public.ratings_audit(action,details) values('publish',jsonb_build_object('run',new_id,'previous',prior.id,'auction',live.active_auction_id,'version','V2.1','match3Fixed',true,'pricesPreserved',true));
 if jsonb_array_length(public.get_lifetime_stats()#>'{publication,cards}') is distinct from jsonb_array_length(cards)
 then raise exception 'Failed public readback'; end if;
end $upgrade$;
`

for (const op of ['rollback', 'commit']) {
  fs.writeFileSync(`reports/scoresheets.v21-${op}.sql`, `${sqlBody}\n${op};\n`)
}
console.log('Generated reports/scoresheets.v21-rollback.sql and reports/scoresheets.v21-commit.sql')
