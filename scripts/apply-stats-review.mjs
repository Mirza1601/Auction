import fs from 'node:fs'
import { fromCSV, toCSV, restoreIdentities } from '../src/ratings/csv.js'
import { collect, resolve } from '../src/ratings/identities.js'
const read = (f) => fs.readFileSync(f, 'utf8')
const rows = fromCSV(read('reports/scoresheets-linked.csv'))
const book = restoreIdentities(read('reports/player-names.csv'))
const players = [...book.directory, ...book.created]
for (const edit of JSON.parse(read('reports/stats-review.json'))) {
  const row = rows.find((r) => r.hash === edit.hash)
  if (!row || !row.committed || row.voided) throw Error('Missing committed match')
  if (edit.attendance)
    row.attendance = [...new Set([...(row.attendance || []), ...edit.attendance])]
  else if (edit.correction) {
    const c = edit.correction
    const inn = row.match.innings[c.innings]
    const bat = inn.batting[c.batting.index]
    const bowl = inn.bowling[c.bowling.index]
    if (
      row.links[`${c.innings}:${c.batting.index}:bat`] !== c.batting.playerId ||
      row.links[`${c.innings}:${c.bowling.index}:bowl`] !== c.bowling.playerId
    )
      throw Error('Correction player link no longer matches input')
    const totalDelta = c.extrasWdDelta + c.batting.runsDelta
    if (totalDelta !== c.bowling.runsDelta)
      throw Error('Correction does not balance innings runs')
    inn.extras.wd += c.extrasWdDelta
    inn.extras.total += c.extrasWdDelta
    bat.runs += c.batting.runsDelta
    bat.sr = bat.balls ? ((100 * bat.runs) / bat.balls).toFixed(2) : '0.00'
    bowl.runs += c.bowling.runsDelta
    const overs = Number(bowl.overs)
    const bowlOvers = Math.floor(overs) + ((overs % 1) * 10) / 6
    bowl.er = bowlOvers ? (bowl.runs / bowlOvers).toFixed(2) : '0.00'
    inn.runs += totalDelta
    const innOversNum = Number(inn.overs)
    const innOvers = Math.floor(innOversNum) + ((innOversNum % 1) * 10) / 6
    const rr = innOvers ? (inn.runs / innOvers).toFixed(2) : '0.00'
    inn.totalLine = `${inn.runs}-${inn.wickets} (${inn.overs}) ${rr}`
  } else {
    const [i, j] = edit.slot.split(':')
    const bat = row.match.innings[i].batting[j]
    if (row.links[edit.slot] !== edit.from || bat.runs !== edit.runs || bat.balls !== edit.balls)
      throw Error('Review no longer matches input')
    bat.name = players.find((p) => p.id === edit.to).name
    row.links[edit.slot] = edit.to
  }
}
const state = resolve(collect(rows), book, players)
if (rows.some((r) => r.committed && !state.games.get(r.hash)?.committed))
  throw Error('Review invalidated a commit')
fs.writeFileSync('reports/scoresheets.reviewed.csv', toCSV(rows))
