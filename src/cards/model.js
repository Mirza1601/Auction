import { normalize } from '../ratings/identities.js'
import { review, balls } from '../ratings/scorecard.js'
import { formatOvers, summarize } from '../stats/lifetime.js'
import { matchLines } from '../stats/matches.js'
export const formats = ['PDF', 'Excel', 'PNG', 'Print']
export { chronological } from './date.js'
import { chronological } from './date.js'
export { iso, local, parseDate, label } from './date.js'
import { label } from './date.js'
export const heading = (c) => label(c.playedOn) + (c.title ? ' · ' + c.title : '')
export const filename = (c) =>
  ('Match ' + c.matchNumber + ' - ' + c.innings.map((i) => i.team).join(' v '))
    .replace(/[^A-Za-z0-9 ._-]/g, '')
    .trim()
    .slice(0, 180)
export function project(game, linked, players) {
  if (!linked?.committed || game.row.voided) return null
  const { match } = game.row,
    check = game.row.check || review(match)
  const names = new Map(players.map((p) => [p.id, p.name]))
  const lines = matchLines(game, linked, 0)
  function who(slot) {
    const id = linked.links[slot],
      name = names.get(id)
    if (!name) throw Error('Unresolved scorecard player')
    return { id, name }
  }
  return {
    lines: [...lines].map(([id, line]) => ({ id, name: names.get(id), log: [line] })),
    result: match.result,
    innings: match.innings.map((inn, i) => {
      const at = (j, k) => who(i + ':' + j + ':' + k)
      const batting = inn.batting.map((b, j) => {
        const p = at(j, 'bat'),
          d = check.checks[i].decisions[j]
        const bowler = d.bowler ? at(j, 'credit') : null,
          fielder = d.fielder ? at(j, 'field') : null
        const how = {
          retired: 'Retired - Not out',
          not_out: 'Not out',
          hit_wicket: 'Hit wicket',
          caught: 'c ' + fielder?.name + ' b ' + bowler?.name,
          stumped: 'st ' + fielder?.name + ' b ' + bowler?.name,
          run_out: 'Run out' + (fielder ? ' (' + fielder.name + ')' : ''),
          bowled: 'b ' + bowler?.name,
          lbw: 'lbw b ' + bowler?.name,
        }[d.type]
        const { runs, balls, fours, sixes } = b
        return {
          ...p,
          how,
          runs,
          balls,
          fours,
          sixes,
          sr: summarize({ ...p, log: [{ batting: [b], bowling: [], fielding: {} }] }).batting
            .strikeRate,
          bowlerId: bowler?.id,
          bowlerName: bowler?.name,
          fielderId: fielder?.id,
          fielderName: fielder?.name,
        }
      })
      const bowling = inn.bowling.map((b, j) => {
        const p = at(j, 'bowl'),
          row = lines.get(p.id).bowling.find((r) => r.side === 1 - i)
        return {
          ...p,
          overs: row.overs,
          maidens: b.maidens,
          runs: b.runs,
          wickets: b.wickets,
          er: summarize({ ...p, log: [{ batting: [], bowling: [row], fielding: {} }] }).bowling
            .economy,
        }
      })
      const used = new Set()
      const falls = inn.falls.flatMap((f) => {
        const j = inn.batting.findIndex(
          (b, k) =>
            !used.has(k) &&
            normalize(b.name) === normalize(f.name) &&
            !['retired', 'not_out'].includes(check.checks[i].decisions[k].type),
        )
        if (j < 0) return []
        used.add(j)
        return [{ ...at(j, 'bat'), score: f.score, over: f.over }]
      })
      const { total, byes, lb, wd, nb, p } = inn.extras
      return {
        team: inn.team,
        runs: inn.runs,
        wickets: inn.wickets,
        overs: formatOvers(check.checks[i].legal),
        extras: { total, byes, lb, wd, nb, p },
        batting,
        bowling,
        falls,
      }
    }),
  }
}
export function leaders(cards) {
  const all = new Map()
  for (const c of cards)
    for (const i of c.innings)
      for (const key of ['batting', 'bowling'])
        for (const r of i[key]) {
          if (!all.has(r.id))
            all.set(r.id, { id: r.id, name: r.name, batting: [], bowling: [], fielding: {} })
          all.get(r.id)[key].push(key === 'bowling' ? { ...r, balls: balls(r.overs) } : r)
        }
  const rows = [...all.values()].map((l) => summarize({ ...l, log: [l] }))
  const bat = rows
    .filter((p) => p.batting.innings)
    .sort((a, b) => b.batting.runs - a.batting.runs || a.batting.balls - b.batting.balls)[0]
  const bowl = rows
    .filter((p) => p.bowling.balls)
    .sort((a, b) => b.bowling.wickets - a.bowling.wickets || a.bowling.runs - b.bowling.runs)[0]
  return [
    bat && bat.name + ' ' + bat.batting.runs,
    bowl && bowl.name + ' ' + bowl.bowling.wickets + '/' + bowl.bowling.runs,
  ].filter(Boolean)
}
export const score = (i) => i.runs + '-' + i.wickets + ' (' + i.overs + ')'
export const extras = (e) =>
  'Extras ' +
  e.total +
  '   ·   B ' +
  e.byes +
  '   LB ' +
  e.lb +
  '   WD ' +
  e.wd +
  '   NB ' +
  e.nb +
  '   P ' +
  e.p
export const tables = (i) => [
  [
    ['Batter', 'How out', 'R', 'B', '4s', '6s', 'SR'],
    ...i.batting.map((r) => [r.name, r.how, r.runs, r.balls, r.fours, r.sixes, r.sr]),
  ],
  [
    ['Bowler', 'O', 'M', 'R', 'W', 'ER'],
    ...i.bowling.map((r) => [r.name, r.overs, r.maidens, r.runs, r.wickets, r.er]),
  ],
  [['Fall of wickets', 'Score', 'Over'], ...i.falls.map((r) => [r.name, r.score, r.over])],
]

export function applyDays(data, registry) {
  const players = new Map(data.players.map((p) => [p.id, { ...p, log: [] }]))
  const byNumber = new Map(registry.cards.map((c) => [c.matchNumber, c]))
  const scorecards = data.scorecards.filter(
    (t) => byNumber.has(t.matchNumber) && !byNumber.get(t.matchNumber).totals,
  )
  for (const p of data.players)
    for (const line of p.log) {
      const card = byNumber.get(line.matchNumber)
      if (card && !card.players)
        players.get(p.id).log.push({ ...line, playedOn: card.playedOn, dayOrder: card.dayOrder })
    }
  for (const { players: changes, totals, matchNumber, playedOn, dayOrder } of registry.cards) {
    if (totals) scorecards.push(...totals.map((i) => ({ ...i, matchNumber })))
    for (const { id, name, line } of changes || []) {
      if (!players.has(id)) players.set(id, { id, name, log: [] })
      const p = players.get(id)
      p.name = name
      p.log.push({ ...line, matchNumber, playedOn, dayOrder })
    }
  }
  for (const p of players.values()) p.log.sort(chronological)
  return {
    ...data,
    scorecards,
    players: [...players.values()],
    matchesCounted: registry.cards.length,
    updatedAt: registry.updated,
  }
}
