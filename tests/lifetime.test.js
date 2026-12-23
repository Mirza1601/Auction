import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fromCSV } from '../src/ratings/csv.js'
import { emptyBook, collect, resolve, propose, normalize, catalog } from '../src/ratings/identities.js'
import {
  computeLifetimeStats,
  sortStats,
  computeLeaders,
  DEFAULT_STATS_SETTINGS,
  FORBIDDEN_PUBLIC_KEYS,
} from '../src/stats/lifetime.js'

function loadSampleMatch() {
  const rows = fromCSV(fs.readFileSync('reports/scoresheets.csv', 'utf8'))
  const sample = rows.find((r) => /Powder Rangers/i.test(r.match.teamA) && /Dilip Laudes/i.test(r.match.teamB))
  assert.ok(sample, 'Expected Powder Rangers v/s Dilip Laudes in reports/scoresheets.csv')
  return { ...sample, voided: false, committed: true }
}

function buildCommittedState(rows) {
  const index = collect(rows)
  const book = emptyBook()
  const players = []
  for (const [key, group] of index.groups.entries()) {
    const label = [...group.raw][0] || key
    const id = `p_${key}`
    players.push({ id, name: label, fromScoresheet: true })
    book.aliases[key] = [id]
  }
  const refs = index.matches.get(rows[0].hash)?.refs || []
  const linkedRows = rows.map((r) => {
    const links = {}
    for (const ref of index.matches.get(r.hash)?.refs || []) {
      links[ref.slot] = book.aliases[ref.key][0]
    }
    return { ...r, committed: true, voided: !!r.voided, links }
  })
  const lIndex = collect(linkedRows)
  const state = resolve(lIndex, book, players)
  return { index: lIndex, state, book, players, linkedRows, refs }
}

function findByName(stats, name) {
  const target = normalize(name)
  const match = stats.players.find((p) => normalize(p.name) === target)
  assert.ok(match, `Expected player ${name} in stats`)
  return match
}

function collectKeys(obj, found = new Set()) {
  if (!obj || typeof obj !== 'object') return found
  if (Array.isArray(obj)) {
    obj.forEach((item) => collectKeys(item, found))
    return found
  }
  for (const [k, v] of Object.entries(obj)) {
    found.add(k)
    collectKeys(v, found)
  }
  return found
}

test('sample match stats: Farhan, Haseeb, Zabi, Zuhair, Arhaan, Moin, Sami, Tabrez', () => {
  const sample = loadSampleMatch()
  const { index, state, players } = buildCommittedState([sample])
  const stats = computeLifetimeStats(index, state, players, DEFAULT_STATS_SETTINGS)

  assert.equal(stats.matchesCounted, 1)

  // 1. Farhan
  const farhan = findByName(stats, 'Farhan')
  assert.equal(farhan.matches, 1)
  assert.equal(farhan.batting.innings, 1)
  assert.equal(farhan.batting.runs, 20)
  assert.equal(farhan.batting.balls, 9)
  assert.equal(farhan.batting.strikeRate.toFixed(2), '222.22')
  assert.equal(farhan.batting.fours, 3)
  assert.equal(farhan.batting.sixes, 1)
  assert.equal(farhan.batting.notOuts, 1)
  assert.equal(farhan.batting.dismissals, 0)
  assert.equal(farhan.batting.average, null)
  assert.equal(farhan.batting.highestLabel, '20*')
  assert.equal(farhan.batting.boundaryPct.toFixed(1), '44.4')
  assert.equal(farhan.batting.milestones, 1)
  assert.equal(farhan.bowling.overs, '1.0')
  assert.equal(farhan.bowling.runs, 18)
  assert.equal(farhan.bowling.wickets, 0)
  assert.equal(farhan.bowling.economy.toFixed(2), '18.00')
  assert.equal(farhan.bowling.average, null)

  // 2. Haseeb
  const haseeb = findByName(stats, 'Haseeb')
  assert.equal(haseeb.batting.runs, 12)
  assert.equal(haseeb.batting.balls, 4)
  assert.equal(haseeb.batting.strikeRate.toFixed(2), '300.00')
  assert.equal(haseeb.batting.dismissals, 1)
  assert.equal(haseeb.batting.average.toFixed(2), '12.00')
  assert.equal(haseeb.bowling.overs, '1.0')
  assert.equal(haseeb.bowling.runs, 16)
  assert.equal(haseeb.bowling.economy.toFixed(2), '16.00')

  // 3. Zabi
  const zabi = findByName(stats, 'Zabi')
  assert.equal(zabi.bowling.wickets, 1)
  assert.equal(zabi.bowling.runs, 17)
  assert.equal(zabi.bowling.average.toFixed(2), '17.00')
  assert.equal(zabi.bowling.strikeRate.toFixed(1), '6.0')
  assert.equal(zabi.bowling.bestFigures, '1/17')
  assert.equal(zabi.bowling.economy.toFixed(2), '17.00')

  // 4. Zuhair
  const zuhair = findByName(stats, 'Zuhair')
  assert.equal(zuhair.bowling.overs, '0.3')
  assert.equal(zuhair.bowling.balls, 3)
  assert.equal(zuhair.bowling.runs, 9)
  assert.equal(zuhair.bowling.economy.toFixed(2), '18.00')

  // 5. Arhaan
  const arhaan = findByName(stats, 'Arhaan')
  assert.equal(arhaan.batting.runs, 31)
  assert.equal(arhaan.batting.balls, 10)
  assert.equal(arhaan.batting.sixes, 5)
  assert.equal(arhaan.batting.dismissals, 0)
  assert.equal(arhaan.batting.notOuts, 1)
  assert.equal(arhaan.batting.highestLabel, '31*')

  // 6. Moin, Sami, Tabrez
  const moin = findByName(stats, 'Moin')
  assert.equal(moin.batting.runs, 1)
  assert.equal(moin.batting.balls, 5)
  assert.equal(moin.batting.dismissals, 1)
  assert.equal(moin.batting.average.toFixed(2), '1.00')
  assert.equal(moin.fielding.runOuts, 1)

  const sami = findByName(stats, 'Sami')
  assert.equal(sami.fielding.runOuts, 1)

  const tabrez = findByName(stats, 'Tabrez')
  assert.equal(tabrez.fielding.stumpings, 1)
})

test('voiding the match removes every stat; restoring brings them back exactly', () => {
  const sample = loadSampleMatch()
  const base = buildCommittedState([sample])
  const before = computeLifetimeStats(base.index, base.state, base.players, DEFAULT_STATS_SETTINGS)

  const voided = base.linkedRows.map((r) => ({ ...r, voided: true }))
  const vIdx = collect(voided)
  const vState = resolve(vIdx, base.book, base.players)
  const during = computeLifetimeStats(vIdx, vState, base.players, DEFAULT_STATS_SETTINGS)
  assert.equal(during.matchesCounted, 0)
  assert.ok(during.players.every((p) => p.matches === 0 && p.batting.runs === 0 && p.bowling.wickets === 0))

  const restored = voided.map((r) => ({ ...r, voided: false }))
  const rIdx = collect(restored)
  const rState = resolve(rIdx, base.book, base.players)
  const after = computeLifetimeStats(rIdx, rState, base.players, DEFAULT_STATS_SETTINGS)
  assert.deepEqual(
    after.players.map((p) => ({ id: p.id, bat: p.batting, bowl: p.bowling, fld: p.fielding })),
    before.players.map((p) => ({ id: p.id, bat: p.batting, bowl: p.bowling, fld: p.fielding })),
  )
})

test('merging aliases combines stats; splitting separates without double counting', () => {
  const sample = loadSampleMatch()
  const base = buildCommittedState([sample])
  const keys = [...base.index.groups.keys()]

  // Merge two aliases across two separate matches (Farhan in match 1 + Farhaan in match 2)
  const second = structuredClone(sample)
  second.hash = sample.hash + '_m2'
  second.match.innings[0].batting = second.match.innings[0].batting.map((b) =>
    b.name === 'Farhan' ? { ...b, name: 'Farhaan' } : b,
  )
  const twoBase = buildCommittedState([sample, second])
  const mergedBook = structuredClone(twoBase.book)
  mergedBook.aliases.farhaan = ['p_farhan']
  const mergedPlayers = twoBase.players.filter((p) => p.id !== 'p_farhaan')
  const mergedRows = twoBase.linkedRows.map((r) => {
    const links = { ...r.links }
    for (const ref of twoBase.index.matches.get(r.hash).refs) {
      if (ref.key === 'farhaan') links[ref.slot] = 'p_farhan'
    }
    return { ...r, links }
  })
  const mIdx = collect(mergedRows)
  const mState = resolve(mIdx, mergedBook, mergedPlayers)
  const mergedStats = computeLifetimeStats(mIdx, mState, mergedPlayers, DEFAULT_STATS_SETTINGS)
  const combined = mergedStats.players.find((p) => p.id === 'p_farhan')
  assert.equal(combined.batting.runs, 40) // 20 + 20
  assert.equal(combined.batting.balls, 18) // 9 + 9
  assert.equal(combined.matches, 2)

  // Split: assign the single batting row of Zaid to Zaid B instead of Zaid A
  const splitBook = structuredClone(base.book)
  const zaidA = { id: 'zaid_a', name: 'Zaid A', fromScoresheet: true }
  const zaidB = { id: 'zaid_b', name: 'Zaid B', fromScoresheet: true }
  splitBook.aliases.zaid = ['zaid_a', 'zaid_b']
  const splitCatalog = [...base.players.filter((p) => p.id !== 'p_zaid'), zaidA, zaidB]
  const splitRows = base.linkedRows.map((r) => {
    const links = { ...r.links }
    for (const ref of base.refs) {
      if (ref.key === 'zaid') links[ref.slot] = 'zaid_b'
    }
    return { ...r, links }
  })
  const finalIdx = collect(splitRows)
  const finalState = resolve(finalIdx, splitBook, splitCatalog)
  const splitStats = computeLifetimeStats(finalIdx, finalState, splitCatalog, DEFAULT_STATS_SETTINGS)
  const sA = splitStats.players.find((p) => p.id === 'zaid_a')
  const sB = splitStats.players.find((p) => p.id === 'zaid_b')
  assert.equal(sA.batting.runs, 0)
  assert.equal(sB.batting.runs, 8)
})

test('low-sample player with 300 SR sorts below qualified players when sorting by SR', () => {
  const players = [
    {
      id: 'low',
      name: 'LowSample',
      matches: 1,
      batting: { balls: 4, strikeRate: 300, lowSample: true, runs: 12, sixes: 2, highestScore: 12, highestLabel: '12' },
      bowling: { balls: 0, economy: null, lowSample: true, wickets: 0, bestWickets: null, bestRuns: null, hauls: 0 },
      fielding: { matches: 1, catches: 0, runOuts: 0, stumpings: 0, contributions: 0, perMatch: 0 },
    },
    {
      id: 'qual',
      name: 'Qualified',
      matches: 2,
      batting: { balls: 15, strikeRate: 150, lowSample: false, runs: 22, sixes: 1, highestScore: 15, highestLabel: '15' },
      bowling: { balls: 0, economy: null, lowSample: true, wickets: 0, bestWickets: null, bestRuns: null, hauls: 0 },
      fielding: { matches: 2, catches: 0, runOuts: 0, stumpings: 0, contributions: 0, perMatch: 0 },
    },
  ]

  const sortedDesc = sortStats(players, 'batting', 'strikeRate', 'desc')
  assert.equal(sortedDesc[0].id, 'qual')
  assert.equal(sortedDesc[1].id, 'low')

  const sortedAsc = sortStats(players, 'batting', 'strikeRate', 'asc')
  assert.equal(sortedAsc[0].id, 'qual')
  assert.equal(sortedAsc[1].id, 'low')

  const leaders = computeLeaders(players, DEFAULT_STATS_SETTINGS)
  const srLeader = leaders.batting.find((c) => c.key === 'strikeRate')
  assert.equal(srLeader.player.id, 'qual')
})

test('public lifetime stats payload exposes no forbidden private/admin fields', () => {
  const sample = loadSampleMatch()
  const { index, state, players } = buildCommittedState([sample])
  const stats = computeLifetimeStats(index, state, players, DEFAULT_STATS_SETTINGS)
  const keys = collectKeys(stats)
  for (const forbidden of FORBIDDEN_PUBLIC_KEYS) {
    assert.equal(keys.has(forbidden), false, `Forbidden key leaked: ${forbidden}`)
  }
})

test('read-only lifetime_stats migration blocks anon writes', () => {
  const sql = fs.readFileSync('supabase/migrations/202612220001_lifetime_stats.sql', 'utf8')
  assert.match(sql, /revoke all on public\.lifetime_stats from public, anon, authenticated/i)
  assert.match(sql, /grant select on public\.lifetime_stats to anon, authenticated/i)
  assert.doesNotMatch(sql, /grant .*(insert|update|delete).* to anon/i)
  assert.match(sql, /lifetime_stats_public/i)
  assert.match(sql, /ratings_admin/i)
})
