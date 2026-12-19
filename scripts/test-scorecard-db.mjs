import { fixture, publish, pick, start, sale } from '../tests/market-fixture.js'
import { transition } from '../src/ratings/market.js'
import { defaults } from '../src/ratings/engine.js'
import { createRequire } from 'node:module'
import fs from 'node:fs'
import assert from 'node:assert/strict'

// Use a disposable PGlite instance. No Supabase connection is made.
const { PGlite } = createRequire(import.meta.url)('@electric-sql/pglite')
const db = new PGlite()
await db.exec(`create role authenticated; create role anon; create schema auth;
create function auth.uid() returns uuid language sql as $$ select null::uuid $$;
create function auth.jwt() returns jsonb language sql as $$ select current_setting('test.claims')::jsonb $$;
create table auth.users(id uuid primary key);
${fs.readFileSync('supabase-setup.sql', 'utf8').split('ALTER TABLE public.auction_state        REPLICA IDENTITY FULL')[0]}
grant select,update on public.auction_state, public.auctions to anon,authenticated;
grant usage on schema auth to authenticated;
insert into auctions(id,title,state_json) values ('test','fixture','{"bid":123}');
insert into auction_state(id) values(1);
set test.claims='{"app_metadata":{"ratings_admin":true}}';`)
await db.exec(fs.readFileSync('supabase/migrations/202612200001_scoresheets.sql', 'utf8'))

await db.exec(
  "insert into rating_runs(status,settings_snapshot,matches_included) values ('archived','{\"k_field\":4}','[]'),('published','{\"k_field\":4}','[]')",
)
const snapshot = async () =>
  (await db.query('select id,status,settings_snapshot,matches_included from rating_runs order by id'))
    .rows
const original = await snapshot()
await db.exec(fs.readFileSync('supabase/migrations/202612200002_impact_drafts.sql', 'utf8'))
await db.exec(fs.readFileSync('supabase/migrations/202612200003_publication_captains.sql', 'utf8'))
await db.exec(fs.readFileSync('supabase/migrations/202612200004_admin_access.sql', 'utf8'))
assert.deepEqual(await snapshot(), original)
const settings = (await db.query('select key,value from public.settings')).rows
for (const [key, v] of Object.entries(defaults))
  assert.deepEqual(settings.find((x) => x.key === key)?.value, v, key)
const raw = await db.query(
  "select tablename from pg_tables where schemaname='public' and tablename in ('matches','innings','batting_entries','bowling_entries')",
)
assert.deepEqual(raw.rows, [])
assert.deepEqual((await db.query('select state_json from auctions')).rows, [
  { state_json: { bid: 123 } },
])
assert.equal(
  (await db.query("select count(*) from pg_proc where proname='save_scorecard'")).rows[0].count,
  0,
)

const save = async (s, op = 'update') =>
  db.query('select commit_rated_auction($1::jsonb,$2,$3,$4::jsonb,$5::jsonb)', [
    JSON.stringify(s),
    s.revision - 1,
    op,
    op === 'publish' ? JSON.stringify(defaults) : null,
    op === 'publish' ? '["fixture"]' : null,
  ])
await db.exec('set role anon')
assert.equal(
  (await db.query('select auction_status from auction_state')).rows[0].auction_status,
  'upcoming',
)
await assert.rejects(db.exec("update auction_state set auction_status='live'"), /permission denied/)
await assert.rejects(db.query('select id from admin_profiles'), /permission denied/)
const s = publish(fixture())
await db.exec("set role authenticated;set test.claims='{}'")
await assert.rejects(save(s, 'publish'), /ratings_admin/)
assert.equal(
  (await db.query("update auction_state set auction_status='live' returning id")).rows.length,
  0,
)
await assert.rejects(
  db.exec('insert into admin_profiles(id) values(gen_random_uuid())'),
  /permission denied/,
)
await db.exec('set test.claims=\'{"app_metadata":{"ratings_admin":true}}\'')
assert.equal(
  (await db.query("update auction_state set auction_status='upcoming' returning id")).rows.length,
  1,
)
await save(s, 'publish')
await db.exec('set role anon')
await assert.rejects(save(s, 'publish'), /permission denied/)
await assert.rejects(db.query('select * from rating_runs'), /permission denied/)
assert.deepEqual(
  (await db.query('select state_json from auction_state')).rows[0].state_json.market.publication,
  s.market.publication,
)
await assert.rejects(db.exec("update auction_state set state_json='{}'"), /permission denied/)
await db.exec('set role authenticated')
await assert.rejects(db.exec("update auction_state set state_json='{}'"), /rated auction transaction/)
await assert.rejects(
  db.exec('update auctions set captains_locked=false where published_rating_run_id is not null'),
  /rated auction transaction/,
)
await assert.rejects(save(s, 'publish'), /Auction changed/)
const a = pick(s, 'A', '1')
await save(a, 'captain')
const double = structuredClone(a)
double.revision++
double.market.captains.B = double.market.captains.A
await assert.rejects(save(double, 'captain'), /captain/)
const b = pick(a, 'A', '2')
// The server must roll back both ledger entries when a swap fails late.
const invalidSwap = structuredClone(b)
invalidSwap.teamA.purseLakh++
await assert.rejects(save(invalidSwap, 'captain'), /ledger mismatch/)
assert.deepEqual((await db.query('select player_id from team_captains')).rows, [{ player_id: 'ref1' }])
assert.equal((await db.query('select count(*) from purse_ledger')).rows[0].count, 1)
await save(b, 'captain')
await assert.rejects(
  save(
    {
      ...publish(fixture()),
      revision: b.revision + 1,
      market: { ...publish(fixture()).market, id: s.market.id },
    },
    'publish',
  ),
)
const bad = structuredClone(b)
bad.revision++
bad.teamA.purse = 50
await assert.rejects(save(bad), /ledger/)
const release = pick(b, 'A', null)
await save(release, 'captain')
const next = publish(release)
await save(next, 'publish')
const before = pick(next, 'A', '1')
await save(before, 'captain')
const live = start(before)
await save(live)
const frozen = structuredClone(live)
frozen.revision++
frozen.market.publication.cards[0].basePriceLakh = 100
await assert.rejects(save(frozen), /frozen/)
const illegal = pick(before, 'A', null)
illegal.revision = live.revision + 1
await assert.rejects(save(illegal, 'captain'), /locked/)
const lot = transition(live, { ...live, activePlayerId: '3', currentBid: 2 })
await save(lot)
const bid = (state, team, value) =>
  transition(state, {
    ...state,
    currentBid: value,
    currentBidder: team,
    bidLog: [...state.bidLog, { team, amount: value }],
  })
const firstBid = bid(lot, 'B', 3.5)
await save(firstBid)
const finalBid = bid(firstBid, 'A', 4)
await save(finalBid)
const paused = transition(finalBid, { ...finalBid, auctionStatus: 'paused' })
await save(paused)
const resumed = start(paused)
await save(resumed)
const sold = sale({ ...resumed, activePlayerId: null, currentBidder: null, currentBid: 0, bidLog: [] })
await save(sold)
const undo = transition(sold, { ...live, market: sold.market })
await save(undo)
assert.equal(undo.teamA.purseLakh, 9550)
const resale = transition(undo, {
  ...sold,
  market: undo.market,
  auctionHistory: [{ ...sold.auctionHistory[0], id: 'resale' }],
})
await save(resale)
const traded = transition(resale, {
  ...resale,
  teamA: { ...resale.teamA, players: ['1'] },
  teamB: { ...resale.teamB, players: ['3'] },
  trades: [{ id: 'trade', cashAmount: 2, cashDir: 'BtoA' }],
})
await save(traded)
const liveRow = (await db.query('select state_json from auction_state')).rows[0].state_json
assert.equal(liveRow.teamA.purseLakh, 9350)
assert.equal(liveRow.teamB.purseLakh, 9800)
assert.deepEqual(liveRow.teamB.players, ['3'])
await db.exec('reset role')
assert.deepEqual((await db.query('select team_id,price_lakh from team_captains')).rows, [
  { team_id: 'A', price_lakh: 450 },
])
assert.equal(
  (await db.query("select count(*) from ratings_audit where action='captain'")).rows[0].count,
  4,
)
assert.equal(
  (await db.query("select count(*) from rating_runs where status='published'")).rows[0].count,
  1,
)
assert.equal((await db.query('select sum(amount_lakh) total from purse_ledger')).rows[0].total, 850)
await db.exec('set role authenticated')
const completed = transition(traded, { ...traded, auctionStatus: 'completed' })
await save(completed)
const fresh = transition(completed, { ...completed, auctionHistory: [], trades: [] }, { type: 'new' })
await save(fresh, 'new')
await save(start(fresh))
assert.deepEqual(
  (await db.query('select state_json from auction_state')).rows[0].state_json.market.captains,
  {},
)
assert.equal((await db.query('select count(*) from auctions')).rows[0].count, 3)
await db.close()
console.log(
  'Migration, legacy RLS, publication, rollback, picks, bidding, pause, sale, undo, trade and no-captain restart verified. Final mock balances 93.5 cr and 98.0 cr.',
)
