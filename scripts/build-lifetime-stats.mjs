import fs from 'node:fs'
import path from 'node:path'
import { fromCSV, restoreIdentities } from '../src/ratings/csv.js'
import { collect, resolve, catalog } from '../src/ratings/identities.js'
import { computeLifetimeStats, DEFAULT_STATS_SETTINGS } from '../src/stats/lifetime.js'

const matchesPath =
  process.argv[2] ||
  (fs.existsSync('reports/scoresheets.reviewed.csv')
    ? 'reports/scoresheets.reviewed.csv'
    : 'reports/scoresheets-linked.csv')
const namesPath = process.argv[3] || 'reports/player-names.csv'
const outPath = process.argv[4] || 'public/lifetime-stats.json'

const rows = fromCSV(fs.readFileSync(matchesPath, 'utf8'))
const book = restoreIdentities(fs.readFileSync(namesPath, 'utf8'))
const players = catalog(book.directory || [], [], book.created)
const index = collect(rows)
const state = resolve(index, book, players)

if (
  state.conflicts.length ||
  rows.some((row) => row.committed && !state.games.get(row.hash)?.committed)
) {
  throw Error('Check aliases and validation before generating lifetime stats.')
}

const snapshot = computeLifetimeStats(index, state, players, DEFAULT_STATS_SETTINGS)
fs.mkdirSync(path.dirname(outPath), { recursive: true })
fs.writeFileSync(
  outPath,
  JSON.stringify({
    updatedAt: snapshot.updatedAt,
    matchesCounted: snapshot.matchesCounted,
    players: snapshot.players,
    scorecards: snapshot.scorecards,
  }),
)
console.log(
  `Wrote ${outPath}: ${snapshot.matchesCounted} matches, ${snapshot.players.length} players`,
)
