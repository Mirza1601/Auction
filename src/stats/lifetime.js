import { balls as parseOvers, dismissal } from '../ratings/scorecard.js'

export const DEFAULT_STATS_SETTINGS = {
  min_balls_faced_stats: 12,
  min_balls_bowled_stats: 12,
  batting_milestone: 20,
  bowling_haul: 2,
  lifetime_stats_public: true,
}

export const RATE_KEYS = {
  batting: new Set(['strikeRate', 'average', 'boundaryPct']),
  bowling: new Set(['economy', 'average', 'strikeRate']),
  fielding: new Set(['perMatch']),
}

export function normalizeSettings(raw) {
  const s = { ...DEFAULT_STATS_SETTINGS, ...(raw || {}) }
  return {
    min_balls_faced_stats: Math.max(0, Math.round(Number(s.min_balls_faced_stats) || 0)),
    min_balls_bowled_stats: Math.max(0, Math.round(Number(s.min_balls_bowled_stats) || 0)),
    batting_milestone: Math.max(1, Math.round(Number(s.batting_milestone) || 20)),
    bowling_haul: Math.max(1, Math.round(Number(s.bowling_haul) || 2)),
    lifetime_stats_public: s.lifetime_stats_public !== false,
  }
}

export function formatOvers(totalBalls) {
  const b = Math.max(0, Math.round(Number(totalBalls) || 0))
  return `${Math.floor(b / 6)}.${b % 6}`
}

export function fmtNum(value, digits = 2) {
  return value == null || !Number.isFinite(value) ? '—' : value.toFixed(digits)
}

export function fmtPct(value) {
  return value == null || !Number.isFinite(value) ? '—' : `${value.toFixed(1)}%`
}

export function fmtBestFigures(wickets, runs) {
  return wickets == null || runs == null ? '—' : `${wickets}/${runs}`
}

const isRealDismissal = (type) => type !== 'not_out' && type !== 'retired'

function emptyBucket(id, name) {
  return {
    id,
    name: String(name || id).trim(),
    matchesSet: new Set(),
    bowledMatchesSet: new Set(),
    batting: {
      innings: 0,
      runs: 0,
      balls: 0,
      fours: 0,
      sixes: 0,
      dismissals: 0,
      highestScore: null,
      highestNotOut: false,
      milestones: 0,
    },
    bowling: {
      balls: 0,
      runs: 0,
      wickets: 0,
      bestWickets: null,
      bestRuns: null,
      hauls: 0,
    },
    fielding: {
      catches: 0,
      runOuts: 0,
      stumpings: 0,
    },
    matchLogs: new Map(),
    runsSeries: [],
    wicketsSeries: [],
  }
}

function getLog(bucket, matchNumber, match) {
  let entry = bucket.matchLogs.get(matchNumber)
  if (!entry) {
    entry = {
      matchNumber,
      playedOn: match.playedOn || null,
      teamA: match.teamA || '',
      teamB: match.teamB || '',
      result: match.result || '',
      batting: [],
      bowling: [],
      fielding: { catches: 0, runOuts: 0, stumpings: 0 },
      _bowlWickets: 0,
      _bowlRuns: 0,
      _bowlBalls: 0,
    }
    bucket.matchLogs.set(matchNumber, entry)
  }
  return entry
}

/**
 * Pure aggregation over committed, non-voided matches.
 * Reuses the exact `index` and `state` structures returned by
 * `collect(rows)` and `resolve(index, book, players)`.
 *
 * Output contains ONLY whitelisted public fields (no hashes, file names,
 * raw names, aliases, scouting priors, overrides, impact internals, or audit logs).
 */
export function computeLifetimeStats(index, state, players, rawSettings) {
  const settings = normalizeSettings(rawSettings)
  const playerMap = new Map()
  const buckets = new Map()

  for (const p of players || []) {
    if (!p?.id) continue
    playerMap.set(p.id, p.name || p.id)
    buckets.set(p.id, emptyBucket(p.id, p.name || p.id))
  }

  const ensureBucket = (id) => {
    if (!id) return null
    let b = buckets.get(id)
    if (!b) {
      b = emptyBucket(id, playerMap.get(id) || id)
      buckets.set(id, b)
    }
    return b
  }

  const committedMatches = []
  for (const [hash, entry] of index.matches.entries()) {
    const row = entry.row
    if (!row || row.voided) continue
    if (!state.games.get(hash)?.committed) continue
    committedMatches.push({ hash, row })
  }

  // Deterministic order: playedOn (if present) then stable match sequence.
  committedMatches.sort((a, b) => {
    const da = a.row.playedOn || ''
    const db = b.row.playedOn || ''
    if (da && db && da !== db) return da.localeCompare(db)
    return 0
  })

  committedMatches.forEach(({ hash, row }, idx) => {
    const matchNumber = idx + 1
    const match = row.match
    const gameIndex = index.matches.get(hash)
    const gameState = state.games.get(hash)
    const links = gameState?.links || {}
    const refs = gameIndex?.refs || []
    const matchTouched = new Set()
    const matchBowled = new Set()
    const matchLabel = row.playedOn || `M${matchNumber}`

    for (const ref of refs) {
      const id = links[ref.slot]
      if (!id) continue
      const b = ensureBucket(id)
      matchTouched.add(id)
      const log = getLog(b, matchNumber, { ...match, playedOn: row.playedOn })

      if (ref.kind === 'batting') {
        const s = ref.stats || {}
        const dType = s.type || dismissal(s.text || '').type
        const notOut = !isRealDismissal(dType)
        const runs = Number(s.runs) || 0
        const balls = Number(s.balls) || 0
        const fours = Number(s.fours) || 0
        const sixes = Number(s.sixes) || 0

        b.batting.innings += 1
        b.batting.runs += runs
        b.batting.balls += balls
        b.batting.fours += fours
        b.batting.sixes += sixes
        if (!notOut) b.batting.dismissals += 1
        if (
          b.batting.highestScore === null ||
          runs > b.batting.highestScore ||
          (runs === b.batting.highestScore && notOut && !b.batting.highestNotOut)
        ) {
          b.batting.highestScore = runs
          b.batting.highestNotOut = notOut
        }
        if (runs >= settings.batting_milestone) b.batting.milestones += 1

        log.batting.push({ runs, balls, fours, sixes, notOut, dismissalType: dType || 'not_out' })
        b.runsSeries.push({ label: matchLabel, runs, notOut })
      } else if (ref.kind === 'bowling') {
        const s = ref.stats || {}
        const bowledBalls = Number.isFinite(s.balls) ? s.balls : parseOvers(s.overs) ?? 0
        const bowledRuns = Number(s.runs) || 0
        const bowledWkts = Number(s.wickets) || 0

        matchBowled.add(id)
        b.bowling.balls += bowledBalls
        b.bowling.runs += bowledRuns
        b.bowling.wickets += bowledWkts

        log.bowling.push({
          overs: formatOvers(bowledBalls),
          balls: bowledBalls,
          runs: bowledRuns,
          wickets: bowledWkts,
        })
        log._bowlBalls += bowledBalls
        log._bowlRuns += bowledRuns
        log._bowlWickets += bowledWkts
      } else if (ref.kind === 'fielding') {
        const s = ref.stats || {}
        const dType = s.type || ''
        if (dType === 'caught') {
          b.fielding.catches += 1
          log.fielding.catches += 1
        } else if (dType === 'run_out') {
          b.fielding.runOuts += 1
          log.fielding.runOuts += 1
        } else if (dType === 'stumped') {
          b.fielding.stumpings += 1
          log.fielding.stumpings += 1
        }
      }
    }

    for (const id of matchTouched) {
      ensureBucket(id).matchesSet.add(matchNumber)
    }
    for (const id of matchBowled) {
      const b = ensureBucket(id)
      b.bowledMatchesSet.add(matchNumber)
      const log = b.matchLogs.get(matchNumber)
      if (log) {
        if (log._bowlWickets >= settings.bowling_haul) b.bowling.hauls += 1
        if (
          b.bowling.bestWickets === null ||
          log._bowlWickets > b.bowling.bestWickets ||
          (log._bowlWickets === b.bowling.bestWickets && log._bowlRuns < b.bowling.bestRuns)
        ) {
          b.bowling.bestWickets = log._bowlWickets
          b.bowling.bestRuns = log._bowlRuns
        }
        b.wicketsSeries.push({ label: matchLabel, wickets: log._bowlWickets })
      }
    }
  })

  const projectedPlayers = [...buckets.values()]
    .map((b) => {
      const matches = b.matchesSet.size
      const bat = b.batting
      const bowl = b.bowling
      const fld = b.fielding
      const notOuts = Math.max(0, bat.innings - bat.dismissals)
      const contributions = fld.catches + fld.runOuts + fld.stumpings
      const log = [...b.matchLogs.values()].map(
        ({ _bowlWickets, _bowlRuns, _bowlBalls, ...clean }) => clean,
      )

      return {
        id: b.id,
        name: b.name,
        matches,
        batting: {
          innings: bat.innings,
          runs: bat.runs,
          balls: bat.balls,
          fours: bat.fours,
          sixes: bat.sixes,
          dismissals: bat.dismissals,
          notOuts,
          strikeRate: bat.balls > 0 ? (bat.runs / bat.balls) * 100 : null,
          average: bat.dismissals > 0 ? bat.runs / bat.dismissals : null,
          highestScore: bat.highestScore,
          highestNotOut: bat.highestNotOut,
          highestLabel:
            bat.highestScore == null ? '—' : `${bat.highestScore}${bat.highestNotOut ? '*' : ''}`,
          milestones: bat.milestones,
          boundaryPct: bat.balls > 0 ? ((bat.fours + bat.sixes) / bat.balls) * 100 : null,
          lowSample: bat.balls < settings.min_balls_faced_stats,
        },
        bowling: {
          matchesBowled: b.bowledMatchesSet.size,
          balls: bowl.balls,
          overs: formatOvers(bowl.balls),
          runs: bowl.runs,
          wickets: bowl.wickets,
          economy: bowl.balls > 0 ? (bowl.runs * 6) / bowl.balls : null,
          average: bowl.wickets > 0 ? bowl.runs / bowl.wickets : null,
          strikeRate: bowl.wickets > 0 ? bowl.balls / bowl.wickets : null,
          bestWickets: bowl.bestWickets,
          bestRuns: bowl.bestRuns,
          bestFigures: fmtBestFigures(bowl.bestWickets, bowl.bestRuns),
          hauls: bowl.hauls,
          lowSample: bowl.balls < settings.min_balls_bowled_stats,
        },
        fielding: {
          matches,
          catches: fld.catches,
          runOuts: fld.runOuts,
          stumpings: fld.stumpings,
          contributions,
          perMatch: matches > 0 ? contributions / matches : null,
        },
        runsSeries: b.runsSeries,
        wicketsSeries: b.wicketsSeries,
        log,
      }
    })
    .sort((a, b) => a.name.localeCompare(b.name))

  return {
    updatedAt: new Date().toISOString(),
    matchesCounted: committedMatches.length,
    settings,
    players: projectedPlayers,
  }
}

export function sortStats(players, discipline, key, direction = 'desc') {
  const isRate = RATE_KEYS[discipline]?.has(key)
  const factor = direction === 'asc' ? 1 : -1

  return [...players].sort((a, b) => {
    if (key === 'name') {
      return a.name.localeCompare(b.name) * factor
    }
    const sectionA = discipline === 'fielding' ? a.fielding : a[discipline]
    const sectionB = discipline === 'fielding' ? b.fielding : b[discipline]

    // When sorting by a rate stat, low-sample players always sort to the bottom.
    if (isRate && (discipline === 'batting' || discipline === 'bowling')) {
      if (sectionA.lowSample !== sectionB.lowSample) {
        return sectionA.lowSample ? 1 : -1
      }
    }

    let va = sectionA[key]
    let vb = sectionB[key]
    if (key === 'matches') {
      va = a.matches
      vb = b.matches
    }

    if (key === 'bestFigures') {
      const wa = a.bowling.bestWickets ?? -1
      const wb = b.bowling.bestWickets ?? -1
      if (wa !== wb) return (wa - wb) * factor
      const ra = a.bowling.bestRuns ?? Number.POSITIVE_INFINITY
      const rb = b.bowling.bestRuns ?? Number.POSITIVE_INFINITY
      if (ra !== rb) return (rb - ra) * factor
      return a.name.localeCompare(b.name)
    }

    const aNull = va == null || !Number.isFinite(va)
    const bNull = vb == null || !Number.isFinite(vb)
    if (aNull !== bNull) return aNull ? 1 : -1
    if (aNull && bNull) return a.name.localeCompare(b.name)
    if (va !== vb) return (va - vb) * factor
    return a.name.localeCompare(b.name)
  })
}

export function computeLeaders(players, settings = DEFAULT_STATS_SETTINGS) {
  const active = players.filter((p) => p.matches > 0)
  const pickTop = (list, getVal, { lowerBetter = false, qualify } = {}) => {
    const eligible = qualify ? list.filter(qualify) : list
    const valid = eligible.filter((p) => {
      const v = getVal(p)
      return v != null && Number.isFinite(v)
    })
    if (!valid.length) return null
    valid.sort((a, b) => {
      const diff = getVal(a) - getVal(b)
      if (diff !== 0) return lowerBetter ? diff : -diff
      return a.name.localeCompare(b.name)
    })
    return valid[0]
  }

  const bestBowl = [...active]
    .filter((p) => p.bowling.bestWickets != null)
    .sort((a, b) => {
      if (b.bowling.bestWickets !== a.bowling.bestWickets)
        return b.bowling.bestWickets - a.bowling.bestWickets
      if (a.bowling.bestRuns !== b.bowling.bestRuns) return a.bowling.bestRuns - b.bowling.bestRuns
      return a.name.localeCompare(b.name)
    })[0]

  const batSR = pickTop(active, (p) => p.batting.strikeRate, {
    qualify: (p) => !p.batting.lowSample && p.batting.balls >= settings.min_balls_faced_stats,
  })
  const bowlEco = pickTop(active, (p) => p.bowling.economy, {
    lowerBetter: true,
    qualify: (p) => !p.bowling.lowSample && p.bowling.balls >= settings.min_balls_bowled_stats,
  })
  const topRuns = pickTop(active, (p) => p.batting.runs)
  const topSixes = pickTop(active, (p) => p.batting.sixes)
  const topHS = pickTop(active, (p) => p.batting.highestScore)
  const topWkts = pickTop(active, (p) => p.bowling.wickets)
  const topHauls = pickTop(active, (p) => p.bowling.hauls)
  const topCatches = pickTop(active, (p) => p.fielding.catches)
  const topRunOuts = pickTop(active, (p) => p.fielding.runOuts)
  const topStumpings = pickTop(active, (p) => p.fielding.stumpings)
  const topContrib = pickTop(active, (p) => p.fielding.contributions)

  return {
    batting: [
      { key: 'runs', label: 'Most runs', player: topRuns, value: topRuns ? String(topRuns.batting.runs) : '—' },
      { key: 'sixes', label: 'Most sixes', player: topSixes, value: topSixes ? String(topSixes.batting.sixes) : '—' },
      {
        key: 'strikeRate',
        label: 'Highest SR',
        subtitle: `min ${settings.min_balls_faced_stats} balls`,
        player: batSR,
        value: batSR ? fmtNum(batSR.batting.strikeRate, 2) : '—',
      },
      {
        key: 'highestScore',
        label: 'Highest score',
        player: topHS,
        value: topHS ? topHS.batting.highestLabel : '—',
      },
    ],
    bowling: [
      { key: 'wickets', label: 'Most wickets', player: topWkts, value: topWkts ? String(topWkts.bowling.wickets) : '—' },
      {
        key: 'economy',
        label: 'Best economy',
        subtitle: `min ${settings.min_balls_bowled_stats} balls`,
        player: bowlEco,
        value: bowlEco ? fmtNum(bowlEco.bowling.economy, 2) : '—',
      },
      {
        key: 'bestFigures',
        label: 'Best figures',
        player: bestBowl || null,
        value: bestBowl ? bestBowl.bowling.bestFigures : '—',
      },
      {
        key: 'hauls',
        label: `Most ${settings.bowling_haul}-wicket hauls`,
        player: topHauls,
        value: topHauls ? String(topHauls.bowling.hauls) : '—',
      },
    ],
    fielding: [
      { key: 'catches', label: 'Most catches', player: topCatches, value: topCatches ? String(topCatches.fielding.catches) : '—' },
      { key: 'runOuts', label: 'Most run-outs', player: topRunOuts, value: topRunOuts ? String(topRunOuts.fielding.runOuts) : '—' },
      { key: 'stumpings', label: 'Most stumpings', player: topStumpings, value: topStumpings ? String(topStumpings.fielding.stumpings) : '—' },
      {
        key: 'contributions',
        label: 'Most contributions',
        player: topContrib,
        value: topContrib ? String(topContrib.fielding.contributions) : '—',
      },
    ],
  }
}

export function findPublishedRating(state, player) {
  const pub = state?.market?.publication
  if (!pub?.cards?.length || !player) return null
  const byId = pub.cards.find((c) => c.id === player.id)
  if (byId) return byId
  const norm = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ')
  const target = norm(player.name)
  const matches = pub.cards.filter((c) => norm(c.name) === target)
  return matches.length === 1 ? matches[0] : null
}

export function findStatsPlayer(stats, playerOrName) {
  if (!stats?.players?.length || !playerOrName) return null
  if (typeof playerOrName === 'object') {
    const id = playerOrName.masterPlayerId || playerOrName.id
    const byId = stats.players.find((p) => p.id === id)
    if (byId) return byId
    const norm = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ')
    const target = norm(playerOrName.name)
    const matches = stats.players.filter((p) => norm(p.name) === target)
    return matches.length === 1 ? matches[0] : null
  }
  const byId = stats.players.find((p) => p.id === playerOrName)
  return byId || null
}

export const FORBIDDEN_PUBLIC_KEYS = new Set([
  'hash',
  'file',
  'source_file_name',
  'raw_name',
  'rawName',
  'aliases',
  'scouting_prior_bat',
  'scouting_prior_bowl',
  'scouting_prior_field',
  'rating_override',
  'base_price_override_lakh',
  'impact',
  'audit',
  'links',
  'directory',
  'book',
  'events',
  'constants',
  'health',
  'profiles',
])
