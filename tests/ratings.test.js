import {
  adjust,
  battingImpact,
  quality,
  opposition,
  finishMatch,
  winner,
} from '../src/ratings/impact.js'
import { rankPlayers, histogram, spearman } from '../src/ratings/health.js'
import { dismissal } from '../src/ratings/scorecard.js'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { collect, resolve, catalog } from '../src/ratings/identities.js'
import { fromCSV, toCSV, restoreIdentities } from '../src/ratings/csv.js'
import {
  qualities,
  skillBlend,
  participationPrior,
  calculate,
  defaults,
  percentile,
  interpolate,
  shrink,
  validateSettings,
  validateProfile,
} from '../src/ratings/engine.js'

const rows = fromCSV(fs.readFileSync('reports/scoresheets-linked.csv', 'utf8'))
const book = restoreIdentities(fs.readFileSync('reports/player-names.csv', 'utf8'))
const players = catalog(book.directory, [], book.created)
function compute(items, settings = defaults, profiles = {}, previous = []) {
  const idx = collect(items)
  return calculate(idx, resolve(idx, book, players), players, book, settings, profiles, previous)
}
const all = compute(rows)
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, a + ' vs ' + b)
test('exposure weighting, ties, inversion, anchors and tiny samples', () => {
  const pool = [
    [1, 3],
    [2, 1],
    [2, 3],
    [4, 1],
  ]
  assert.equal(percentile(2, pool), 62.5)
  assert.equal(percentile(2, pool, true), 37.5)
  assert.equal(percentile(2, []), null)
  assert.equal(interpolate(50, defaults.anchors), 3)
  close(interpolate(62.5, defaults.anchors), 3.3)
  close(shrink(12, 3, 40, 4.5), 4.15384615)
  close(shrink(120, 3, 40, 4.5), 3.375)
  assert.equal(shrink(0, null, 4, 3), 3)
})
test('all committed matches and real scorecard totals reconcile', () => {
  const expected = new Map([
    [29, { totals: [3197, 132, 101, 32, 31, 6], events: 170, bothSides: 6 }],
    [33, { totals: [3744, 149, 115, 37, 34, 6], events: 192, bothSides: 6 }],
  ]).get(rows.length)
  assert.ok(expected, 'Review the totals for this batch of scoresheets')
  assert.equal(all.included.length, rows.length)
  assert.equal(all.totals.size, 33)
  const sum = (k) => [...all.totals.values()].reduce((a, t) => a + t[k], 0)
  assert.deepEqual(
    ['runs', 'outs', 'wickets', 'catches', 'runOuts', 'stumpings'].map(sum),
    expected.totals,
  )

  assert.equal(all.events.length, expected.events)
  assert.equal(all.events.filter((e) => e.dismissal === 'hit_wicket' && e.event === 'wicket').length, 1)
  assert.ok(!all.events.some((e) => e.event === 'wicket' && e.dismissal === 'run_out'))
  for (const p of all.ratings) {
    const log = all.events.filter((e) => e.playerId === p.id)
    for (const [event, count] of Object.entries({
      wicket: 'wickets',
      catch: 'catches',
      runout: 'runOuts',
      stumping: 'stumpings',
    })) {
      assert.equal(log.filter((e) => e.event === event).length, p.counts[count])
    }
    for (const e of log) {
      close(
        e.earned,
        defaults[e.event + '_value'] *
          quality(all.ratings.find((x) => x.id === e.batterId).bat / 20, defaults),
      )
    }
    const games = all.history.get(p.id) || []
    assert.equal(games.length, p.counts.matches)
    if (games.length) close(p.average, games.reduce((a, g) => a + g.total, 0) / games.length)
    else {
      assert.equal(p.rank, null)
      assert.equal(p.coverage, 'Unproven')
    }
  }
  const games = [...all.history.values()].flat()
  assert.equal(games.filter((g) => g.teams.length > 1).length, expected.bothSides)
  assert.ok(games.every((g) => g.teams.length === 1 || g.resultFactor === 1))
  assert.ok(games.some((g) => !g.batImpact && !g.bowlImpact && g.fieldImpact))
  for (const hash of all.included)
    close(
      games.filter((g) => g.hash === hash).reduce((s, g) => s + g.heroBonus, 0),
      defaults.hero_bonus,
    )
  assert.equal(
    all.health.histogram.reduce((a, b) => a + b.count, 0),
    all.totals.size,
  )
})
test('deterministic rebuilds and commit, void, export, restore', () => {
  assert.deepEqual(all.ratings, compute(rows).ratings)
  const older = compute(rows.slice(1))
  const voided = fromCSV(toCSV(rows.map((r, i) => ({ ...r, voided: !i }))))
  assert.equal(voided[0].voided, true)
  assert.deepEqual(compute(voided).ratings, older.ratings)
  voided[0].voided = false
  assert.deepEqual(compute(voided).ratings, all.ratings)
  voided[0].committed = false
  assert.deepEqual(compute(voided).ratings, older.ratings)
})
function extremes(n = 10, w = 6) {
  const index = collect(rows),
    state = resolve(index, book, players)
  const additions = new Map()
  for (let i = 0; i < 2; i++) {
    const hash = 'synthetic' + i
    const id = (j) => 'fixture' + j
    const ball = (count) => Math.floor(count / 6) + '.' + (count % 6)
    const bat = (j, balls, sixes, text) => ({
      name: id(j),
      text,
      runs: sixes * 6,
      balls,
      fours: 0,
      sixes,
    })
    const bowl = (j, balls, runs, wickets) => ({ name: id(j), overs: ball(balls), runs, wickets })
    const innings = [
      {
        team: id(100),
        batting: [bat(0, n, n, 'not out')],
        bowling: [
          bowl(1, Math.ceil(n / 2), 6 * Math.ceil(n / 2), 0),
          bowl(2, Math.floor(n / 2), 6 * Math.floor(n / 2), 0),
        ],
      },
      {
        team: id(101),
        batting: Array.from({ length: w }, (_, j) =>
          bat(j + 1, 1, 0, (j % 2 ? 'b ' : 'c & b ') + id(0)),
        ),
        bowling: [bowl(0, w, 0, w)],
      },
    ]
    const check = {
      errors: [],
      checks: innings.map((inn) => ({ decisions: inn.batting.map((b) => dismissal(b.text)) })),
    }
    const card = {
      hash,
      file: hash,
      match: { innings, result: innings[0].team + ' won by ' + n * 6 + ' runs' },
      check,
    }
    const game = collect([card]).matches.get(hash)
    const links = {}
    for (const r of game.refs) {
      links[r.slot] = r.raw
      additions.set(r.raw, { id: r.raw, name: r.raw })
    }
    index.matches.set(hash, game)
    state.games.set(hash, { committed: true, links })
  }
  const ratings = calculate(index, state, [...players, ...additions.values()], book).ratings
  const max = Math.max(
    ...all.ratings
      .filter((p) => p.rank)
      .map((p) => Math.abs(p.overall - ratings.find((x) => x.id === p.id).overall) / 20),
  )
  return { max, player: ratings.find((p) => p.id === 'fixture0') }
}
test('two extreme matches including pool and opponent effects move every original overall by less than 0.1', () => {
  const { max, player } = extremes()
  assert.equal(player.counts.matches, 2)
  assert.equal(player.counts.runs, 120)
  assert.equal(player.counts.wickets, 12)
  assert.ok(player.provisional)
  assert.ok(max < 0.1, String(max))
})
test('participation priors and skill blend include unused disciplines', () => {
  const roster = [{ id: '0', name: '0' }]
  const [p] = qualities(new Map(), roster)
  assert.equal(p.bowl, 40)
  assert.deepEqual(p.unrated, ['bat', 'bowl', 'field'])
  close(participationPrior(6, 12), 2.5)
  close(participationPrior(12, 12), 3)
  const [prior] = qualities(new Map(), roster, defaults, { 0: { bat: 4.5 } })
  assert.equal(prior.bat, 90)
  assert.ok(!prior.unrated.includes('bat'))
  const scores = [
    [4.6, 2, 3.2],
    [3.4, 3.4, 3],
    [3.4, 2, 3],
  ].map((v) => skillBlend(...v).skill)
  assert.deepEqual(
    scores.map((v) => +v.toFixed(2)),
    [4.09, 3.36, 3.04],
  )
  assert.throws(() => validateProfile({ bat: 5.1 }))
})
test('pure batter retains fielding and raw bowling but no bowling points or prior', () => {
  const player = all.ratings.find((p) => p.counts.wickets && p.counts.catches && p.counts.faced)
  const role = { pureBatter: true }
  const run = compute(rows, defaults, { [player.id]: { ...role, bowl: 5 } })
  const p = run.ratings.find((q) => q.id === player.id)
  assert.deepEqual(p.counts, player.counts)
  assert.equal(p.bowl, null)
  assert.equal(p.bowlWeight, 0)
  assert.equal(p.batWeight, 1)
  assert.equal(p.bowlImpact, 0)
  assert.equal(p.impactPrior, defaults.neutral)
  assert.ok(p.fieldImpact > 0)
  assert.ok(run.history.get(p.id).every((g) => g.bowlImpact === 0))
  close(p.skill, p.bat * defaults.blend_weight + p.field * defaults.field_weight)
  const wickets = run.events.filter((e) => e.playerId === p.id && e.event === 'wicket')
  assert.equal(wickets.length, p.counts.wickets)
  assert.ok(wickets.every((e) => e.earned === 0))
  assert.equal(
    compute(rows, defaults, { [p.id]: role }).ratings.find((q) => q.id === p.id).overall,
    p.overall,
  )
})

test('opposing quality, sign, flat costs and wicket values', () => {
  const bat = (runs, n, q, outs = 0) => battingImpact(runs, n, 1.2, q, outs, defaults)
  close(bat(20, 9, 1), 9.2)
  close(bat(1, 5, 1, 1), -9)
  close(bat(20, 9, 1.5), 1.5 * bat(20, 9, 1))
  close(bat(1, 5, 2, 1), -6.5)
  const credit = (r) => defaults.wicket_value * quality(r, defaults)
  close(credit(4.6), 10.8)
  close(credit(2), 3)
  const bowl = (r) => adjust(6 * 1.5 - 7, 1.2) + credit(r)
  close(bowl(4.6) - bowl(2), 7.8)
  const own = { id: 1, n: 11, q: 2 }
  close(opposition([own], 1), 1)
  close(opposition([own, { id: 2, n: 3, q: 2 }, { id: 3, n: 1, q: 1 }], 1), 1.75)
})
test('parse results, share hero bonus and restrict win factor to positive impact on one side', () => {
  const teams = ['1', '2']
  assert.equal(winner('1 won by 3 runs', teams), '1')
  for (const text of ['abandoned', 'tied', '3 won by 1 wicket', ''])
    assert.equal(winner(text, teams), null)
  const entries = [10, 10, -5, 10].map((batImpact, i) => ({
    batImpact,
    bowlImpact: 0,
    fieldImpact: 0,
    teams: i === 3 ? teams : ['1'],
  }))
  finishMatch(entries, '1', defaults)
  assert.deepEqual(
    entries.map((e) => e.heroBonus),
    [2.5, 2.5, 0, 0],
  )
  assert.deepEqual(
    entries.map((e) => e.total),
    [14, 14, -5, 10],
  )
})
test('impact cannot affect skill, quality or event credits. Overrides preserve previous overall', () => {
  const next = compute(rows, { ...defaults, hero_bonus: 0 })
  assert.deepEqual(next.events, all.events)
  assert.ok(all.ratings.some((p) => next.ratings.find((q) => q.id === p.id).impact !== p.impact))
  for (const p of all.ratings) assert.deepEqual(p.parts, next.ratings.find((q) => q.id === p.id).parts)
  const first = all.ratings[0]
  const manual = compute(
    rows,
    defaults,
    { [first.id]: { overall: 0, bat: 4, bowl: 5, field: 2 } },
    all.ratings,
  ).ratings.find((x) => x.id === first.id)
  assert.equal(manual.impactPrior, 4.5)
  assert.equal(manual.manual, true)
  assert.equal(manual.overall, 0)
  assert.equal(manual.prevOverall, first.overall)
})
test('tie groups, inclusive histogram ceiling, exposure ties and missing variance', () => {
  const rows = [
    { id: '1', overall: 100, impact: 60 },
    { id: '2', overall: 99, impact: 70 },
    { id: '3', overall: 98, impact: 80 },
  ]
  assert.deepEqual(
    rankPlayers(rows, 0.05).map((p) => p.id),
    ['2', '1', '3'],
  )
  assert.equal(histogram(rows, 0.5).at(-1).count, 3)
  close(spearman([1, 1, 3], [4, 4, 2]), -1)
  assert.equal(spearman([1, 1], [1, 2]), null)
})
test('caps limit yardstick influence, thresholds, K, better-skill weights and settings validation', () => {
  const base = {
    matches: 5,
    innings: 3,
    runs: 1,
    faced: 12,
    outs: 1,
    fours: 0,
    sixes: 0,
    bowled: 24,
    conceded: 15,
    wickets: 2,
    catches: 0,
    runOuts: 0,
    stumpings: 0,
  }
  const roster = ['a', 'b', 'c'].map((id) => ({ id, name: id }))
  const set = new Map([
    ['a', base],
    ['b', { ...base, faced: 500, runs: 500 }],
    ['c', { ...base, faced: 11, runs: 55 }],
  ])
  const [a, b, c] = qualities(set, roster)
  close(a.parts.strike.percentile, (100 * 6) / (12 + 120))
  assert.equal(a.parts.strike.pool, 2)
  assert.ok(c.unrated.includes('bat'))
  assert.equal(c.bowl, 60)
  assert.ok(!a.skillProvisional.includes('bowl'))
  assert.ok(a.skillProvisional.includes('bat'))
  assert.ok(!b.skillProvisional.includes('bat'))
  assert.throws(() => validateSettings({ ...defaults, economy: 0.99 }))
  assert.throws(() =>
    validateSettings({
      ...defaults,
      anchors: [
        [0, 3],
        [0, 4],
      ],
    }),
  )
  assert.throws(() => validateSettings({ ...defaults, min_field: 0 }))
})
