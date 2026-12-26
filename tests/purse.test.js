import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  computePurse,
  purseDefaults,
  roundHalfUp,
  validateManualPurse,
  auctionReport,
} from '../src/ratings/purse.js'
import { transition, balance } from '../src/ratings/market.js'
import { fixture, draft, publish, pick, start, sale } from './market-fixture.js'

function makePool(count, basePriceLakh = 220, overall = 60) {
  const cards = Array.from({ length: count }, (_, i) => ({
    id: `p${i}`,
    name: `Player ${i}`,
    overall: overall + (count - i) * 0.01,
    basePriceLakh,
    unrated: [],
    tier: 'silver',
    parts: {},
  }))
  const pool = cards.map((c) => ({
    id: `pool_${c.id}`,
    masterPlayerId: c.id,
    name: c.name,
    status: 'available',
    role: 'All Rounder',
  }))
  const publication = {
    id: 'pub-test-1',
    status: 'published',
    publishedAt: new Date().toISOString(),
    settings: { min_lakh: 50, max_lakh: 500, step_lakh: 50, rating_lo: 2, rating_hi: 4.8, silver: 2.5, gold: 3.5, special: 4.5 },
    cards,
  }
  return { pool, publication }
}

test('1. T=8, S=8, top 64 players avg 2.2 cr (V=140.8 cr) preset results', () => {
  const { pool, publication } = makePool(70, 220)
  const run = (m) =>
    computePurse({
      pool,
      publication,
      teams: 8,
      squadSize: 8,
      settings: { ...purseDefaults, competitiveness_m: m },
    })
  assert.equal(run(3.0).N, 64)
  assert.equal(run(3.0).vLakh, 14080)
  assert.equal(run(3.0).purseCr, 55)
  assert.equal(run(2.5).purseCr, 45)
  assert.equal(run(2.0).purseCr, 35)
  assert.equal(run(3.4).purseCr, 60)
})

test('2. clamping and round half up to nearest 5 cr', () => {
  const low = makePool(10, 50) // V=5 cr
  const rLow = computePurse({ pool: low.pool, publication: low.publication, teams: 4, squadSize: 5 })
  assert.equal(rLow.purseCr, 30)

  const high = makePool(100, 500) // V=500 cr
  const rHigh = computePurse({ pool: high.pool, publication: high.publication, teams: 2, squadSize: 10 })
  assert.equal(rHigh.purseCr, 60)

  assert.equal(roundHalfUp(32.5, 5), 35)
  assert.equal(roundHalfUp(32.49, 5), 30)
  assert.equal(roundHalfUp(47.5, 5), 50)
})

test('3. pool smaller than T * S uses all players and warns', () => {
  const { pool, publication } = makePool(10, 200)
  const res = computePurse({ pool, publication, teams: 4, squadSize: 5 })
  assert.equal(res.N, 10)
  assert.equal(res.poolShort, true)
  assert.match(res.warning, /smaller than T × S/i)
})

test('4. remaining purse 5 cr: 5 cr accepted, 6 cr rejected, simultaneous overspend blocked', () => {
  let s = publish(fixture())
  s = transition(s, s, { type: 'purse', mode: 'manual', purseLakh: 500 })
  assert.equal(s.teamA.purseLakh, 500)
  assert.equal(s.teamB.purseLakh, 500)
  s = start(s)
  const base = s.playerPool[0].basePrice
  const lot = { ...s, activePlayerId: s.playerPool[0].id, currentBid: base, currentBidder: null, bidLog: [] }

  // 5 cr bid accepted
  const ok = transition(lot, { ...lot, currentBid: 5, currentBidder: 'A', bidLog: [{ team: 'A', amount: 5 }] })
  assert.equal(ok.currentBidLakh, 500)

  // 6 cr bid rejected even bypassing UI
  assert.throws(
    () => transition(lot, { ...lot, currentBid: 6, currentBidder: 'A', bidLog: [{ team: 'A', amount: 6 }] }),
    /Insufficient purse/i,
  )

  // Two simultaneous bids that together exceed remaining purse:
  // First sells player 1 for 4.5 cr (remaining purse 0.5 cr); second stale bid for 4.5 cr must fail.
  const soldFirst = transition(ok, {
    ...ok,
    currentBid: 0,
    currentBidder: null,
    playerPool: ok.playerPool.map((p, i) => (i === 0 ? { ...p, status: 'sold', soldTo: 'A', soldPrice: 4.5 } : p)),
    teamA: { ...ok.teamA, players: [ok.playerPool[0].id] },
    auctionHistory: [{ id: 's1', playerId: ok.playerPool[0].id, playerName: ok.playerPool[0].name, team: 'A', amount: 4.5 }],
    activePlayerId: null,
    currentBidLakh: 0,
  })
  assert.equal(balance(soldFirst.market, 'A'), 50)
  assert.throws(
    () =>
      transition(soldFirst, {
        ...soldFirst,
        activePlayerId: soldFirst.playerPool[1].id,
        currentBid: 4.5,
        currentBidder: 'A',
      }),
    /Insufficient purse/i,
  )
})

test('5. bid well above 30% of starting purse is accepted when within remaining purse', () => {
  let s = publish(fixture())
  s = transition(s, s, { type: 'purse', mode: 'manual', purseLakh: 500 })
  s = start(s)
  const p = s.playerPool[0]
  // 4.5 cr = 90% of 5 cr starting purse
  const next = transition(s, { ...s, activePlayerId: p.id, currentBid: 4.5, currentBidder: 'A' })
  assert.equal(next.currentBidLakh, 450)
})

test('6. new publish or rating change after auction is pinned does not change its purse', () => {
  let s = publish(fixture())
  s = transition(s, s, { type: 'purse', mode: 'manual', purseLakh: 4500 })
  const pinnedPurse = s.market.purseLakh
  s = start(s)
  const nextDraft = draft()
  nextDraft.id = 'run-2'
  assert.throws(() => publish(s, nextDraft), /before bidding/)
  assert.equal(s.market.purseLakh, pinnedPurse)
})

test('7. purse locked on start and manual override below captain price rejected', () => {
  let s = publish(fixture())
  s = pick(s, 'A', '1') // captain price = 4.5 cr (450 lakh)
  assert.throws(
    () => transition(s, s, { type: 'purse', mode: 'manual', purseLakh: 400 }),
    /below the highest captain price/i,
  )
  s = transition(s, s, { type: 'purse', mode: 'manual', purseLakh: 500 })
  assert.equal(s.market.purseLakh, 500)
  assert.equal(balance(s.market, 'A'), 50) // 500 - 450 captain price
  s = start(s)
  assert.equal(s.market.purseLocked, true)
  assert.throws(
    () => transition(s, s, { type: 'purse', mode: 'manual', purseLakh: 600 }),
    /locked/i,
  )
})

test('8. legacy auctions keep their purse and open cleanly in report', () => {
  const legacy = {
    auctionStatus: 'completed',
    teamA: { teamName: 'Alpha', purse: 80, purseLakh: 8000, players: ['x'] },
    teamB: { teamName: 'Beta', purse: 90, purseLakh: 9000, players: [] },
    playerPool: [{ id: 'x', name: 'X', basePrice: 2, basePriceLakh: 200, status: 'sold', soldTo: 'A', soldPrice: 20 }],
    auctionHistory: [{ id: 'h1', playerId: 'x', playerName: 'X', team: 'A', amount: 20, amountLakh: 2000 }],
    trades: [],
  }
  const rep = auctionReport(legacy)
  assert.equal(rep.purseSource, 'legacy')
  assert.equal(rep.m, null)
  assert.equal(rep.avgPremium, 10)
  assert.equal(rep.teams[0].spentLakh, 2000)
})

test('9. report premium equals sumSold / sumBase for hand-built example', () => {
  let s = publish(fixture())
  s = transition(s, s, { type: 'purse', mode: 'manual', purseLakh: 2000 })
  s = start(s)
  s = sale(s) // p1 base 4.5 cr sold for 4.5 cr (wait: fixture sells at 4.5 cr)
  const p1Base = s.auctionHistory[0].amountLakh
  const rep = auctionReport(s)
  assert.equal(rep.soldCount, 1)
  assert.equal(rep.sumSoldLakh, p1Base)
  assert.equal(rep.avgPremium, rep.sumSoldLakh / rep.sumBaseLakh)
  assert.equal(rep.totalLeftLakh, balance(s.market, 'A') + balance(s.market, 'B'))
})

test('10. 20 rapid bids stay valid and fast', () => {
  let s = publish(fixture())
  s = transition(s, s, { type: 'purse', mode: 'manual', purseLakh: 5000 })
  s = start(s)
  const p = s.playerPool[0]
  let cur = { ...s, activePlayerId: p.id, currentBid: p.basePrice, currentBidder: null, bidLog: [] }
  const t0 = performance.now()
  for (let i = 0; i < 20; i++) {
    const bidder = i % 2 === 0 ? 'A' : 'B'
    const nextBid = cur.currentBid + 0.5
    cur = transition(cur, {
      ...cur,
      currentBid: nextBid,
      currentBidder: bidder,
      bidLog: [...cur.bidLog, { team: bidder, amount: nextBid }],
    })
  }
  const dt = performance.now() - t0
  assert.equal(cur.bidLog.length, 20)
  assert.ok(dt < 1000, `20 bids took ${dt}ms`)
})
