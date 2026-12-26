import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fromCSV, restoreIdentities } from '../src/ratings/csv.js'
import { collect, resolve, catalog } from '../src/ratings/identities.js'
import { eligible, experience } from '../src/ratings/eligibility.js'
import { consistency, calculateV2, wicketWeight, allRounder } from '../src/ratings/v2.js'
import { defaults } from '../src/ratings/engine.js'
import { publicSnapshot } from '../src/ratings/pricing.js'
import { publishedStandings } from '../src/stats/leaderboard.js'
import { hallRecords } from '../src/stats/records.js'
test('eight-match cutoff, increasing experience and steady output over equal peaks and troughs', () => {
  assert.equal(eligible('other', 7), false)
  assert.equal(eligible('other', 8), true)
  assert.ok(experience(5) < experience(8) && experience(8) < experience(25))
  assert.equal(experience(30), 1)
  assert.equal(experience(100), 1)
  const measure = (values) =>
    consistency(
      values.map((score) => ({ score })),
      'score',
    )
  assert.ok(measure([3, 3, 3, 3]) > measure([1, 5, 5, 1]))
  assert.ok(measure([1, 1, 1, 1]) < measure([1, 5, 5, 1]))
})
test('AR benchmarks and quality wickets', () => {
  for (const [a, b, expected] of [
    [4, 4, 4.2],
    [3, 3, 3.5],
    [4.8, 2, 4.2],
  ])
    assert.ok(Math.abs(allRounder(a, b) - expected) < 1e-8)
  assert.deepEqual([1, 2, 3, 3.5, 4, 4.5].map(wicketWeight), [0.5, 0.75, 1, 1.25, 1.5, 1.8])
})
test('V2 reviewed data, specialist protection, price and public discipline rankings', () => {
  const rows = fromCSV(fs.readFileSync('reports/scoresheets.reviewed.csv', 'utf8'))
  const book = restoreIdentities(fs.readFileSync('reports/player-names.csv', 'utf8'))
  const players = catalog(book.directory, [], book.created)
  const index = collect(rows),
    state = resolve(index, book, players)
  const run = calculateV2(index, state, players, book)
  for (const name of ['Ali', 'Junaid']) {
    const p = run.ratings.find((p) => p.name === name)
    assert.ok(p.rank && eligible(p.id, 5))
    assert.equal(eligible(p.id, 0), false)
    assert.equal(p.provisional, p.counts.matches < 8)
  }
  for (const p of run.ratings) {
    if (p.counts.matches < 8 && !['Ali', 'Junaid'].includes(p.name)) {
      for (const k of ['bat', 'bowl', 'ar', 'field', 'overall', 'rank']) assert.equal(p[k], null)
    }
    assert.ok(p.field == null || p.field <= 90)
    assert.ok(p.fieldBonus >= 0 && p.fieldBonus <= 0.3)
    if (p.ar != null) assert.ok(p.counts.bowled >= 30 && p.counts.innings >= 5)
    if (p.overall != null)
      assert.ok(
        Math.abs(p.overall - Math.min(100, Math.max(p.bat, p.bowl, p.ar) + 20 * p.fieldBonus)) <
          1e-6,
      )
    if (p.ar === p.skill) assert.equal(p.premium, 0)
  }
  const both = run.ratings.find((p) => p.ar != null)
  const pure = calculateV2(index, state, players, { ...book, pureBatters: [both.id] }).ratings.find(
    (p) => p.id === both.id,
  )
  assert.equal(pure.ar, null)
  assert.equal(pure.bowl, null)
  const { publication } = publicSnapshot({
    ...run,
    status: 'draft',
    profiles: {},
    settings: defaults,
  })
  for (const key of ['overall', 'bat', 'bowl', 'field', 'ar']) {
    const board = publishedStandings(
      { settings: { lifetime_stats_public: true }, publication, players },
      key,
    )
    assert.ok(board.length)
    for (const entry of board) {
      const p = run.ratings.find((p) => p.id === entry.id)
      assert.ok(p.counts.matches >= 8 || ['Ali', 'Junaid'].includes(p.name))
    }
    assert.ok(board.every((p, i) => !i || p.rating <= board[i - 1].rating))
  }
})
test('records exclude partial and multi-over totals, keep tied records and exclude not out ducks', () => {
  const log = [
    {
      matchNumber: 1,
      batting: [{ runs: 0, balls: 4, notOut: true }],
      bowling: [
        { balls: 12, runs: 51 },
        { balls: 5, runs: 30 },
        { balls: 6, runs: 20 },
      ],
    },
  ]
  const records = hallRecords([
    { id: 'a', log },
    { id: 'b', log },
  ])
  assert.deepEqual(
    records[0].winners.map((p) => p.runs),
    [20, 20],
  )
  assert.ok(!records.some((r) => r.title === 'Longest duck'))
})
