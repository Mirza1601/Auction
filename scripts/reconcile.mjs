import fs from 'node:fs'
import * as pdf from 'pdfjs-dist/legacy/build/pdf.mjs'
import { readPages, fileHash } from '../src/ratings/pdf.js'
import { parsePages, review, dismissal, balls } from '../src/ratings/scorecard.js'
import { restoreIdentities, fromCSV } from '../src/ratings/csv.js'
import { normalize } from '../src/ratings/identities.js'
const [stage, subject, batter, target] = process.argv.slice(2)
if (!['before', 'after'].includes(stage) || !target)
  throw Error('Supply stage, attendance name, batter and target runs')
const read = (f) => fs.readFileSync(f, 'utf8')
const book = restoreIdentities(read('reports/player-names.csv'))
const saved = fromCSV(
  read(
    process.argv[6] ||
      (stage === 'after' ? 'reports/scoresheets.reviewed.csv' : 'reports/scoresheets-linked.csv'),
  ),
)
const dash = JSON.parse(
  read(
    stage === 'before' && fs.existsSync('reports/scoresheets.before.json')
      ? 'reports/scoresheets.before.json'
      : 'public/lifetime-stats.json',
  ),
)
const fields =
  'matches innings runs balls fours sixes dismissals highestScore overs conceded wickets catches runOuts stumpings'.split(
    ' ',
  )
const edits = [],
  rawHits = [],
  ledger = [],
  orphan = [],
  checks = [],
  trace = [],
  scores = [],
  lines = [],
  seen = new Map(),
  records = new Map()
const names = new Map(
  [...book.directory, ...book.created, ...dash.players].map((p) => [p.id, p.name]),
)
const sum = (a, k) => a.reduce((n, b) => n + Number(b[k]), 0)
let total = 0
for (const file of fs
  .readdirSync('scoresheets', { recursive: true })
  .filter((f) => /\.pdf$/i.test(f))
  .sort()) {
  const bytes = new Uint8Array(fs.readFileSync('scoresheets/' + file)),
    hash = await fileHash(bytes)
  const row = saved.find((r) => r.hash === hash)
  const entry = { file, hash, parse: 'skipped', status: 'duplicate', warnings: [], missing: 0 }
  ledger.push(entry)
  if (seen.has(hash)) {
    entry.warnings.push('Duplicate of ' + seen.get(hash))
    continue
  }
  seen.set(hash, file)
  let match
  try {
    const pages = await readPages(pdf, bytes)
    match = parsePages(pages)
    entry.parse = pages.length + ' pages'
    const check = review(match)
    entry.warnings.push(...check.errors, ...check.warnings)
    if (check.errors.length) entry.status = 'failed'
    else entry.status = row?.voided ? 'voided' : row?.committed ? 'committed' : 'needs_names'
  } catch (e) {
    entry.status = 'failed'
    entry.parse = 'failed'
    entry.warnings.push(e.message)
    continue
  }
  if (row) {
    const rawNames = match.innings.flatMap((i) =>
      i.falls
        .filter((x) => normalize(x.name).startsWith(normalize(subject).slice(0, 3)))
        .map((x) => x.name + ' (fall ' + x.score + ')'),
    )
    for (const [i, inn] of match.innings.entries()) {
      const approved = row.match.innings[i]
      for (const kind of ['batting', 'bowling']) {
        const original = inn[kind],
          linked = approved[kind]
        if (kind === 'batting')
          for (const x of original)
            if (normalize(x.name) === normalize(batter) || +x.runs === +target)
              scores.push([file, x.name, x.runs, x.text, 'PDF', hash])
        for (const x of original) {
          const d = dismissal(x.text || '')
          for (const n of [x.name, d.fielder, d.bowler].filter(Boolean))
            if (normalize(n).startsWith(normalize(subject).slice(0, 3)))
              rawNames.push(n + ' (' + kind + ')')
        }
        const describe = (xs) =>
          xs
            .map((x) => [x.name, x.runs, x.balls ?? x.overs, x.text ?? x.wickets].join(' '))
            .join(', ')
        if (describe(original) !== describe(linked)) {
          const keys =
            kind === 'batting' ? ['runs', 'balls', 'fours', 'sixes'] : ['runs', 'wickets']
          if (
            keys.some((k) => sum(original, k) !== sum(linked, k)) ||
            (kind === 'bowling' &&
              original.reduce((a, x) => a + balls(x.overs), 0) !==
                linked.reduce((a, x) => a + balls(x.overs), 0))
          )
            throw Error('Unbalanced correction ' + file)
          edits.push([file, i + 1, kind, describe(original), describe(linked)])
          inn[kind] = linked
        }
      }
    }
    rawHits.push([file, rawNames.join(', ') || 'No printed entry'])
  }
  const per = new Map(),
    hits = [],
    missing = new Set()
  function link(raw, slot) {
    const key = normalize(raw),
      ids = book.aliases[key] || []
    const id = ids.length === 1 ? ids[0] : ids.find((x) => x === row?.links?.[slot])
    if (!names.has(id)) {
      missing.add(raw)
      orphan.push([file, slot, raw, ids.join(',')])
      return
    }
    if (
      normalize(names.get(id)) === normalize(subject) ||
      key.startsWith(normalize(subject).slice(0, 3))
    )
      hits.push(raw + ' → ' + names.get(id) + ' (' + slot + ')')
    if (!per.has(id))
      per.set(id, {
        ...Object.fromEntries(fields.map((k) => [k, 0])),
        matches: 1,
        highestScore: null,
      })
    return per.get(id)
  }
  let runs = 0
  for (const [i, inn] of match.innings.entries()) {
    const a = sum(inn.batting, 'runs'),
      b = sum(inn.bowling, 'runs'),
      e = inn.extras
    runs += a
    const w =
      sum(inn.bowling, 'wickets') +
      inn.batting.filter((x) => dismissal(x.text).type === 'run_out').length
    const expected = inn.runs - e.byes - e.lb - e.p
    checks.push([
      file,
      i + 1,
      a + e.total + '/' + inn.runs,
      b + '/' + expected,
      w + '/' + inn.wickets,
      a + e.total === inn.runs && b === expected && w === inn.wickets ? 'OK' : 'CHECK',
    ])
    for (const [j, x] of inn.batting.entries()) {
      const slot = i + ':' + j + ':',
        p = link(x.name, slot + 'bat'),
        d = dismissal(x.text)
      if (d.bowler) link(d.bowler, slot + 'credit')
      if (d.fielder) {
        const f = link(d.fielder, slot + 'field')
        if (f) f[{ caught: 'catches', run_out: 'runOuts', stumped: 'stumpings' }[d.type]]++
      }
      if (normalize(x.name) === normalize(batter) || +x.runs === +target)
        scores.push([file, x.name, x.runs, x.text, names.get(row?.links?.[slot + 'bat']), hash])
      if (!p) continue
      p.innings = 1
      p.turns = (p.turns || 0) + 1
      for (const k of ['runs', 'balls', 'fours', 'sixes']) p[k] += Number(x[k])
      const out = !['not_out', 'retired', 'other'].includes(d.type)
      p.dismissals += Number(out)
      if (
        p.highestScore == null ||
        +x.runs > p.highestScore ||
        (+x.runs === p.highestScore && !out)
      ) {
        p.highestScore = +x.runs
        p.star = !out
      }
    }
    for (const [j, x] of inn.bowling.entries()) {
      const p = link(x.name, i + ':' + j + ':bowl')
      if (p) {
        p.overs += balls(x.overs)
        p.conceded += +x.runs
        p.wickets += +x.wickets
      }
    }
  }
  for (const id of row?.attendance || []) {
    if (!names.has(id)) missing.add(id)
    else if (!per.has(id)) {
      per.set(id, {
        ...Object.fromEntries(fields.map((k) => [k, 0])),
        matches: 1,
        highestScore: null,
      })
      if (normalize(names.get(id)) === normalize(subject)) hits.push('Attendance only')
    }
  }
  entry.missing = missing.size
  if (missing.size && entry.status === 'committed') entry.status = 'needs_names'
  if (!row) entry.warnings.push('No saved commit')
  else if (!row.committed) entry.warnings.push('Uncommitted in export')
  trace.push([file, entry.status, hits.join(', ') || 'No entry'])
  if (entry.status !== 'committed') continue
  total += runs
  for (const [id, p] of per) {
    if (!records.has(id)) records.set(id, [])
    records.get(id).push({ ...p, file })
    lines.push([names.get(id), file, ...fields.map((k) => p[k])])
  }
}
const out = [
  '# ' + stage + ' reconciliation',
  new Date().toISOString() +
    ' • local PDFs, exported alias decisions and commit hashes against bundled snapshot ' +
    dash.updatedAt,
  '',
]
function table(title, cols, rows) {
  out.push(
    '## ' + title,
    '',
    ...[cols, cols.map(() => '---'), ...rows].map(
      (r) => '| ' + r.map((x) => String(x ?? '–').replaceAll('|', '/')).join(' | ') + ' |',
    ),
    '',
  )
}
out.push(
  ledger.length +
    ' files. ' +
    ['committed', 'needs_names', 'voided', 'failed', 'duplicate']
      .map((k) => k + ' ' + ledger.filter((e) => e.status === k).length)
      .join(', '),
  '',
)
table(
  'Files',
  ['PDF', 'SHA256', 'Parse', 'Status', 'Warnings', 'Unresolved'],
  ledger.map((e) => [e.file, e.hash, e.parse, e.status, e.warnings.join(', '), e.missing]),
)
const overs = (n) => Math.floor(n / 6) + '.' + (n % 6)
const players = []
for (const [id, name] of names) {
  const p = dash.players.find((x) => x.id === id),
    rows = records.get(id) || []
  const actual = p
    ? {
        ...p.batting,
        ...p.fielding,
        matches: p.matches,
        overs: p.bowling.overs,
        conceded: p.bowling.runs,
        wickets: p.bowling.wickets,
        highestScore: p.batting.highestScore == null ? null : p.batting.highestLabel,
      }
    : {}
  const high = rows
    .filter((x) => x.highestScore != null)
    .sort((a, b) => b.highestScore - a.highestScore || Number(b.star) - Number(a.star))[0]
  players.push([
    name,
    ...fields.map((k) => {
      const n =
        k === 'highestScore'
          ? high
            ? high.highestScore + (high.star ? '*' : '')
            : null
          : k === 'overs'
            ? overs(sum(rows, k))
            : sum(rows, k)
      return (
        (String(actual[k]) === String(n) ? '' : '**Δ** ') + (actual[k] ?? '–') + ' / ' + (n ?? '–')
      )
    }),
    rows
      .filter((r) => r.turns > 1)
      .map((r) => r.file)
      .join(', '),
  ])
}
table('Dashboard / recount', ['Player', ...fields, 'Multiple turns to review'], players)
table('Orphans', ['File', 'Slot', 'Raw', 'Candidates'], orphan)
table(
  'Ambiguous aliases',
  ['Key', 'IDs'],
  Object.entries(book.aliases).filter(([, v]) => v.length > 1),
)
out.push(
  'Player runs ' + sum([...records.values()].flat(), 'runs') + ' / innings runs ' + total,
  '',
)
table(
  'Innings checks',
  ['File', 'Innings', 'Bat + extras / total', 'Bowl / expected', 'Wickets / header', 'Result'],
  checks,
)
table('Printed appearances', ['File', 'Raw'], rawHits)
table('Reviewed changes with conserved totals', ['File', 'Innings', 'Role', 'PDF', 'Linked'], edits)
table(subject, ['File', 'Status', 'Raw → player'], trace)
table(
  batter + ' and all scores of ' + target,
  ['File', 'Raw', 'Runs', 'Dismissal', 'Saved player', 'SHA256'],
  scores,
)
table('Contributions (overs in balls)', ['Player', 'File', ...fields], lines)
for (const r of saved) if (!seen.has(r.hash)) out.push('Missing original ' + r.file)
const missingFiles = saved.filter((r) => !seen.has(r.hash))
if (
  stage === 'after' &&
  (missingFiles.length ||
    checks.some((c) => c.at(-1) !== 'OK') ||
    orphan.length ||
    players.flat().some((v) => String(v).startsWith('**')))
)
  process.exitCode = 1
fs.writeFileSync('reports/scoresheets.' + stage + '.md', out.join('\n'))
console.log(
  out[3],
  trace.filter((r) => r[2] === 'No entry').length,
  checks.filter((r) => r.at(-1) !== 'OK').length,
  orphan.length,
)
