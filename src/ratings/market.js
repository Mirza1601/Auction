import { profileId, cardFor } from './pricing.js'
import { computePurse, purseDefaults, maxCaptainPrice, validateManualPurse } from './purse.js'
export const sides = ['A', 'B']
export const startingPurse = 10000
export const balance = (m, side) =>
  m.purseLakh - m.ledger.reduce((sum, e) => sum + (e.side === side ? e.amount : 0), 0)
const uuid = () => crypto.randomUUID()
const team = (side) => 'team' + side
const participant = (s, id) => s.playerPool.find((p) => p.id === id)
const check = (condition, reason) => {
  if (!condition) throw Error(reason)
}
const amount = (value) => {
  const n = Number(value) * 100
  check(
    Number.isSafeInteger(Math.round(n)) && Math.abs(n - Math.round(n)) < 1e-7 && n >= 0,
    'Use a valid amount in whole lakh.',
  )
  return Math.round(n)
}
export function publishBlock(s) {
  if (s.market && Object.keys(s.market.captains).length)
    return 'Clear captains first. Locked captains require a new auction.'
  if (
    s.auctionStatus !== 'upcoming' ||
    s.market?.locked ||
    s.auctionHistory.length ||
    s.currentBidder ||
    sides.some((side) => s[team(side)].players.length)
  )
    return 'Publish before bidding starts. Finish the current auction and create a new one first.'
  return ''
}
export function publishedCard(s, p) {
  const m = s.market
  return m && m.runId === m.publication?.id ? cardFor(m.publication, profileId(p)) : null
}
function newMarket(publication, squadSize = null) {
  return {
    id: uuid(),
    publication,
    runId: publication.id,
    purseLakh: startingPurse,
    purseSource: 'legacy',
    purseLocked: false,
    purseSnapshot: null,
    purseSettings: { ...purseDefaults },
    squadSize,
    locked: false,
    captains: {},
    ledger: [],
    audit: [],
  }
}
function record(m, side, type, value, playerId = null, source = null, reverses = null) {
  m.ledger.push({ id: uuid(), side, type, amount: value, playerId, source, reverses })
}
function reverse(m, entryId) {
  const e = m.ledger.find((x) => x.id === entryId)
  check(e && !m.ledger.some((x) => x.reverses === e.id), 'Cannot refund this debit twice.')
  record(m, e.side, 'refund', -e.amount, e.playerId, e.source, e.id)
}
function captain(s, m, side, id) {
  check(sides.includes(side) && !m.locked && s.auctionStatus === 'upcoming', 'Captains are locked.')
  const key = team(side),
    old = m.captains[side],
    p = id ? participant(s, id) : null
  if (id) {
    check(p && p.status === 'available' && !p.isCaptain, 'Player is unavailable or already a captain.')
    check(
      !Object.values(m.captains).some((c) => c.playerId === profileId(p)),
      'Player is already a captain.',
    )
  }
  const players = s[key].players.filter((x) => x !== old?.poolId)
  if (old) {
    reverse(m, old.entry)
    delete m.captains[side]
    s.playerPool = s.playerPool.map((x) =>
      x.id === old.poolId
        ? { ...x, status: 'available', soldPrice: null, soldTo: null, isCaptain: false }
        : x,
    )
  }
  if (p) {
    const price = publishedCard(s, p).basePriceLakh
    check(price <= balance(m, side), 'Captain price exceeds the remaining purse.')
    record(m, side, 'captain', price, profileId(p))
    m.captains[side] = { poolId: id, playerId: profileId(p), price, entry: m.ledger.at(-1).id }
    players.push(id)
    if (s.activePlayerId === id)
      Object.assign(s, { activePlayerId: null, currentBid: 0, currentBidder: null, bidLog: [] })
  }
  s[key] = { ...s[key], players, captain: p?.name ?? '' }
  m.audit.push({
    at: new Date().toISOString(),
    side,
    old: old?.playerId ?? null,
    next: p ? profileId(p) : null,
  })
}
function reconcile(prev, s, m) {
  for (const sale of prev.auctionHistory) {
    if (sale.unsold || s.auctionHistory.some((x) => x.id === sale.id)) continue
    const entry = m.ledger.find((e) => e.type === 'purchase' && e.source === sale.id)
    check(entry, 'Purchase is missing from the ledger.')
    reverse(m, entry.id)
  }
  for (const sale of s.auctionHistory) {
    if (sale.unsold || prev.auctionHistory.some((x) => x.id === sale.id)) continue
    const p = participant(s, sale.playerId)
    const prior = participant(prev, sale.playerId)
    check(
      prior && ['available', 'unsold'].includes(prior.status) &&
        !s.auctionHistory.some(x => !x.unsold && x.id !== sale.id && x.playerId === sale.playerId) &&
        p?.status === 'sold' && p.soldTo === sale.team && amount(p.soldPrice) === amount(sale.amount),
      'This player has already sold or the sale details changed.',
    )
    check(
      p && !p.isCaptain && amount(sale.amount) >= publishedCard(s, p).basePriceLakh,
      'Invalid sale or price below the frozen base.',
    )
    record(m, sale.team, 'purchase', amount(sale.amount), profileId(p), sale.id)
  }
  for (const trade of s.trades) {
    if (prev.trades.some((t) => t.id === trade.id) || !trade.cashAmount) continue
    const debit = trade.cashDir === 'AtoB' ? 'A' : 'B'
    for (const side of sides)
      record(m, side, 'trade', (side === debit ? 1 : -1) * amount(trade.cashAmount), null, trade.id)
  }
}
export function linkExact(pool, cards) {
  const key = (name) => name.trim().toLowerCase().replace(/\s+/g, ' ')
  const linked = new Set(pool.map(profileId))
  return pool.map((p) => {
    if (p.masterPlayerId || cards.some((c) => c.id === p.id && c.overall != null)) return p
    const hits = cards.filter((c) => key(c.name) === key(p.name) && c.id !== p.id)
    if (
      hits.length !== 1 ||
      linked.has(hits[0].id) ||
      pool.filter((q) => key(q.name) === key(p.name)).length !== 1
    )
      return p
    return { ...p, masterPlayerId: hits[0].id }
  })
}
export function transition(prev, next, action = {}) {
  const type = action.type
  if (!prev.market && type !== 'publish') {
    check(!['captain', 'size', 'purse'].includes(type), 'Publish ratings before picking captains.')
    check(!next.market, 'Use Publish ratings to pin an auction.')
    return next
  }
  let s = { ...next },
    m
  if (type === 'publish') {
    const why = publishBlock(prev)
    check(!why, why)
    const pub = action.publication
    check(
      pub?.status === 'published' && pub.id !== prev.market?.runId,
      'Recalculate before publishing another run.',
    )
    m = prev.market ? { ...prev.market, runId: pub.id, publication: pub } : newMarket(pub)
    s.playerPool = linkExact(s.playerPool, pub.cards)
    s.activePlayerId = null
    s.currentBid = 0
    s.bidLog = []
    for (const side of sides) s[team(side)] = { ...s[team(side)], captain: '' }
  } else if (type === 'new') {
    check(!['live', 'paused'].includes(prev.auctionStatus), 'End the auction before resetting.')
    m = newMarket(prev.market.publication)
    s.auctionStatus = 'upcoming'
    for (const side of sides) s[team(side)] = { ...s[team(side)], players: [], captain: '' }
    s.playerPool = s.playerPool.map((p) => ({
      ...p,
      status: 'available',
      isCaptain: false,
      soldTo: null,
      soldPrice: null,
    }))
  } else {
    check(next.market === prev.market, 'Cannot replace an auction pin from an import.')
    m = {
      ...prev.market,
      captains: { ...prev.market.captains },
      ledger: [...prev.market.ledger],
      audit: [...prev.market.audit],
    }
    if (type === 'captain') captain(s, m, action.side, action.id)
    if (type === 'size') {
      check(
        !m.locked && (action.size === null || (Number.isSafeInteger(action.size) && action.size > 0)),
        'Enter a positive squad size before starting.',
      )
      m.squadSize = action.size
    }
    if (type === 'purse') {
      check(
        !m.locked && !m.purseLocked && s.auctionStatus === 'upcoming',
        'Purse is locked for this auction.',
      )
      const highestCap = maxCaptainPrice(m.captains)
      if (action.mode === 'formula') {
        const res = computePurse({
          pool: s.playerPool,
          publication: m.publication,
          teams: action.teams ?? 2,
          squadSize: action.squadSize ?? m.squadSize ?? 8,
          settings: action.settings ?? m.purseSettings ?? purseDefaults,
        })
        check(
          res.purseLakh >= highestCap,
          `Computed purse (${res.purseLakh / 100} cr) is below the highest captain price (${highestCap / 100} cr).`,
        )
        m.purseLakh = res.purseLakh
        m.purseSource = 'formula'
        m.purseSettings = { ...res.settings }
        m.purseSnapshot = {
          V: res.vLakh,
          N: res.N,
          T: res.teams,
          S: res.squadSize,
          m: res.m,
          runId: res.runId,
          poolShort: res.poolShort,
          settings: { ...res.settings },
        }
        if (action.squadSize != null) m.squadSize = res.squadSize
      } else if (action.mode === 'manual') {
        const valid = validateManualPurse(action.purseLakh, m.captains)
        m.purseLakh = valid
        m.purseSource = 'manual'
        m.purseSnapshot = {
          ...(m.purseSnapshot || {}),
          V: m.purseSnapshot?.V ?? null,
          N: m.purseSnapshot?.N ?? null,
          T: action.teams ?? m.purseSnapshot?.T ?? 2,
          S: action.squadSize ?? m.squadSize ?? m.purseSnapshot?.S ?? null,
          m: m.purseSnapshot?.m ?? null,
          runId: m.runId,
          manual: true,
        }
      }
      if (action.lock === true) {
        m.purseLocked = true
      }
    }
    if (s.auctionStatus === 'live' && !m.locked) {
      m.locked = true
      m.purseLocked = true
    }
    if (prev.market.locked) check(s.auctionStatus !== 'upcoming', 'Use New Match for another auction.')
    if (s.currentBidder || s.auctionHistory.length > prev.auctionHistory.length)
      check(
        s.auctionStatus === 'live' ||
          (prev.currentBidder === s.currentBidder &&
            prev.currentBid === s.currentBid &&
            s.auctionHistory.length === prev.auctionHistory.length),
        'Start or resume the auction before bidding.',
      )
    reconcile(prev, s, m)
  }
  s.market = m
  // The existing auction components display crore. Financial records and the
  // source of the available balance use whole lakh.
  s.currentBidLakh = amount(s.currentBid ?? 0)
  s.bidLog = s.bidLog.map((b) => ({ ...b, amountLakh: amount(b.amount) }))
  s.auctionHistory = s.auctionHistory.map((h) => ({ ...h, amountLakh: amount(h.amount) }))
  s.trades = s.trades.map((t) => ({ ...t, cashLakh: amount(t.cashAmount || 0) }))
  if (s.lastSale) s.lastSale = { ...s.lastSale, amountLakh: amount(s.lastSale.amount) }
  s.revision = (prev.revision ?? 0) + 1
  if (s.currentBidder) {
    const player = participant(s, s.activePlayerId)
    check(player && !player.isCaptain && player.status !== 'sold', 'Select an available player.')
    const base = publishedCard(s, player).basePriceLakh
    const step = m.publication.settings.step_lakh
    check(
      s.currentBidLakh >= base && (s.currentBidLakh - base) % step === 0,
      'Use bids starting at the frozen price in steps of ' + step + ' lakh.',
    )
  }
  const roster = sides.flatMap((side) => s[team(side)].players)
  check(
    new Set(roster).size === roster.length && roster.every((id) => participant(s, id)),
    'A roster player cannot be removed or duplicated.',
  )
  check(
    new Set(s.playerPool.map(profileId)).size === s.playerPool.length &&
      new Set(s.playerPool.map((p) => p.id)).size === s.playerPool.length,
    'Each player profile can enter the auction only once.',
  )
  s.playerPool = s.playerPool.map((p) => {
    const side = sides.find((k) => m.captains[k]?.poolId === p.id)
    const price = publishedCard(s, p).basePriceLakh
    const priced = {
      ...p,
      soldPriceLakh: p.soldPrice == null ? null : amount(p.soldPrice),
      basePriceLakh: price,
      basePrice: price / 100,
      price: price / 100,
      isCaptain: !!side,
    }
    if (!side) {
      check(p.status !== 'captain', 'Invalid captain record.')
      return priced
    }
    check(
      m.captains[side].playerId === profileId(p) &&
        m.captains[side].price === price &&
        s.activePlayerId !== p.id,
      'Cannot change a captain or their frozen price.',
    )
    return { ...priced, status: 'captain', soldTo: side, soldPriceLakh: price, soldPrice: price / 100 }
  })
  for (const side of sides) {
    const key = team(side),
      t = s[key],
      cap = m.captains[side],
      funds = balance(m, side)
    check(!cap || t.players.includes(cap.poolId), 'Captains cannot be traded or released.')
    check(!m.squadSize || t.players.length <= m.squadSize, 'This team has reached its squad size.')
    check(funds >= 0, 'Insufficient purse.')
    if (s.currentBidder === side) {
      check(!m.squadSize || t.players.length < m.squadSize, 'This team is complete.')
      check(amount(s.currentBid) <= funds, 'Insufficient purse for this bid.')
    }
    s[key] = {
      ...t,
      captain: cap ? participant(s, cap.poolId).name : '',
      purse: funds / 100,
      purseLakh: funds,
    }
  }
  return s
}
