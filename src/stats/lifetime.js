import { chronological, label as dayLabel } from '../cards/date.js'
import { countLine, matchLines } from './matches.js'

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

export function summarize({ id, name, log }, settings = DEFAULT_STATS_SETTINGS) {
  const matches = log.length
  const bat = {
    innings: 0,
    runs: 0,
    balls: 0,
    fours: 0,
    sixes: 0,
    dismissals: 0,
    highestScore: null,
    highestNotOut: false,
    milestones: 0,
  }
  const bowl = { balls: 0, runs: 0, wickets: 0, bestWickets: null, bestRuns: null, hauls: 0 }
  const fld = { catches: 0, runOuts: 0, stumpings: 0 }
  const b = { id, name, runsSeries: [], wicketsSeries: [] }
  let matchesBowled = 0,
    notOuts = 0
  for (const line of log) {
    const t = countLine(line),
      label =
        'dayOrder' in line
          ? 'Match ' + line.matchNumber + (line.playedOn ? ' / ' + dayLabel(line.playedOn) : '')
          : line.playedOn || 'M' + line.matchNumber
    if (t.innings) {
      bat.innings++
      if (!t.outs) notOuts++
    }
    bat.runs += t.runs
    bat.balls += t.faced
    bat.fours += t.fours
    bat.sixes += t.sixes
    bat.dismissals += t.outs
    for (const { runs, notOut } of line.batting) {
      if (
        bat.highestScore === null ||
        runs > bat.highestScore ||
        (runs === bat.highestScore && notOut)
      ) {
        bat.highestScore = runs
        bat.highestNotOut = notOut
      }
      if (runs >= settings.batting_milestone) bat.milestones++
      b.runsSeries.push({ label, runs, notOut })
    }
    if (line.bowling.length) {
      matchesBowled++
      bowl.balls += t.bowled
      bowl.runs += t.conceded
      bowl.wickets += t.wickets
      if (t.wickets >= settings.bowling_haul) bowl.hauls++
      if (
        bowl.bestWickets === null ||
        t.wickets > bowl.bestWickets ||
        (t.wickets === bowl.bestWickets && t.conceded < bowl.bestRuns)
      ) {
        bowl.bestWickets = t.wickets
        bowl.bestRuns = t.conceded
      }
    }
    b.wicketsSeries.push({ label, wickets: t.wickets })
    for (const k of Object.keys(fld)) fld[k] += t[k]
  }
  const contributions = fld.catches + fld.runOuts + fld.stumpings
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
      matchesBowled: matchesBowled,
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
}
export function computeLifetimeStats(index, state, players, rawSettings) {
  const settings = normalizeSettings(rawSettings)
  const roster = new Map(players.map(({ id, name }) => [id, { id, name, log: [] }]))
  const games = [...index.matches].filter(
    ([hash, g]) => state.games.get(hash)?.committed && !g.row.voided,
  )
  const numbers = new Map(
    [...index.matches].map(([hash, g], i) => [hash, g.row.matchNumber ?? i + 1]),
  )
  if (games.some(([, g]) => g.row.matchNumber) || games.every(([, g]) => g.row.playedOn))
    games.sort(([a, ga], [b, gb]) =>
      chronological(
        { ...ga.row, matchNumber: numbers.get(a) },
        { ...gb.row, matchNumber: numbers.get(b) },
      ),
    )
  games.forEach(([hash, game], i) => {
    for (const [id, line] of matchLines(game, state.games.get(hash), numbers.get(hash))) {
      if (!roster.has(id)) throw Error('Unknown player in ' + game.row.file)
      roster.get(id).log.push(line)
    }
  })
  return {
    updatedAt: new Date().toISOString(),
    matchesCounted: games.length,
    scorecards: games.flatMap(([, g], i) =>
      (g.row.match.innings || []).map((inn, side) => ({
        matchNumber: numbers.get(g.row.hash),
        side,
        team: inn.team,
        runs: inn.runs,
        wickets: inn.wickets,
        overs: inn.overs,
        extras: inn.extras.total,
      })),
    ),
    settings,
    players: [...roster.values()]
      .map((p) => summarize(p, settings))
      .sort((a, b) => a.name.localeCompare(b.name)),
  }
}
export function compareValues(a, b, dir) {
  if (a == null || b == null) return Number(a == null) - Number(b == null)
  const factor = dir === 'asc' ? 1 : -1
  return factor * (typeof a === 'string' ? a.localeCompare(b) : a - b)
}
export function metric(p, d, k) {
  return k === 'matches'
    ? p.matches
    : k === 'name'
      ? p.name
      : p[d][k === 'bestFigures' ? 'bestWickets' : k === 'overs' ? 'balls' : k]
}
export function sortStats(players, d, k, dir = 'desc') {
  const tie = { batting: 'runs', bowling: 'wickets', fielding: 'contributions' }[d]
  return [...players].sort((a, b) => {
    const x = metric(a, d, k),
      y = metric(b, d, k)
    const low =
      RATE_KEYS[d]?.has(k) && x != null && y != null
        ? Number(!!a[d].lowSample) - Number(!!b[d].lowSample)
        : 0
    return (
      low ||
      compareValues(x, y, dir) ||
      (k === 'bestFigures' &&
        compareValues(a.bowling.bestRuns, b.bowling.bestRuns, dir === 'desc' ? 'asc' : 'desc')) ||
      b[d][tie] - a[d][tie] ||
      a.name.localeCompare(b.name)
    )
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
      {
        key: 'runs',
        label: 'Most runs',
        player: topRuns,
        value: topRuns ? String(topRuns.batting.runs) : '—',
      },
      {
        key: 'sixes',
        label: 'Most sixes',
        player: topSixes,
        value: topSixes ? String(topSixes.batting.sixes) : '—',
      },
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
      {
        key: 'wickets',
        label: 'Most wickets',
        player: topWkts,
        value: topWkts ? String(topWkts.bowling.wickets) : '—',
      },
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
      {
        key: 'catches',
        label: 'Most catches',
        player: topCatches,
        value: topCatches ? String(topCatches.fielding.catches) : '—',
      },
      {
        key: 'runOuts',
        label: 'Most run-outs',
        player: topRunOuts,
        value: topRunOuts ? String(topRunOuts.fielding.runOuts) : '—',
      },
      {
        key: 'stumpings',
        label: 'Most stumpings',
        player: topStumpings,
        value: topStumpings ? String(topStumpings.fielding.stumpings) : '—',
      },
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
  if (pub?.status !== 'published' || !pub?.cards?.length || !player) return null
  const byId = pub.cards.find((c) => c.id === player.id)
  if (byId) return byId
  const norm = (s) =>
    String(s || '')
      .trim()
      .toLowerCase()
      .replace(/\s+/g, ' ')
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
    const norm = (s) =>
      String(s || '')
        .trim()
        .toLowerCase()
        .replace(/\s+/g, ' ')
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
