import fs from 'node:fs'
import { fromCSV, restoreIdentities } from '../src/ratings/csv.js'
import { collect, resolve, catalog } from '../src/ratings/identities.js'
import { project } from '../src/cards/model.js'
const read = (p) => fs.readFileSync('reports/' + p + '.csv', 'utf8')
const rows = fromCSV(read('scoresheets.reviewed')),
  book = restoreIdentities(read('player-names'))
const index = collect(rows),
  players = catalog(book.directory, [], book.created),
  state = resolve(index, book, players)
export const records = [...index.matches].flatMap(([hash, g], n) => {
  const card = project(g, state.games.get(hash), players)
  if (card) delete card.lines
  return card ? [{ hash, card, number: g.row.matchNumber || n + 1 }] : []
})
if (process.argv[1]?.endsWith('card-seed.mjs')) {
  if (records.length !== rows.length)
    throw Error('Review duplicate or uncommitted rows before initializing')
  fs.writeFileSync(
    'reports/card-seed.sql',
    `begin;
insert into public.matches(source_key,card,match_number) overriding system value
select hash,card,number from jsonb_to_recordset('${JSON.stringify(records).replaceAll("'", "''")}'::jsonb) r(hash text,card jsonb,number int) on conflict(source_key) do nothing;
select setval(pg_get_serial_sequence('public.matches','match_number'),greatest(max(match_number),nextval(pg_get_serial_sequence('public.matches','match_number')))) from public.matches;
commit;`,
  )
  for (const r of records)
    for (const i of r.card.innings)
      if (i.wickets !== i.falls.length) console.log(r.number, i.team, i.wickets, i.falls.length)
}
