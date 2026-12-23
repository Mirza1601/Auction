import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fromCSV, toCSV, identityCSV, restoreIdentities } from '../src/ratings/csv.js'
import {
  collect,
  resolve,
  emptyBook,
  propose,
  normalize,
  exactChanges,
  suggest,
  totals,
} from '../src/ratings/identities.js'

const rows = fromCSV(fs.readFileSync('reports/scoresheets.csv', 'utf8'))
const batch = collect(rows)
const sample = rows.find((r) => r.file.includes('1797672622350'))
const one = collect([sample])
const players = one.ordered.map((g) => ({ id: 'id-' + g.key, name: g.key }))
const book = emptyBook()

test('pure batter setting round trips by ID for namesakes', () => {
  const namesakes = [
    { id: 'a', name: 'Same' },
    { id: 'b', name: 'Same' },
  ]
  const backup = identityCSV({ ...emptyBook(), directory: namesakes, pureBatters: ['b'] })
  assert.deepEqual(restoreIdentities(backup).pureBatters, ['b'])
  assert.throws(() => restoreIdentities(backup.replace('pure_batter', 'invalid')), /Unknown rating role/)
})

test('collect all four kinds of evidence without changing names or scoring', () => {
  assert.equal(normalize('   TABREZ,  '), 'tabrez')
  assert.equal(normalize(' A.   Khan '), 'a khan')
  assert.equal(batch.ordered.length, 44)
  const expected = new Map([
    [29, [7, 791, 28]],
    [33, [8, 890, 32]],
  ])
  assert.deepEqual(
    [
      batch.ordered.filter((g) => g.required > 1).length,
      batch.ordered.flatMap((g) => g.refs).length,
      batch.ordered[0].games.size,
    ],
    expected.get(rows.length),
  )
  assert.ok(batch.groups.get('adeen').lookalikes.includes('axeen'))
  assert.ok(one.groups.get('sami').refs.some((r) => r.kind === 'fielding' && r.team === 'Dilip Laudes'))
  assert.ok(one.groups.get('zabi').refs.some((r) => r.kind === 'bowler credit'))
  assert.ok(one.groups.get('haseeb').refs.every((r) => r.team === 'Powder Rangers'))
})

test('fuzzy, duplicate and forced splits never auto-link', () => {
  const options = [...players, { id: 'extra', name: 'Moin' }]
  assert.equal(suggest('moin', options).best, null)
  assert.equal(suggest('zabi', options).exact, true)
  assert.equal(suggest('zabii', options).exact, false)
  assert.ok(!exactChanges(batch, book, options).some((c) => ['moin', 'kaif'].includes(c.key)))
  assert.equal(resolve(one, book, players).games.get(sample.hash).ready, false)
  assert.throws(
    () => propose(rows, book, players, [{ key: 'kaif', ids: ['id-kaif'] }]),
    /requires a split/,
  )
})

test('confirmed exact names resolve on a new upload, edits relink and deletion blocks commit', () => {
  const change = propose([sample], book, players, exactChanges(one, book, players))
  assert.ok(change.result.games.get(sample.hash).ready)
  assert.equal(book.audit.length, 0)
  const later = collect([{ ...sample, hash: 'b'.repeat(64) }])
  assert.equal(resolve(later, change.book, players).pending.size, 0)
  const committed = fromCSV(toCSV([{ ...change.rows[0], committed: true }]))
  assert.ok(resolve(collect(committed), change.book, players).games.get(sample.hash).committed)
  assert.deepEqual(restoreIdentities(identityCSV(change.book)).aliases, change.book.aliases)
  assert.equal(totals(one, change.result, 'id-haseeb').runs, 12)
  const more = [...players, { id: 'other', name: 'other' }]
  const edit = propose(committed, change.book, more, [{ key: 'haseeb', ids: ['other'] }])
  assert.equal(totals(one, edit.result, 'other').runs, 12)
  assert.equal(totals(one, edit.result, 'id-haseeb').runs, 0)
  assert.equal(edit.result.games.get(sample.hash).committed, false)
  const remove = propose(edit.rows, edit.book, more, [{ key: 'haseeb', ids: [] }], [], 'Delete')
  assert.equal(remove.result.games.get(sample.hash).ready, false)
  assert.equal(remove.book.audit.at(-1).action, 'Delete')
  assert.equal(restoreIdentities(identityCSV(remove.book)).aliases.haseeb, undefined)
})

test('mapping two spellings to one person cannot duplicate one batting table', () => {
  for (const key of ['kaif', 'imad']) {
    assert.throws(
      () =>
        propose([sample], book, players, [
          { key: 'moin', ids: ['id-moin'] },
          { key, ids: ['id-moin'] },
        ]),
      /cannot share/,
    )
  }
})

test('split assignment persists in CSV only and another upload still needs decisions', () => {
  const r = rows.find((r) => r.file.includes('1797672399228'))
  const idx = collect([r])
  const group = idx.groups.get('unais')
  const created = ['A', 'B'].map((k) => ({
    name: 'New ' + k,
    id: 'sheet_' + k,
    from_scoresheet: true,
  }))
  const ids = created.map((p) => p.id)
  const assignments = Object.fromEntries(
    group.refs.map((ref, i) => [ref.hash + '/' + ref.slot, ids[i % 2]]),
  )
  assert.throws(
    () => propose([r], book, [], [{ key: group.key, ids }], created, 'Split'),
    /Assign every/,
  )
  const good = propose([r], book, [], [{ key: group.key, ids, assignments }], created, 'Split')
  assert.equal(good.result.pending.has(group.key), false)
  const restored = restoreIdentities(identityCSV(good.book))
  assert.equal(identityCSV(good.book).includes(r.hash), false)
  assert.equal(
    resolve(collect(fromCSV(toCSV(good.rows))), restored, created).pending.has(group.key),
    false,
  )
  assert.equal(
    resolve(collect([{ ...r, hash: 'c'.repeat(64) }]), restored, created).pending.has(group.key),
    true,
  )
  assert.throws(
    () =>
      propose(
        [r],
        book,
        [],
        [
          {
            key: group.key,
            ids,
            assignments: Object.fromEntries(Object.keys(assignments).map((k) => [k, ids[0]])),
          },
        ],
        created,
        'Split',
      ),
    /cannot share/,
  )
})

test('both teams contribute stats for a single player in one match', () => {
  const r = rows.find((r) => r.file.includes('1797671589132'))
  const person = { id: 'one', name: 'Junaid' }
  const decision = propose([r], book, [person], [{ key: 'junaid', ids: [person.id] }])
  assert.equal(decision.result.pending.has('junaid'), false)
  assert.deepEqual(totals(collect([r]), decision.result, person.id), {
    matches: 1,
    runs: 54,
    balls: 21,
    wickets: 0,
    fielding: 0,
  })
  assert.equal(decision.result.conflicts.length, 0)
})

test('confirmed second batting turn retains both dismissals and one match', () => {
  const r = structuredClone(rows.find((r) => r.file.includes('1797671526502')))
  const turns = r.match.innings[0].batting.filter((b) => b.name === 'Rumaan')
  assert.equal(collect([r]).groups.get('rumaan').required, 2)
  turns[1].turn = 2
  const p = { id: 'person', name: 'Rumaan' }
  const changed = propose([r], book, [p], [{ key: 'rumaan', ids: [p.id] }])
  const loaded = fromCSV(toCSV(changed.rows))
  const idx = collect(loaded)
  const resolved = resolve(idx, changed.book, [p])
  assert.equal(resolved.pending.has('rumaan'), false)
  assert.deepEqual(resolved.conflicts, [])
  assert.deepEqual(totals(idx, resolved, p.id), {
    matches: 1,
    runs: 0,
    balls: 5,
    wickets: 0,
    fielding: 0,
  })
  assert.deepEqual(
    idx.groups
      .get('rumaan')
      .refs.filter((r) => r.kind === 'batting')
      .map((r) => r.stats.text),
    ['b Razi', 'Run out (Loony)'],
  )
  turns[1].text = 'not out'
  assert.throws(() => toCSV([r]), /Invalid second batting turn/)
})
