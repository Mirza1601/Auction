import fs from 'node:fs'
import assert from 'node:assert/strict'
import { fromCSV, restoreIdentities } from '../src/ratings/csv.js'
import { collect, resolve, catalog } from '../src/ratings/identities.js'
import { defaults, ratingCSV } from '../src/ratings/engine.js'
import { calculateV2 } from '../src/ratings/v2.js'
import { publicSnapshot } from '../src/ratings/pricing.js'
import { computeLifetimeStats } from '../src/stats/lifetime.js'
const read = (f) => fs.readFileSync(f, 'utf8')
const data = await (
  await fetch(process.env.VITE_SUPABASE_URL + '/rest/v1/rpc/get_lifetime_stats', {
    headers: { apikey: process.env.VITE_SUPABASE_ANON_KEY },
  })
).json()
const prior = data.publication
const [current] = await (
  await fetch(
    process.env.VITE_SUPABASE_URL +
      '/rest/v1/auction_state?id=eq.1&select=active:state_json->market->runId',
    { headers: { apikey: process.env.VITE_SUPABASE_ANON_KEY } },
  )
).json()
assert.ok(current.active)
const rows = fromCSV(read('reports/scoresheets.reviewed.csv'))
const book = restoreIdentities(read('reports/player-names.csv'))
book.pureBatters = prior.cards.filter((c) => c.tags.includes('Pure batter')).map((c) => c.id)
const players = catalog(book.directory || [], [], book.created)
const index = collect(rows),
  state = resolve(index, book, players)
assert.deepEqual(computeLifetimeStats(index, state, players).players, data.players)
const calc = calculateV2(index, state, players, book, defaults, {}, prior.cards)
const { publication } = publicSnapshot(
  { ...calc, profiles: {}, id: crypto.randomUUID(), status: 'draft', settings: defaults },
  prior,
)
const byId = new Map(publication.cards.map((c) => [c.id, c]))
for (const card of prior.cards) assert(byId.has(card.id), 'Missing ' + card.name)
publication.cards = publication.cards.filter((c) => prior.cards.some((p) => p.id === c.id))
fs.writeFileSync('reports/scoresheets.v2.csv', ratingCSV(calc.ratings))
fs.writeFileSync(
  'reports/scoresheets.v2.json',
  JSON.stringify({ publication, included: calc.included, settings: { ...defaults, engine: 'V2' } }),
)
console.table(
  publication.cards.map((c) =>
    Object.fromEntries(
      ['name', 'overall', 'bat', 'bowl', 'field', 'ar', 'basePriceLakh'].map((k) => [
        k,
        typeof c[k] === 'number' && k !== 'basePriceLakh' ? (c[k] / 20).toFixed(2) : c[k],
      ]),
    ),
  ),
)

const input = JSON.stringify({
  expectedRun: current.active,
  updatedAt: data.updatedAt,
  publication,
  included: calc.included,
  settings: { ...defaults, engine: 'V2' },
})
const sql = read('supabase/migrations/202612230003_ratings_v2.sql').replace(
  'commit;',
  () =>
    "set local auction.v2_input = '" +
    input.replaceAll("'", "''") +
    "';\n" +
    read('scripts/publish-v2.sql'),
)
for (const op of ['rollback', 'commit'])
  fs.writeFileSync('reports/scoresheets.v2-' + op + '.sql', sql + '\n' + op + ';')
