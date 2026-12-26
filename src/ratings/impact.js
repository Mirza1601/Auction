import { balls, checkInnings } from './scorecard.js'

export const quality = (rating, s) =>
  Math.max(s.q_min, Math.min(s.q_max, 1 + s.quality_slope * (rating - s.quality_center)))
export const adjust = (value, q) => (value >= 0 ? value * q : value / q)
export const battingImpact = (runs, faced, rpb, q, outs, s) =>
  adjust(runs - faced * rpb, q) - outs * s.dismissal_cost
export function winner(text, teams) {
  const normalize = (x) => x.trim().toLowerCase().replace(/\s+/g, ' ')
  const match = /^(.+?)\s+won(?:\s+by\b.*)?[.!]?$/i.exec((text ?? '').trim())
  if (!match || /\b(tied|abandoned|no result)\b/i.test(text)) return null
  const found = teams.filter((t) => normalize(t) === normalize(match[1]))
  return found.length === 1 ? found[0] : null
}
export function opposition(entries, id) {
  let sum = 0,
    n = 0
  for (const x of entries)
    if (x.id !== id && x.n > 0) {
      sum += x.n * x.q
      n += x.n
    }
  return n ? sum / n : 1
}
export function finishMatch(entries, won, s) {
  for (const e of entries) {
    const raw = e.batImpact + e.bowlImpact + e.fieldImpact
    e.resultFactor = raw > 0 && e.teams.length === 1 && e.teams[0] === won ? s.win_factor : 1
    e.total = raw * e.resultFactor
  }
  const best = Math.max(...entries.map((e) => e.total))
  const heroes = entries.filter((e) => Math.abs(e.total - best) < 1e-10)
  for (const e of entries) {
    e.hero = heroes.includes(e)
    e.heroBonus = e.hero ? s.hero_bonus / heroes.length : 0
    e.total += e.heroBonus
  }
}
const wickets = new Set(['bowled', 'caught', 'lbw', 'stumped', 'hit_wicket'])
const fieldEvents = { caught: 'catch', run_out: 'runout', stumped: 'stumping' }
export function scoreMatches(index, state, stats, base, s) {
  const who = new Map(base.map((p) => [p.id, p]))
  const history = new Map(),
    events = [],
    summary = new Map()
  const sum = (k) => [...stats.totals.values()].reduce((n, t) => n + t[k], 0)
  const batRpb = sum('faced') ? sum('runs') / sum('faced') : 0
  const ratedBowlers = base.filter((p) => !p.pureBatter)
  const bowled = ratedBowlers.reduce((n, p) => n + p.counts.bowled, 0)
  const bowlRpb = bowled ? ratedBowlers.reduce((n, p) => n + p.counts.conceded, 0) / bowled : 0
  for (const hash of stats.included) {
    const game = index.matches.get(hash),
      { links } = state.games.get(hash)
    const { innings, result } = game.row.match
    const teams = innings.map((i) => i.team)
    const won = winner(result, teams)
    const entries = new Map()
    function entry(id, side) {
      if (!entries.has(id))
        entries.set(id, {
          id,
          name: who.get(id).name,
          hash,
          file: game.row.file,
          teams: [],
          opponents: [],
          batImpact: 0,
          bowlImpact: 0,
          fieldImpact: 0,
          oppBowlQuality: 1,
          oppBatQuality: 1,
          oppositionByInnings: [],
        })
      const e = entries.get(id)
      if (!e.teams.includes(teams[side])) {
        e.teams.push(teams[side])
        e.opponents.push(teams[1 - side])
      }
      return e
    }
    for (const [i, inn] of innings.entries()) {
      function participants(rows, kind) {
        return rows.map((row, j) => {
          const id = links[i + ':' + j + ':' + kind]
          return {
            id,
            n: kind === 'bat' ? row.balls : who.get(id).pureBatter ? 0 : balls(row.overs),
            q: who.get(id)[kind] == null ? 1 : quality(who.get(id)[kind] / 20, s),
          }
        })
      }
      const decisions =
        game.row.check?.checks[i].decisions ?? checkInnings(inn, s.ball_tolerance).decisions
      const batters = participants(inn.batting, 'bat'),
        bowlers = participants(inn.bowling, 'bowl')
      // Compute each innings separately. A player's two turns in the same innings
      // share the same opposing attack and both real dismissals incur their cost.
      const batting = new Map(),
        bowling = new Map()
      for (const [j, b] of inn.batting.entries()) {
        const { id, q } = batters[j]
        const d = decisions[j]
        const t = batting.get(id) || { runs: 0, balls: 0, outs: 0 }
        t.runs += b.runs
        t.balls += b.balls
        if (d && !['retired', 'not_out', 'other'].includes(d.type)) t.outs++
        batting.set(id, t)
        function credit(kind, slot) {
          const recipient = links[i + ':' + j + ':' + slot]
          if (!recipient) throw Error('Missing credit for ' + game.row.file)
          const e = entry(recipient, 1 - i)
          const excluded = kind === 'wicket' && who.get(recipient).pureBatter
          const earned = excluded ? 0 : s[kind + '_value'] * q
          if (kind === 'wicket') e.bowlImpact += earned
          else e.fieldImpact += earned
          events.push({
            hash,
            file: game.row.file,
            innings: i + 1,
            position: j + 1,
            playerId: recipient,
            player: e.name,
            event: kind,
            dismissal: d.type,
            batterId: id,
            batter: who.get(id).name,
            batRating: who.get(id).bat,
            multiplier: q,
            earned,
          })
        }
        if (wickets.has(d?.type)) credit('wicket', 'credit')
        if (fieldEvents[d?.type] && (d.type !== 'run_out' || d.fielder))
          credit(fieldEvents[d.type], 'field')
      }
      for (const [j, b] of inn.bowling.entries()) {
        const { id, n } = bowlers[j],
          t = bowling.get(id) || { balls: 0, runs: 0 }
        t.balls += n
        t.runs += b.runs
        bowling.set(id, t)
      }
      for (const [id, t] of batting) {
        const e = entry(id, i)
        const q = opposition(bowlers, id)
        e.oppositionByInnings.push({ innings: i + 1, against: 'bowl', quality: q, balls: t.balls })
        e.batImpact += battingImpact(t.runs, t.balls, batRpb, q, t.outs, s)
      }
      for (const [id, t] of bowling) {
        const e = entry(id, 1 - i),
          q = opposition(batters, id)
        if (who.get(id).pureBatter) continue
        e.oppositionByInnings.push({ innings: i + 1, against: 'bat', quality: q, balls: t.balls })
        e.bowlImpact += adjust(t.balls * bowlRpb - t.runs, q)
      }
    }
    finishMatch([...entries.values()], won, s)
    for (const [id, e] of entries) {
      // Keep exact qualities for each innings alongside the exposure-weighted display summary.
      const mean = (kind) => {
        const values = e.oppositionByInnings.filter((x) => x.against === kind)
        const n = values.reduce((a, v) => a + v.balls, 0)
        if (!values.length) return 1
        return values.reduce((a, v) => a + v.quality * (n ? v.balls : 1), 0) / (n || values.length)
      }
      e.oppBowlQuality = mean('bowl')
      e.oppBatQuality = mean('bat')
      if (!history.has(id)) history.set(id, [])
      history.get(id).push(e)
      const t = summary.get(id) || {
        batImpact: 0,
        bowlImpact: 0,
        fieldImpact: 0,
        total: 0,
        heroes: 0,
      }
      for (const k of ['batImpact', 'bowlImpact', 'fieldImpact', 'total']) t[k] += e[k]
      if (e.hero) t.heroes++
      t.average = t.total / history.get(id).length
      summary.set(id, t)
    }
  }
  return { history, events, summary, constants: { batRpb, bowlRpb } }
}
