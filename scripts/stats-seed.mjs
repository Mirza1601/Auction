import fs from 'node:fs'
import { fromCSV } from '../src/ratings/csv.js'
const snapshot = JSON.parse(fs.readFileSync('public/lifetime-stats.json'))
const rows = fromCSV(fs.readFileSync('reports/scoresheets.reviewed.csv', 'utf8'))
if (snapshot.matchesCounted !== rows.filter((r) => r.committed && !r.voided).length)
  throw Error('Rebuild first')
const payload = { players: snapshot.players }
const literal = (v) => "'" + JSON.stringify(v).replaceAll("'", "''") + "'::jsonb"
fs.writeFileSync(
  'reports/scoresheets.seed.sql',
  `insert into public.lifetime_stats(id,matches_counted,stats_json,source_hashes)
values(1,${snapshot.matchesCounted},jsonb_build_object('scorecards',public.scorecard_projection(${literal(snapshot.scorecards)}),'players',public.stats_projection(${literal(payload)}->'players')),array(select jsonb_array_elements_text(${literal(rows.map((r) => r.hash))})))
on conflict(id) do nothing;`,
)
