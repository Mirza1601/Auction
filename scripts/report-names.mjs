import fs from 'node:fs'
import { fromCSV, restoreIdentities } from '../src/ratings/csv.js'
import { collect, resolve } from '../src/ratings/identities.js'

const rows = fromCSV(fs.readFileSync(process.argv[2] || 'reports/scoresheets-linked.csv', 'utf8'))
const book = restoreIdentities(fs.readFileSync(process.argv[3] || 'reports/player-names.csv', 'utf8'))
const index = collect(rows)
const players = [...(book.directory || []), ...book.created]
const state = resolve(index, book, players)
const games = [...state.games.values()]
const display = (g) => [...g.raw].join(' / ')
const pending = index.ordered.filter((g) => state.pending.has(g.key))
const resolved = index.ordered.filter((g) => !state.pending.has(g.key))
const lines = [
  '# Name review',
  '',
  rows.length +
    ' matches · ' +
    index.ordered.length +
    ' normalized names · ' +
    resolved.length +
    ' resolved · ' +
    pending.length +
    ' pending',
  '',
  games.reduce((n, g) => n + Object.keys(g.links).length, 0) +
    ' linked references · ' +
    games.reduce((n, g) => n + g.missing, 0) +
    ' unlinked · ' +
    games.filter((g) => g.committed).length +
    ' committed matches',
  '',
  'The match count includes batting, bowling and dismissal references. A player may represent both teams in one match and receives one match appearance. Similar spellings are suggestions only.',
  '',
  '## Decisions needed',
  '',
  '| Printed names | Matches | Decision | Similar spellings |',
  '|---|---:|---|---|',
]
for (const g of pending) {
  const n = Math.max(g.required, book.aliases[g.key]?.length || 0)
  lines.push(
    '| ' +
      [
        display(g),
        g.games.size,
        n > 1 ? 'Split into at least ' + n : 'Review',
        g.lookalikes.map((k) => display(index.groups.get(k))).join(', '),
      ].join(' | ') +
      ' |',
  )
}
lines.push(
  '',
  '## Saved links',
  '',
  '| Printed names | Matches | Player IDs | References |',
  '|---|---:|---|---:|',
)
for (const g of resolved)
  lines.push(
    '| ' + [display(g), g.games.size, book.aliases[g.key].join(', '), g.refs.length].join(' | ') + ' |',
  )
lines.push(
  '',
  '## Evidence for required splits',
  '',
  'Only matches that prove a split are listed here. The app includes every appearance, including matches with just one occurrence.',
)
for (const g of pending.filter((g) => g.required > 1)) {
  lines.push('', '### ' + display(g), '')
  for (const hash of g.games) {
    const refs = g.refs.filter((r) => r.hash === hash)
    if (
      ![0, 1].some((side) =>
        ['batting', 'bowling'].some(
          (kind) => refs.filter((r) => r.side === side && r.kind === kind).length > 1,
        ),
      )
    )
      continue
    const file = refs[0].file
    lines.push('[' + file + '](../scoresheets/' + encodeURIComponent(file) + ')', '')
    for (const ref of refs) lines.push('- ' + ref.team + ' · ' + ref.kind + ' · ' + ref.line)
    lines.push('')
  }
}
fs.writeFileSync('reports/name-review.md', lines.join('\n') + '\n')
