import test from 'node:test'
import assert from 'node:assert/strict'
import { publishedStandings, visibleStandings } from '../src/stats/leaderboard.js'

const stats = {
  settings: { lifetime_stats_public: true },
  publication: {
    status: 'published',
    cards: [
      { id: 'a', name: 'One', overall: 85, tags: ['Gold'], priceOverride: true },
      { id: 'b', name: 'Two', overall: 85.5, tags: ['Gold', 'Provisional'] },
      { id: 'c', name: 'Three', overall: null },
      { id: 'd', name: 'Four', overall: 0, tags: ['Bronze'] },
    ],
  },
  players: [
    { id: 'a', name: 'One', matches: 12 },
    { id: 'b', name: 'Two', matches: 3 },
  ],
}

test('leaderboard preserves published tie breaks and excludes unrated cards', () => {
  const rows = publishedStandings(stats)
  assert.deepEqual(
    rows.map((r) => [r.rank, r.name, r.rating]),
    [
      [1, 'One', 4.25],
      [2, 'Two', 4.275],
      [3, 'Four', 0],
    ],
  )
  assert.equal(rows[0].playerId, 'a')
  assert.equal(rows[2].playerId, undefined)
  assert.ok(!('priceOverride' in rows[0]))
})
test('leaderboard excludes draft and hidden ratings', () => {
  assert.deepEqual(
    publishedStandings({ ...stats, publication: { ...stats.publication, status: 'draft' } }),
    [],
  )
  assert.deepEqual(publishedStandings({ ...stats, settings: { lifetime_stats_public: false } }), [])
  assert.deepEqual(publishedStandings({ ...stats, publication: null }), [])
})
test('search, tag filters and numeric sorts preserve rank and put missing matches last', () => {
  const rows = publishedStandings(stats)
  const ranks = (key, dir, name = '', tag = '') =>
    visibleStandings(rows, name, tag, { key, dir }).map((r) => r.rank)
  assert.deepEqual(ranks('rating', 'desc'), [2, 1, 3])
  assert.deepEqual(ranks('matches', 'asc'), [2, 1, 3])
  assert.deepEqual(ranks('matches', 'desc'), [1, 2, 3])
  assert.deepEqual(ranks('name', 'asc'), [3, 1, 2])
  assert.deepEqual(ranks('rank', 'asc', ' tW ', 'Provisional'), [2])
  assert.deepEqual(ranks('rank', 'asc', 'One', 'Bronze'), [])
  assert.equal(rows[0].rank, 1)
})
