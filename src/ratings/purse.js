import { cardFor, profileId } from './pricing.js'

export const purseDefaults = {
  competitiveness_m: 3.0,
  purse_round_cr: 5,
  purse_min_cr: 30,
  purse_max_cr: 60,
}

export const pursePresets = [
  { key: 'tight', label: 'Tight', m: 2.0 },
  { key: 'balanced', label: 'Balanced', m: 2.5 },
  { key: 'loose', label: 'Loose', m: 3.0 },
  { key: 'max', label: 'Max', m: 3.4 },
]

export const roundHalfUp = (value, step) =>
  Math.floor(value / step + 0.5 + 1e-10) * step

export function validatePurseSettings(s) {
  const m = Number(s.competitiveness_m)
  const roundCr = Number(s.purse_round_cr)
  const minCr = Number(s.purse_min_cr)
  const maxCr = Number(s.purse_max_cr)
  if (!Number.isFinite(m) || m <= 0) throw Error('competitiveness_m must be a positive number.')
  if (!Number.isFinite(roundCr) || roundCr <= 0) throw Error('purse_round_cr must be positive.')
  if (!Number.isFinite(minCr) || !Number.isFinite(maxCr) || minCr <= 0 || maxCr < minCr)
    throw Error('Check purse min and max bounds (cr).')
  return { competitiveness_m: m, purse_round_cr: roundCr, purse_min_cr: minCr, purse_max_cr: maxCr }
}

export function maxCaptainPrice(captains = {}) {
  return Math.max(0, ...Object.values(captains).map((c) => Number(c?.price) || 0))
}

export function validateManualPurse(purseLakh, captains = {}) {
  if (!Number.isSafeInteger(purseLakh) || purseLakh <= 0 || purseLakh % 50 !== 0) {
    throw Error('Manual purse override must be a positive multiple of 50 lakh (0.5 cr).')
  }
  const highestCap = maxCaptainPrice(captains)
  if (purseLakh < highestCap) {
    throw Error(`Purse cannot be below the highest captain price (${highestCap / 100} cr).`)
  }
  return purseLakh
}

export function computePurse({
  pool = [],
  publication,
  teams = 2,
  squadSize = 8,
  settings = {},
}) {
  if (publication?.status !== 'published') {
    throw Error('Only a published rating run can be used to compute the auction purse.')
  }
  const T = Number(teams)
  const S = Number(squadSize)
  if (!Number.isSafeInteger(T) || T <= 0) throw Error('Number of teams (T) must be a positive integer.')
  if (!Number.isSafeInteger(S) || S <= 0) throw Error('Squad size (S) must be a positive integer.')

  const cfg = validatePurseSettings({ ...purseDefaults, ...settings })
  const poolCount = pool.length
  const targetSlots = T * S
  const N = Math.min(targetSlots, poolCount)
  const poolShort = poolCount < targetSlots
  const warning = poolShort
    ? `Pool has ${poolCount} players, which is smaller than T × S (${targetSlots}). Using all ${N} players.`
    : ''

  const priced = pool
    .map((p) => {
      const card = cardFor(publication, profileId(p))
      return {
        id: p.id,
        profileId: profileId(p),
        name: p.name ?? card.name ?? '',
        overall: card.overall ?? null,
        basePriceLakh: card.basePriceLakh,
      }
    })
    .sort((a, b) => {
      const ao = a.overall ?? -1
      const bo = b.overall ?? -1
      if (bo !== ao) return bo - ao
      if (b.basePriceLakh !== a.basePriceLakh) return b.basePriceLakh - a.basePriceLakh
      return a.name.localeCompare(b.name)
    })

  const top = priced.slice(0, N)
  const vLakh = top.reduce((sum, p) => sum + p.basePriceLakh, 0)
  const vCr = vLakh / 100
  const avgBaseLakh = N ? Math.round(vLakh / N) : 0

  const rawCr = (cfg.competitiveness_m * vCr) / T
  const clampedCr = Math.max(cfg.purse_min_cr, Math.min(cfg.purse_max_cr, rawCr))
  const roundedCr = roundHalfUp(clampedCr, cfg.purse_round_cr)
  const purseCr = Math.max(cfg.purse_min_cr, Math.min(cfg.purse_max_cr, roundedCr))
  const purseLakh = Math.round(purseCr * 100)

  return {
    teams: T,
    squadSize: S,
    poolCount,
    N,
    vLakh,
    vCr,
    avgBaseLakh,
    rawCr,
    clampedCr,
    purseCr,
    purseLakh,
    m: cfg.competitiveness_m,
    runId: publication.id,
    poolShort,
    warning,
    settings: cfg,
    topPlayers: top,
  }
}

export function auctionReport(state) {
  const m = state?.market
  const history = Array.isArray(state?.auctionHistory) ? state.auctionHistory : []
  const pool = Array.isArray(state?.playerPool) ? state.playerPool : []
  const byPoolId = new Map(pool.map((p) => [p.id, p]))

  const baseFor = (sale) => {
    const p = byPoolId.get(sale.playerId)
    if (p?.basePriceLakh != null) return p.basePriceLakh
    if (p?.basePrice != null) return Math.round(Number(p.basePrice) * 100)
    if (m?.publication && p) return cardFor(m.publication, profileId(p)).basePriceLakh
    return 0
  }

  const sold = history.filter((h) => !h.unsold && h.team)
  const unsold = history.filter((h) => h.unsold || !h.team)
  const sumSoldLakh = sold.reduce(
    (sum, h) => sum + (h.amountLakh ?? Math.round((Number(h.amount) || 0) * 100)),
    0,
  )
  const sumBaseLakh = sold.reduce((sum, h) => sum + baseFor(h), 0)
  const avgPremium = sumBaseLakh > 0 ? sumSoldLakh / sumBaseLakh : null

  const sides = ['A', 'B']
  const startPurseLakh =
    m?.purseLakh ??
    Math.round(((Number(state?.teamA?.purse) || 0) + (state?.teamA?.players?.length ? 0 : 0)) * 100)

  const teams = sides.map((side) => {
    const t = state?.['team' + side] || {}
    const leftLakh = m
      ? m.purseLakh - m.ledger.reduce((s, e) => s + (e.side === side ? e.amount : 0), 0)
      : t.purseLakh ?? Math.round((Number(t.purse) || 0) * 100)
    const capPrice = m?.captains?.[side]?.price ?? 0
    const spentLakh = m ? m.purseLakh - leftLakh : sold
      .filter((h) => h.team === side)
      .reduce((s, h) => s + (h.amountLakh ?? Math.round((Number(h.amount) || 0) * 100)), 0)
    const playersBought = Array.isArray(t.players) ? t.players.length : sold.filter((h) => h.team === side).length
    return {
      side,
      name: t.teamName || `Team ${side}`,
      captain: t.captain || '',
      captainPriceLakh: capPrice,
      spentLakh,
      leftLakh,
      playersBought,
    }
  })

  const totalLeftLakh = teams.reduce((s, t) => s + Math.max(0, t.leftLakh), 0)
  const totalStartLakh = m ? m.purseLakh * sides.length : startPurseLakh * sides.length
  const usedM = m?.purseSnapshot?.m ?? null
  const purseSource = m?.purseSource ?? 'legacy'

  let note = 'Run an auction to compare actual premium against target m.'
  if (avgPremium != null && usedM != null) {
    if (avgPremium > usedM + 0.3) {
      note = 'Average premium is well above m — lower m next time.'
    } else if (totalStartLakh > 0 && totalLeftLakh / totalStartLakh >= 0.25) {
      note = 'A lot of purse is left over — raise m next time.'
    } else {
      note = 'Average premium stayed close to target m.'
    }
  } else if (avgPremium != null && usedM == null) {
    note = 'Legacy auction — no competitiveness multiplier (m) recorded.'
  }

  return {
    id: m?.id ?? 'legacy',
    title: m?.id ? `Auction ${m.id.slice(0, 8)}` : 'Legacy Auction',
    purseLakh: m?.purseLakh ?? null,
    purseSource,
    m: usedM,
    soldCount: sold.length,
    unsoldCount: unsold.length,
    sumSoldLakh,
    sumBaseLakh,
    avgPremium,
    totalLeftLakh,
    teams,
    note,
    snapshot: m?.purseSnapshot ?? null,
  }
}
