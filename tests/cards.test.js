import test from 'node:test'
import assert from 'node:assert/strict'
import { testDb } from '../scripts/card-test-db.mjs'
import { records } from '../scripts/card-seed.mjs'
import {
  applyDays,
  filename,
  parseDate,
  label,
  chronological,
  leaders,
} from '../src/cards/model.js'
import { workbook, draw } from '../src/cards/download.js'
import Excel from 'exceljs'
import fs from 'node:fs'
import { fromCSV } from '../src/ratings/csv.js'
import { readPages } from '../src/ratings/pdf.js'
import * as pdf from 'pdfjs-dist/legacy/build/pdf.mjs'
import { parsePages } from '../src/ratings/scorecard.js'
const c = { ...records[18].card, matchNumber: 19 }
test('sample rows match original, resolved dismissals and legal balls', async () => {
  const file = fromCSV(fs.readFileSync('reports/scoresheets.reviewed.csv', 'utf8'))[18].file
  const parsed = parsePages(
    await readPages(pdf, new Uint8Array(fs.readFileSync('scoresheets/' + file))),
  )
  assert.deepEqual(
    c.innings.map((i) => [i.team, i.runs, i.wickets, i.overs, i.extras.total]),
    [
      ['Powder Rangers', 45, 2, '4.0', 2],
      ['Dilip Laudes', 50, 1, '3.3', 2],
    ],
  )
  assert.equal(c.result.replace(/\.$/, ''), 'Dilip Laudes won by 9 wickets')
  for (const [n, i] of c.innings.entries())
    for (const key of ['batting', 'bowling']) {
      const fields =
        key === 'batting'
          ? ['runs', 'balls', 'fours', 'sixes']
          : ['overs', 'maidens', 'runs', 'wickets']
      const pick = (r) => fields.map((f) => r[f])
      assert.deepEqual(i[key].map(pick), parsed.innings[n][key].map(pick))
    }
  assert.deepEqual(
    c.innings.flatMap((i) => i.falls.map((r) => [r.name, r.score, r.over])),
    [
      ['Moin', '3/1', '1.2'],
      ['Haseeb', '27/2', '2.5'],
      ['Adeen', '34/1', '2.2'],
    ],
  )
  assert.equal(c.innings[0].batting[3].how, 'st Tabrez b Zabi')
  assert.equal(c.innings[0].batting[1].how, 'Retired - Not out')
  assert.equal(c.innings[0].batting[0].how, 'Run out (Sami)')
  const z = c.innings[1].bowling.find((r) => r.name === 'Zuhair')
  assert.equal(z.overs, '0.3')
  assert.equal(z.er, 18)
  assert.deepEqual(leaders([c]), ['Arhan 31', 'Zabi 1/17'])
})
test('calendar dates, chronology, safe names', () => {
  assert.equal(parseDate('03/04/2026'), '2026-04-03')
  assert.equal(parseDate('31/02/2026'), '')
  assert.equal(label('2026-12-14'), 'Mon 14 Dec 2026')
  assert.equal(
    filename({ matchNumber: 1, innings: [{ team: 'a#%&' }, { team: 'b/*' }] }),
    'Match 1 - a v b',
  )
  const dates = [null, '2026-11-01', '2026-11-01', '2026-10-01', null, '2026-12-02'].map(
    (playedOn, i) => ({ playedOn, matchNumber: i + 1, dayOrder: i === 2 ? 1 : undefined }),
  )
  assert.deepEqual(
    dates
      .sort(chronological)
      .slice(-5)
      .map((x) => x.matchNumber),
    [3, 2, 6, 1, 5],
  )
})
test('selectable PDF, numeric workbook and frozen headers', async () => {
  const wb = new Excel.Workbook()
  await wb.xlsx.load(await workbook(c))
  assert.equal(wb.worksheets.length, 3)
  for (const [n, i] of c.innings.entries()) {
    const s = wb.worksheets[n + 1]
    assert.equal(s.views[0].state, 'frozen')
    assert.equal(s.getCell(6 + i.batting.length, 2).value, i.runs)
  }
  const pages = await readPages(pdf, new Uint8Array(await (await draw(c)).arrayBuffer()))
  assert.match(JSON.stringify(pages), /Powder Rangers/)
})
test('SQL registry, dates, permissions, audit, restoration and fresh downloads', async (t) => {
  const { db, run } = await testDb()
  // The hosted API loads safeupdate, which PGlite doesn't ship.
  const { rows: functions } = await db.query(
    "select prosrc from pg_proc where pronamespace='public'::regnamespace and proname in ('card_change','day_change','manage_days')",
  )
  const updates = functions.flatMap((f) => f.prosrc.match(/update card_config set [^;]+;/gi) || [])
  assert.equal(updates.length, 3)
  for (const sql of updates) assert.match(sql, /where singleton = true;/i)
  t.after(() => db.close())
  const qs = async (sql) => (await db.query('select ' + sql + ' as v')).rows[0].v
  await db.exec('set role authenticated')
  await assert.rejects(run())
  await assert.rejects(qs("scorecard_admin('assign','{}')"))
  assert.equal(Object.keys((await qs('scorecard_admin()')).registry).length, 39)
  await db.exec('reset role')
  const sync = (rows) => run('sync', { rows })
  const a = '2026-12-14',
    b = '2026-12-16',
    numbers = [1, 2, 3, 4, 5]
  const first = await run()
  assert.equal(first.cards.length, 39)
  assert.ok(first.cards.every((c) => !c.playedOn))
  let x = await run('assign', { date: a, numbers })
  assert.equal(x.cards.filter((c) => c.playedOn === a).length, 5)
  x = await run('assign', { date: a, numbers: [6, 7, 8, 9, 10] })
  assert.equal(x.days.length, 1)
  const hash = records[0].hash
  await sync([{ hash, status: 'voided' }])
  assert.equal(await qs('scorecards(1)'), null)
  await sync([{ hash, status: 'committed', card: { ...c, result: 'Corrected', notes: 'private' } }])
  x = await run()
  assert.equal(x.cards[0].playedOn, a)
  assert.equal(x.cards[0].result, 'Corrected')
  assert.ok(!JSON.stringify(x.cards).includes('private'))
  await assert.rejects(sync([{ hash: 'new', status: 'committed', card: c }]))
  x = await sync(
    ['new', 'new2', 'new3'].map((hash, j) => ({
      hash,
      status: 'committed',
      card: c,
      date: j ? b : a,
    })),
  )
  assert.equal(x.days.length, 2)
  assert.equal(x.cards.length, 42)
  assert.ok(x.cards.slice(0, 10).every((r) => r.playedOn === a))
  await assert.rejects(run('day', { from: a, date: b }))
  x = await run('day', { from: a, date: b, merge: true })
  assert.equal(x.days.length, 1)
  x = await run('day', { from: b, date: a, title: 'Finals' })
  assert.equal(x.cards[0].playedOn, a)
  x = await run('order', { date: a, numbers: [2, 1] })
  assert.equal(x.cards[0].dayOrder, 2)
  const rows = x.cards.map((r) => ({
    match_number: r.matchNumber,
    teams: r.innings.map((i) => i.team).join(' v '),
    date: r.playedOn || '',
    title: r.title || '',
  }))
  x = await run('delete', { from: a })
  assert.ok(x.cards.every((r) => !r.playedOn))
  x = await run('import', { rows })
  assert.deepEqual(
    x.cards.map((r) => r.playedOn || ''),
    rows.map((r) => r.date),
  )
  assert.ok(x.audit.length > 10)
  const log = {
    teamA: 'A',
    teamB: 'B',
    result: 'ok',
    batting: [],
    bowling: [],
    fielding: { catches: 0, runOuts: 0, stumpings: 0 },
  }
  await sync([
    {
      hash,
      status: 'committed',
      card: {
        ...c,
        lines: [
          { id: 'example', name: 'Corrected player', log: [{ ...log, privateNote: 'secret' }] },
        ],
      },
    },
  ])
  const brief = await qs('scorecards(null,null,true)')
  assert.ok(!JSON.stringify(brief).includes('secret'))
  const updated = applyDays({ players: [], scorecards: [] }, brief)
  assert.equal(updated.players[0].log[0].matchNumber, 1)
  assert.equal(updated.players[0].log[0].playedOn, a)
  await sync([{ hash, status: 'needs_names' }])
  assert.equal(await qs('scorecards(1)'), null)
  await sync([{ hash, status: 'failed' }])
  assert.equal(await qs("download_card(1,'PDF')"), null)
  await sync([{ hash, status: 'committed', card: { ...c, result: 'Corrected' } }])
  assert.equal((await run()).cards.length, 42)
  await run('settings', { allow: false, formats: ['PDF'] })
  assert.equal((await qs("download_card(1,'PDF')")).result, 'Corrected')
  await db.exec("set test.admin='false';set role anon")
  await assert.rejects(run())
  await assert.rejects(db.exec('delete from matches'))
  assert.deepEqual((await qs('scorecards()')).formats, [])
  await assert.rejects(qs("download_card(1,'PDF')"))
  await db.exec("reset role;set test.admin='true'")
  await run('settings', { allow: true, formats: ['PDF'] })
  await db.exec("set test.admin='false';set role anon")
  for (let i = 0; i < 20; i++) assert.ok(await qs("download_card(1,'PDF')"))
  await assert.rejects(qs("download_card(1,'PDF')"))
})
