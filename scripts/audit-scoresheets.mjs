import { toCSV } from '../src/ratings/csv.js'
import fs from 'node:fs'
import * as pdf from 'pdfjs-dist/legacy/build/pdf.mjs'
import { readPages, fileHash } from '../src/ratings/pdf.js'
import { parsePages, review } from '../src/ratings/scorecard.js'

const dir = process.argv[2] || 'scoresheets'
const rows = []
const report = [
  '# Scoresheet audit',
  '',
  'Each link opens the original PDF. Overs in the score column are printed values. Ball counts are legal balls. A pass checks the arithmetic only. Player identities are pending.',
  '',
  '| File | Printed score | Bat + extras | Wickets checked | Header or reconciled balls / bowler balls | Review |',
  '|---|---|---|---|---|---|',
]
const notes = []
const seen = new Map()
for (const file of fs
  .readdirSync(dir)
  .filter((name) => /\.pdf$/i.test(name))
  .sort()) {
  const row = { file }
  rows.push(row)
  try {
    const bytes = new Uint8Array(fs.readFileSync(dir + '/' + file))
    row.hash = await fileHash(bytes)
    if (seen.has(row.hash)) throw Error('Duplicate of ' + seen.get(row.hash))
    row.pages = await readPages(pdf, bytes)
    row.match = parsePages(row.pages)
    seen.set(row.hash, file)
    Object.assign(row, review(row.match))
    const link = '[' + file + '](../' + encodeURI(dir + '/' + file) + ')'
    row.match.innings.forEach((i, n) => {
      const c = row.checks[n]
      report.push(
        '| ' +
          [
            n ? '' : link,
            i.team + ' ' + i.runs + '-' + i.wickets + ' (' + i.overs + ')',
            c.batRuns + ' + ' + i.extras.total + ' = ' + (c.batRuns + i.extras.total),
            c.confirmedOuts + ' / ' + i.wickets,
            (c.legal ?? '?') + (c.repaired ? '*' : '') + ' / ' + c.bowlBalls,
            n ? '' : row.status,
          ].join(' | ') +
          ' |',
      )
    })
    if (row.warnings.length || row.errors.length)
      notes.push('### ' + link, '', ...[...row.errors, ...row.warnings].map((x) => '- ' + x), '')
  } catch (e) {
    row.status = 'Failed'
    row.errors = [e.message]
    notes.push(file + ' • ' + e.message)
    process.exitCode = 1
  }
}
report.push(
  '',
  '\\* Reconciled from bowling and batter balls less no-balls. Original header retained.',
  '',
  '## Review notes',
  '',
  ...notes,
)
fs.mkdirSync('reports', { recursive: true })
fs.writeFileSync('reports/scoresheets.md', report.join('\n') + '\n')
const valid = rows.filter((r) => r.match && r.status !== 'Failed')
if (valid.length) fs.writeFileSync('reports/scoresheets.csv', toCSV(valid))
console.log(
  rows.length,
  Object.fromEntries(
    ['Parsed', 'Parsed with warnings', 'Failed'].map((k) => [
      k,
      rows.filter((r) => r.status === k).length,
    ]),
  ),
)
