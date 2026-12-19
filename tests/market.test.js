import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cardFor, priceLakh, publicSnapshot, pricingDefaults } from '../src/ratings/pricing.js'
import { linkExact, transition, publishedCard } from '../src/ratings/market.js'
import { fixture, draft, publish, pick, start, sale } from './market-fixture.js'
test('a repeated sale cannot debit the same lot twice', () => {
  const sold = sale(start(publish(fixture())))
  const again = { ...sold.auctionHistory[0], id: 'second-click' }
  assert.throws(() => transition(sold, {
    ...sold, auctionHistory: [again, ...sold.auctionHistory],
  }), /already sold/)
  assert.equal(sold.market.ledger.length, 1)
  assert.equal(sold.teamA.purseLakh, 9600)
})
test('prices clamp, round half up, handle missing data and respect overrides', () => {
  assert.deepEqual(
    [null, 1, 2, 2.5, 3, 3.5, 4, 4.5, 4.8, 5].map((r) => priceLakh(r == null ? null : r * 20)),
    [50, 50, 50, 150, 200, 300, 350, 450, 500, 500],
  )
  for (let i = 0; i <= 100; i++) assert.equal(priceLakh(i) % 50, 0)
  assert.equal(priceLakh(68), 300)
  assert.equal(priceLakh(99, pricingDefaults, 150), 150)
  assert.throws(() => priceLakh(99, pricingDefaults, 75))
})
test('publication only exposes public card fields and cannot change mid-auction', () => {
  const source = draft()
  source.ratings[0].parts.strike = { score: 60, rate: 9 }
  assert.equal(cardFor(source, 'ref1'), null)
  const s = publish(fixture(), source)
  source.ratings[0].overall = 0
  const c = publishedCard(s, s.playerPool[0])
  assert.equal(c.overall, 90)
  assert.equal(c.parts.strike, 60)
  assert.equal(s.market.publication.profiles, undefined)
  assert.equal(publishedCard(s, { id: 'later' }).basePriceLakh, 50)
  assert.equal(publishedCard(s, { id: 'later' }).overall, null)
  const next = publicSnapshot(source, s.market.publication)
  assert.equal(next.changedRatings, 1)
  assert.equal(next.changedPrices, 1)
  assert.throws(() => publish(start(s)), /before bidding/)
  assert.throws(() => publish(pick(s, 'A', '1')), /Clear captains/)
  assert.throws(() => transition(s, { ...s, market: null }))
  const edited = transition(s, { ...s, playerPool: s.playerPool.map((p) => ({ ...p, basePrice: 1 })) })
  assert.equal(edited.playerPool[0].basePrice, 4.5)
})
test('only unambiguous exact names link. IDs take precedence', () => {
  const cards = [
    { id: 'a', name: '1' },
    { id: 'b', name: '2' },
    { id: 'c', name: '2' },
  ]
  const pool = [
    { id: 'x', name: ' 1 ' },
    { id: 'y', name: '2' },
    { id: 'z', name: '3', masterPlayerId: 'q' },
  ]
  assert.deepEqual(
    linkExact(pool, cards).map((p) => p.masterPlayerId),
    ['a', undefined, 'q'],
  )
  assert.equal(linkExact([...pool, { id: 'w', name: '1' }], cards)[0].masterPlayerId, undefined)
})
test('reversible pre-picks, atomic swap, lock and optional squad size', () => {
  const s = publish(fixture())
  assert.equal(start(s).market.locked, true)
  assert.equal(start(s).market.squadSize, null)
  assert.throws(() => pick(fixture(), 'A', '1'))
  const a = pick(s, 'A', '1')
  assert.equal(a.teamA.purse, 95.5)
  assert.throws(() => pick(a, 'B', '1'))
  assert.throws(() => pick(a, 'A', '4'), /purse/)
  assert.equal(a.market.ledger.length, 1)
  const b = pick(a, 'A', '2')
  assert.equal(b.teamA.purse, 97)
  assert.equal(b.market.ledger[1].reverses, b.market.ledger[0].id)
  assert.equal(b.playerPool[0].status, 'available')
  assert.deepEqual(b.teamA.players, ['2'])
  const removed = pick(b, 'A', null)
  assert.equal(removed.teamA.purse, 100)
  assert.equal(removed.market.audit.length, 3)
  const live = start(transition(b, b, { type: 'size', size: 1 }))
  assert.throws(() => pick(live, 'A', null), /locked/)
  assert.throws(() => sale(live), /squad/)
  assert.throws(() => transition(live, { ...live, teamA: { ...live.teamA, players: [] } }), /released/)
  assert.throws(() => transition(live, { ...live, activePlayerId: '2' }))
})
test('purchases, cash trades, sale undo and next auction keep balances exact', () => {
  const live = start(pick(publish(fixture()), 'A', '1')),
    sold = sale(live)
  assert.equal(sold.teamA.purseLakh, 9150)
  const traded = transition(sold, {
    ...sold,
    teamA: { ...sold.teamA, players: ['1'] },
    teamB: { ...sold.teamB, players: ['3'] },
    trades: [{ id: 't', cashDir: 'BtoA', cashAmount: 2 }],
  })
  assert.equal(traded.teamA.purseLakh, 9350)
  assert.equal(traded.teamB.purseLakh, 9800)
  const undo = transition(sold, { ...live, market: sold.market })
  assert.equal(undo.teamA.purse, 95.5)
  assert.equal(undo.market.ledger.at(-1).type, 'refund')
  const end = transition(traded, { ...traded, auctionStatus: 'completed' })
  const next = transition(end, { ...end, auctionHistory: [], trades: [] }, { type: 'new' })
  assert.equal(next.teamA.purse, 100)
  assert.notEqual(next.market.id, live.market.id)
  assert.equal(next.market.runId, live.market.runId)
  assert.equal(next.market.locked, false)
})
