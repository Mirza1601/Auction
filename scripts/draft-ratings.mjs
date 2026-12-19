import { cr } from '../src/ratings/pricing.js'
import { randomUUID } from 'node:crypto'
import { histogram, measure } from '../src/ratings/health.js'
import fs from 'node:fs'
import { collect, resolve, catalog } from '../src/ratings/identities.js'
import { restoreIdentities, fromCSV } from '../src/ratings/csv.js'
import { calculate, defaults, ratingCSV, stars, csvRecords, arrow } from '../src/ratings/engine.js'

const rows = fromCSV(fs.readFileSync(process.argv[2] || 'reports/scoresheets-linked.csv', 'utf8'))
const book = restoreIdentities(fs.readFileSync(process.argv[3] || 'reports/player-names.csv', 'utf8'))
const players = catalog(book.directory || [], [], book.created)
const index = collect(rows),
  state = resolve(index, book, players)
if (state.conflicts.length || rows.some((row) => row.committed && !state.games.get(row.hash).committed))
  throw Error('Check aliases and validation before generating a draft.')

const archive = 'reports/impact-runs'
fs.mkdirSync(archive, { recursive: true })
const read = (path) => (fs.existsSync(path) ? JSON.parse(fs.readFileSync(path, 'utf8')) : null)
const baseline = read('reports/baseline/run.json')
const files = fs
  .readdirSync(archive)
  .filter((x) => x.endsWith('.json'))
  .sort()
const previous = files.length ? read(archive + '/' + files.at(-1)) : baseline
const { included, ratings, events, constants, health, history } = calculate(
  index,
  state,
  players,
  book,
  defaults,
  {},
  previous?.ratings,
)
if (!included.length) throw Error('No committed matches.')
const run = {
  id: randomUUID(),
  status: 'draft',
  createdAt: new Date().toISOString(),
  version: 2,
  settings: defaults,
  profiles: {},
  previous: previous?.id ?? previous?.createdAt,
  included,
  ratings,
  events,
  constants,
  health,
  history: Object.fromEntries(history),
}
fs.writeFileSync(
  archive + '/' + run.createdAt.replaceAll(':', '-') + '-' + run.id + '.json',
  JSON.stringify(run, null, 2),
  { flag: 'wx' },
)
const games = [...history.values()].flat()
fs.writeFileSync(
  'reports/impact-matches.csv',
  csvRecords(
    games.map((g) => ({
      ...g,
      oppositionByInnings: JSON.stringify(g.oppositionByInnings),
      teams: g.teams.join(' / '),
      opponents: g.opponents.join(' / '),
    })),
  ),
)
fs.writeFileSync(
  'reports/impact-wickets.csv',
  csvRecords(events.map((e) => ({ ...e, batRating: stars(e.batRating), batRating100: e.batRating }))),
)
fs.writeFileSync('reports/ratings-draft.csv', ratingCSV(ratings))

const old = baseline?.ratings ?? []
const ranked = ratings.filter((p) => p.rank),
  former = old.filter((p) => p.rank)
const lines = []
const para = (...content) => lines.push(content.join(' '), '')
function table(head, rows) {
  const line = (cols) =>
    '| ' +
    cols
      .map((c) =>
        String(c ?? '—')
          .replaceAll('|', '\\|')
          .replace(/[\r\n]/g, ' '),
      )
      .join(' | ') +
    ' |'
  lines.push(line(head), line(head.map(() => '---')), ...rows.map(line), '')
}
const fmt = (n) => (n == null ? '—' : n.toFixed(2))
const score = (p) => (p?.overall == null ? '—' : stars(p.overall))
para('# Player ratings · Draft comparison')
para(
  included.length +
    ' committed matches · ' +
    ranked.length +
    ' ranked · ' +
    (ratings.length - ranked.length) +
    ' unranked · ' +
    events.length +
    ' event credits',
)
para(
  '[Top 15](#top-15) · [Bottom 15](#bottom-15) · [All players](#all-players) · [Wicket logs](#wicket-logs) · [Assumptions](#assumptions)',
)
para(
  '[Draft CSV](ratings-draft.csv) · [Every player-match](impact-matches.csv) · [Every event](impact-wickets.csv)' +
    (baseline ? ' · [Archived baseline](baseline/ratings-draft.csv)' : ''),
)
para('## Health checks')
table(
  ['Check', 'Result', 'Value', 'Target'],
  health.checks.map((c) => [c.label, c.pass ? 'Pass' : '**Warn**', measure(c), c.target]),
)
para(
  'Complete median ' +
    fmt(health.complete) +
    ' · Other median ' +
    fmt(health.other) +
    '. Only ranked players enter these checks and the histogram.',
)
para(
  'Full roster · ' +
    Object.entries(health.coverage)
      .map(([k, n]) => k + ' ' + n)
      .join(' · '),
)
para('## Histogram')
para(
  (baseline ? former.length + ' ranked in the baseline and ' : 'Baseline unavailable. ') +
    ranked.length +
    ' ranked in this draft. Each band includes its lower bound. The final band includes 5.',
)
const bins = histogram(former, defaults.bucket_width)
const bar = (n) => n + ' ' + '▰'.repeat(n)
table(
  ['Overall', 'Baseline', 'New'],
  health.histogram.map((b, i) => [
    b.low.toFixed(1) + '–' + b.high.toFixed(1),
    baseline ? bar(bins[i].count) : '—',
    bar(b.count),
  ]),
)
function comparison(title, a, b) {
  para('## ' + title)
  table(
    ['Old rank', 'Baseline', 'Old', 'New rank', 'Impact model', 'New', 'Impact', 'Matches'],
    Array.from({ length: Math.max(a.length, b.length) }, (_, i) => {
      const p = a[i],
        q = b[i]
      return [
        p?.rank,
        p?.name,
        score(p),
        q?.rank,
        q?.name,
        score(q),
        score({ overall: q?.impact }),
        q?.counts.matches,
      ]
    }),
  )
}
comparison('Top 15', former.slice(0, 15), ranked.slice(0, 15))
comparison('Bottom 15', former.slice(-15), ranked.slice(-15))
para('## All players')
para(
  'Sorted by absolute change from the original baseline. Deltas use unrounded values. The downloadable draft CSV compares with the most recent local CLI run.',
)
const comparisons = ratings.map((p) => {
  const prev = old.find((o) => o.id === p.id)
  return { ...p, prevOverall: prev?.overall, prevRank: prev?.rank }
})
const magnitude = (p) =>
  p.prevOverall == null || p.overall == null ? -1 : Math.abs(p.overall - p.prevOverall)
table(
  [
    'Player',
    'Old rank',
    'Old',
    'Rank',
    'New',
    'Change',
    'Bat',
    'Bowl',
    'Field',
    'Impact',
    'Draft price',
    'Heroes',
    'Matches',
    'Coverage',
  ],
  comparisons
    .sort((a, b) => magnitude(b) - magnitude(a))
    .map((p) => [
      p.name,
      p.prevRank,
      score({ overall: p.prevOverall }),
      p.rank,
      score(p),
      arrow(p),
      stars(p.bat),
      stars(p.bowl),
      stars(p.field),
      stars(p.impact),
      cr(p.basePriceLakh),
      p.heroes,
      p.counts.matches,
      p.coverage + (p.provisional ? ' · Provisional' : ''),
    ]),
)
if (baseline) {
  fs.writeFileSync('reports/impact-vs-baseline.csv', ratingCSV(comparisons))
  para('[Download changes from the original baseline](impact-vs-baseline.csv)')
}
para('## Wicket logs')
para(
  'The three highest-ranked players with credited events. Each row shows a separate credit. BAT is the dismissed player’s batting rating. Multipliers use the full stored precision.',
)
for (const p of ranked.filter((p) => events.some((e) => e.playerId === p.id)).slice(0, 3)) {
  const log = events.filter((e) => e.playerId === p.id)
  para('### ' + p.name + ' · ' + log.length + ' credits')
  table(
    ['Source', 'Innings', 'Credit', 'Dismissal', 'Batter', 'BAT', 'Multiplier', 'Earned'],
    log.map((e) => [
      e.file,
      e.innings,
      e.event,
      e.dismissal,
      e.batter,
      stars(e.batRating),
      e.multiplier.toFixed(3),
      fmt(e.earned),
    ]),
  )
}
para('## Assumptions')
lines.push(
  '- Default settings with no manual priors or overrides. Each committed, active scorecard has equal weight.',
  '- Both teams count as one appearance. The ' +
    games.filter((g) => g.teams.length > 1).length +
    ' two-sided appearances receive no win factor. Run terms use the relevant innings and exclude the player from opposition quality. Multi-innings summaries weight the individual qualities by the player’s balls.',
  '- A real dismissal costs the flat amount each time. Confirmed separate batting turns count separately. The reviewed return from retirement is already combined in the CSV.',
  '- The W column determines wicket counts. The reviewed hit wicket earns normal quality-scaled impact. Run-outs credit the fielder only.',
  '- Empty reference pools use the applicable prior. Missing opposition exposure gives neutral quality. A missing or ambiguous winner gives no win factor.',
  '- Hero ties split the bonus equally. Each tied player gets one award. The highest ungrouped overall starts each tie group and impact sorts players within the margin.',
  '- No appearances means Unproven and unranked. Low-exposure skills still contribute. Provisional means fewer than ' +
    defaults.k_impact +
    ' matches.',
  '- The pool averages are ' +
    constants.batRpb.toFixed(5) +
    ' runs per ball faced and ' +
    constants.bowlRpb.toFixed(5) +
    ' runs conceded per ball bowled. The two denominators come from their respective scorecard columns.',
)
fs.writeFileSync('reports/ratings-draft.md', lines.join('\n') + '\n')
console.log(lines.slice(0, 17).join('\n'))
