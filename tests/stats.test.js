import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {
  summarize,
  sortStats,
  metric,
  RATE_KEYS,
  findPublishedRating,
  computeLifetimeStats,
} from '../src/stats/lifetime.js'
import { fromCSV, restoreIdentities, toCSV } from '../src/ratings/csv.js'
import { collect, resolve } from '../src/ratings/identities.js'
import { checkDuplicate } from '../src/ratings/drafts.js'
import { checkHealth } from '../src/stats/health.js'
import { aggregate } from '../src/stats/matches.js'
const read = (f) => fs.readFileSync(f, 'utf8')
const snapshot = JSON.parse(read('public/lifetime-stats.json'))
const byName = (name) => snapshot.players.find((p) => p.name === name)
test('confirmed attendance and attribution are confined to selected match lines', () => {
  const z = byName('Zabi'),
    u = byName('Unais')
  assert.equal(z.matches, 33 + 6)
  assert.equal(
    z.log.filter(
      (x) => !x.batting.length && !x.bowling.length && !Object.values(x.fielding).some(Boolean),
    ).length,
    7,
  )
  assert.equal(z.batting.runs, 321 + 40 + 16 + 25 + 2 + 19)
  const zuhair = byName('Zuhair')
  for (const [player, number, runs, balls, notOut] of [
    [z, 35, 16, 9, false],
    [zuhair, 35, 7, 4, true],
    [z, 39, 19, 6, true],
    [zuhair, 39, 3, 5, true],
  ]) {
    const [turn] = player.log.find((line) => line.matchNumber === number).batting
    assert.deepEqual([turn.runs, turn.balls, turn.notOut], [runs, balls, notOut])
  }
  assert.equal(u.batting.runs, 140 + 48 + 8 + 8 + 1 + 1 + 8)
  assert.equal(u.batting.highestLabel, '48*')
  const l = u.log.find((l) => l.batting.some((x) => x.runs === 48))
  assert.equal(l.batting[0].balls, 16)
  const f = byName('Farhan').log.find((x) => x.matchNumber === l.matchNumber)
  assert.equal(f.batting.length, 0)
  assert.equal(f.bowling[0].runs, 18)
  assert.equal(byName('Junaid').batting.innings, 8)
  assert.equal(
    findPublishedRating({ market: { publication: { status: 'draft', cards: [u] } } }, u),
    null,
  )
})
test('all profiles use the same aggregation and last five filter', () => {
  assert.equal('settings' in snapshot, false)
  for (const p of snapshot.players) {
    assert.deepEqual(summarize(p), p)
    const log = p.log.slice(-5),
      recent = summarize({ ...p, log })
    assert.equal(recent.matches, Math.min(5, p.matches))
    assert.equal(
      recent.batting.runs,
      log.flatMap((l) => l.batting).reduce((n, x) => n + x.runs, 0),
    )
    assert.equal(
      recent.bowling.wickets,
      log.flatMap((l) => l.bowling).reduce((n, x) => n + x.wickets, 0),
    )
    assert.equal(
      recent.fielding.catches,
      log.reduce((n, x) => n + x.fielding.catches, 0),
    )
    assert.equal(recent.wicketsSeries.length, log.length)
  }
})
test('retired 48 beats 7 numerically and neither counts as a dismissal', () => {
  const index = { matches: new Map() },
    games = new Map()
  for (const runs of [7, 48]) {
    index.matches.set(runs, {
      row: { match: {} },
      refs: [
        {
          kind: 'batting',
          slot: 'bat',
          stats: { runs: String(runs), fours: 0, sixes: 0, balls: 12, text: 'Retired - Not out' },
        },
      ],
    })
    games.set(runs, { committed: true, links: { bat: 'one' } })
  }
  const { batting: b } = computeLifetimeStats(index, { games }, [{ id: 'one', name: 'One' }])
    .players[0]
  assert.deepEqual(
    [b.innings, b.runs, b.notOuts, b.dismissals, b.average, b.highestLabel],
    [2, 55, 2, 0, null, '48*'],
  )
})
test('numeric sorting, missing values, qualifications, tie breaks and best figures in both directions', () => {
  for (const [d, cols] of Object.entries({
    batting:
      'name matches innings runs balls fours sixes strikeRate dismissals notOuts average highestScore milestones boundaryPct',
    bowling: 'name matches overs runs wickets economy average strikeRate bestFigures hauls',
    fielding: 'name matches catches runOuts stumpings contributions perMatch',
  })) {
    for (const key of cols.split(' '))
      for (const dir of ['asc', 'desc']) {
        const rows = sortStats(snapshot.players, d, key, dir)
        for (let i = 1; i < rows.length; i++) {
          const a = rows[i - 1],
            b = rows[i],
            x = metric(a, d, key),
            y = metric(b, d, key)
          if (y == null) continue
          assert.notEqual(x, null)
          if (RATE_KEYS[d].has(key) && a[d].lowSample !== b[d].lowSample) {
            assert.equal(a[d].lowSample, false)
            continue
          }
          const delta = key === 'name' ? x.localeCompare(y) : x - y
          assert.ok(dir === 'asc' ? delta <= 0 : delta >= 0)
          if (delta === 0 && key === 'bestFigures' && a.bowling.bestRuns !== b.bowling.bestRuns) {
            assert.ok(
              dir === 'desc'
                ? a.bowling.bestRuns < b.bowling.bestRuns
                : a.bowling.bestRuns > b.bowling.bestRuns,
            )
          } else if (!delta) {
            const k = { batting: 'runs', bowling: 'wickets', fielding: 'contributions' }[d]
            assert.ok(a[d][k] >= b[d][k])
          }
        }
      }
  }
  const rows = [6, 3].map((balls) => ({ bowling: { balls } }))
  assert.equal(sortStats(rows, 'bowling', 'overs', 'asc')[0].bowling.balls, 3)
})
test('reviewed CSV round trip, invariants, duplicate hash and rating exposure', () => {
  const rows = fromCSV(read('reports/scoresheets.reviewed.csv'))
  const book = restoreIdentities(read('reports/player-names.csv'))
  const players = [...book.directory, ...book.created]
  const index = collect(fromCSV(toCSV(rows))),
    state = resolve(index, book, players)
  const h = checkHealth(rows, index, state, players)
  assert.equal(h.error, null)
  assert.equal(h.credited, 3739 + 648)
  assert.ok(h.files.every((f) => f.status === 'Committed' && !f.missing.length && !f.errors.length))
  assert.deepEqual(h.snapshot.players, snapshot.players)
  assert.equal(aggregate(index, state).totals.get('master_zabi').matches, 26 + 6)
  assert.throws(
    () => checkDuplicate(rows, rows[0].hash),
    (e) => e.message.includes(rows[0].file),
  )
  assert.doesNotThrow(() => checkDuplicate([{ ...rows[0], hash: 'other' }], rows[0].hash))
})

test('ledger accounts for all files and gives reasons for every rejection', () => {
  const source = fromCSV(read('reports/scoresheets.reviewed.csv')).slice(0, 1)
  const book = restoreIdentities(read('reports/player-names.csv'))
  const players = [...book.directory, ...book.created]
  const first = source[0]
  let error
  try {
    checkDuplicate(source, first.hash)
  } catch (e) {
    error = e.message
  }
  const rows = [
    first,
    { ...first, hash: 'other', committed: false },
    { ...first, hash: 'void', voided: true },
    { file: 'broken.pdf', error: 'Bad PDF' },
    { file: 'copy.pdf', error },
  ]
  const index = collect(rows)
  const health = checkHealth(rows, index, resolve(index, book, players), players)
  assert.equal(health.files.length, rows.length)
  assert.deepEqual(
    health.files.map((f) => f.status),
    ['Committed', 'Awaiting commit', 'Voided', 'Failed', 'Duplicate'],
  )
  assert.ok(health.files[4].errors[0].includes(first.file))
  assert.equal(health.snapshot.matchesCounted, 1)
})
test('fielding-only and attendance-only records count once without batting or bowling', () => {
  const game = {
    row: { match: {}, attendance: ['a', 'b', 'b'] },
    refs: [{ slot: 'field', kind: 'fielding', stats: { type: 'caught' } }],
  }
  const linked = { committed: true, links: { field: 'a' } }
  const data = computeLifetimeStats(
    { matches: new Map([['key', game]]) },
    { games: new Map([['key', linked]]) },
    [
      { id: 'a', name: 'A' },
      { id: 'b', name: 'B' },
    ],
  )
  assert.deepEqual(
    data.players.map((p) => [p.matches, p.batting.innings, p.bowling.balls, p.fielding.catches]),
    [
      [1, 0, 0, 1],
      [1, 0, 0, 0],
    ],
  )
})
