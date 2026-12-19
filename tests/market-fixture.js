import { defaults } from '../src/ratings/engine.js'
import { publicSnapshot } from '../src/ratings/pricing.js'
import { transition } from '../src/ratings/market.js'
export const fixture = () => ({
  auctionStatus: 'upcoming',
  auctionHistory: [],
  trades: [],
  bidLog: [],
  currentBid: 0,
  currentBidder: null,
  playerPool: ['1', '2', '3', '4'].map((id) => ({
    id,
    name: id,
    masterPlayerId: 'ref' + id,
    status: 'available',
  })),
  teamA: { teamName: 'A', purse: 100, players: [] },
  teamB: { teamName: 'B', purse: 100, players: [] },
})
export const draft = () => ({
  id: crypto.randomUUID(),
  status: 'draft',
  settings: defaults,
  profiles: { ref4: { priceLakh: 10500 } },
  included: ['fixture'],
  ratings: [90, 70, 60, null].map((overall, i) => ({
    id: 'ref' + (i + 1),
    name: String(i + 1),
    overall,
    bat: 60,
    bowl: 60,
    field: 60,
    parts: {},
    unrated: [],
    manual: false,
    provisional: false,
  })),
})
export const publish = (s, run = draft()) =>
  transition(s, s, { type: 'publish', ...publicSnapshot(run, s.market?.publication) })
export const pick = (s, side, id) => transition(s, s, { type: 'captain', side, id })
export const start = (s) => transition(s, { ...s, auctionStatus: 'live' })
export function sale(s) {
  const sold = { id: 'sale', team: 'A', amount: 4, playerId: '3' }
  return transition(s, {
    ...s,
    teamA: { ...s.teamA, players: [...s.teamA.players, '3'] },
    playerPool: s.playerPool.map((p) =>
      p.id === '3' ? { ...p, status: 'sold', soldTo: 'A', soldPrice: 4 } : p,
    ),
    auctionHistory: [sold],
  })
}
