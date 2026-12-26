import { balls, dismissal } from '../ratings/scorecard.js'

export const zero = () => ({
  matches: 0,
  innings: 0,
  runs: 0,
  faced: 0,
  fours: 0,
  sixes: 0,
  outs: 0,
  bowled: 0,
  conceded: 0,
  wickets: 0,
  catches: 0,
  runOuts: 0,
  stumpings: 0,
})
export function countLine(line) {
  const t = { ...zero(), matches: 1, ...line.fielding }
  for (const r of line.batting) {
    t.innings++
    t.runs += r.runs
    t.faced += r.balls
    t.fours += r.fours
    t.sixes += r.sixes
    if (!r.notOut) t.outs++
  }
  for (const r of line.bowling) {
    t.bowled += r.balls
    t.conceded += r.runs
    t.wickets += r.wickets
  }
  return t
}
export function matchLines(game, linked, matchNumber, attendance = true) {
  const { match, playedOn } = game.row
  const lines = new Map()
  function ensure(id) {
    if (!id) throw Error('Missing identity in ' + game.row.file)
    if (!lines.has(id))
      lines.set(id, {
        matchNumber,
        playedOn: playedOn || null,
        teamA: match.teamA,
        teamB: match.teamB,
        result: match.result,
        batting: [],
        bowling: [],
        fielding: { catches: 0, runOuts: 0, stumpings: 0 },
      })
    return lines.get(id)
  }
  for (const ref of game.refs) {
    if (ref.kind === 'bowler credit') continue
    const l = ensure(linked.links[ref.slot]),
      r = ref.stats,
      side = ref.side
    if (ref.kind === 'batting') {
      const type = r.type || dismissal(r.text || '').type
      l.batting.push({
        side,
        runs: +r.runs,
        balls: +r.balls,
        fours: +r.fours,
        sixes: +r.sixes,
        notOut: ['retired', 'not_out', 'other'].includes(type),
        dismissalType: type,
      })
    } else if (ref.kind === 'bowling') {
      const n = balls(r.overs) ?? r.balls
      l.bowling.push({
        side,
        balls: n,
        overs: Math.floor(n / 6) + '.' + (n % 6),
        runs: +r.runs,
        wickets: +r.wickets,
      })
    } else if (ref.kind === 'fielding') {
      const key = { caught: 'catches', run_out: 'runOuts', stumped: 'stumpings' }[r.type]
      if (key) l.fielding[key]++
    }
  }
  if (attendance) for (const id of game.row.attendance || []) ensure(id)
  return lines
}
export function aggregate(index, state) {
  const totals = new Map(),
    history = new Map(),
    included = []
  for (const [hash, game] of index.matches) {
    const linked = state.games.get(hash)
    if (!linked?.committed || game.row.voided) continue
    included.push(hash)
    // Preserve rating exposure by counting recorded turns and excluding attendance-only notes.
    for (const [id, line] of matchLines(game, linked, included.length, false)) {
      const t = countLine(line)
      if (!totals.has(id)) {
        totals.set(id, zero())
        history.set(id, [])
      }
      for (const k of Object.keys(t)) totals.get(id)[k] += t[k]
      history.get(id).push({ hash, file: game.row.file, ...t })
    }
  }
  return { totals, history, included }
}
