import { toCSV, fromCSV } from '../src/ratings/csv.js'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import * as pdf from 'pdfjs-dist/legacy/build/pdf.mjs'
import { readPages, fileHash } from '../src/ratings/pdf.js'
import { parsePages, review, balls, dismissal } from '../src/ratings/scorecard.js'
import { draftCard, editable, checkDuplicate } from '../src/ratings/drafts.js'

test('run out without a named fielder counts as a dismissal', () => {
  assert.deepEqual(dismissal('Run out'), { type: 'run_out' })
})

const folder = 'scoresheets/'
const sample = 'Powder Rangers_vs_Dilip Laudes_1797672622350.pdf'
async function load(file) {
  const bytes = new Uint8Array(fs.readFileSync(folder + file))
  const pages = await readPages(pdf, bytes)
  return { match: parsePages(pages), hash: await fileHash(bytes), file, pages }
}

test('overs and exact dismissals', () => {
  assert.equal(balls('0.3'), 3)
  assert.equal(balls('3.3'), 21)
  assert.equal(balls('5.9'), null)
  assert.deepEqual(dismissal('c & b Y'), { type: 'caught', fielder: 'Y', bowler: 'Y' })
  assert.deepEqual(dismissal('lbw b Y'), { type: 'lbw', bowler: 'Y' })
  assert.equal(dismissal('unknown').type, 'other')
})

test('real two-page acceptance scorecard, dismissal evidence and duplicate', async () => {
  const r = await load(sample)
  assert.equal(r.pages[1][0], 'Adeen 34/1 2.2')
  const { checks, errors, warnings } = review(r.match)
  assert.deepEqual(errors, [])
  assert.deepEqual(warnings, [])
  assert.deepEqual(
    checks.map((c) => [c.batRuns, c.confirmedOuts, c.legal]),
    [
      [43, 2, 24],
      [48, 1, 21],
    ],
  )
  const card = draftCard(r.match)
  assert.deepEqual(editable(card), r.match)
  const [a, b] = card.innings
  assert.deepEqual([a.runs, b.runs], [45, 50])
  assert.deepEqual(
    [...a.batting, ...b.batting].map((p) => [p.name, p.runs, p.balls, p.fours, p.sixes, p.type]),
    [
      ['Moin', 1, 5, 0, 0, 'run_out'],
      ['Kaif', 1, 2, 0, 0, 'retired'],
      ['Imad', 1, 1, 0, 0, 'retired'],
      ['Haseeb', 12, 4, 0, 2, 'stumped'],
      ['Farhan', 20, 9, 3, 1, 'not_out'],
      ['Zaid', 8, 4, 0, 1, 'not_out'],
      ['Ayaan', 7, 3, 0, 1, 'retired'],
      ['Arhaan', 31, 10, 0, 5, 'retired'],
      ['Adeen', 0, 2, 0, 0, 'run_out'],
      ['Rumaan', 6, 4, 0, 1, 'not_out'],
      ['Tabrez', 4, 2, 0, 0, 'not_out'],
    ],
  )
  assert.deepEqual(
    [...a.batting, ...b.batting].filter((p) => p.fielder).map((p) => [p.fielder, p.bowler]),
    [
      ['Sami', undefined],
      ['Tabrez', 'Zabi'],
      ['Moin', undefined],
    ],
  )
  assert.equal(b.bowling.find((p) => p.name === 'Zuhair').legal, 3)
  assert.equal(b.falls[0].name, 'Adeen')
  assert.throws(() => checkDuplicate([r], r.hash), /Duplicate of Powder Rangers v\/s Dilip Laudes/)
  assert.throws(() => parsePages([['bad file']]), /title/)
})

test('recheck edited values, no commit-ready draft for unknown dismissal or broken totals', async () => {
  const { match } = await load(sample)
  const i = match.innings[0]
  i.wickets++
  assert.throws(() => draftCard(match), /dismissals/)
  i.wickets--
  i.runs++
  assert.throws(() => draftCard(match), /extras/)
  i.runs--
  i.batting[0].text = 'unknown'
  assert.throws(() => draftCard(match), /Review dismissal/)
})

test('reconcile invalid headers only when both sources agree', async () => {
  const { match } = await load('Srm_vs_Kkr_1797671502245.pdf')
  const inn = draftCard(match).innings[1]
  assert.equal(inn.overs, '5.9')
  assert.equal(inn.legal, 34)
  match.innings[1].extras.nb++
  assert.throws(() => draftCard(match), /Invalid overs/)
})

test('unique unmatched wicket and no guess when ambiguous', async () => {
  const { match } = await load('Allen Solly_vs_Powder Rangers_1797671875326.pdf')
  const inn = draftCard(match).innings[1]
  const out = inn.batting.find((p) => p.name === 'Fahad')
  assert.equal(out.text, 'Hit wicket')
  assert.equal(out.bowler, 'Rumaan')
  assert.ok(out.evidence)
  match.innings[1].bowling[0].wickets++
  assert.throws(() => draftCard(match), /unique bowler/)
})

test('every supplied scorecard reproduces all printed rows in order', async () => {
  const files = fs.readdirSync(folder).filter((f) => f.endsWith('.pdf'))
  assert.ok(files.length)
  for (const file of files) {
    const { pages, match } = await load(file)
    const lines = [match.teamA + ' v/s ' + match.teamB, match.result]
    for (const i of match.innings) {
      const e = i.extras
      lines.push(i.team + ' ' + i.runs + '-' + i.wickets + ' (' + i.overs + ')', 'Batsman R B 4s 6s SR')
      for (const b of i.batting)
        lines.push([b.name, b.runs, b.balls, b.fours, b.sixes, b.sr].join(' '), b.text)
      lines.push(
        'Extras (' +
          e.total +
          ') ' +
          e.byes +
          ' B, ' +
          e.lb +
          ' LB, ' +
          e.wd +
          ' WD, ' +
          e.nb +
          ' NB, ' +
          e.p +
          ' P',
        'Total ' + i.totalLine,
        'Bowler O M R W ER',
      )
      for (const b of i.bowling)
        lines.push([b.name, b.overs, b.maidens, b.runs, b.wickets, b.er].join(' '))
      lines.push('Fall of wickets Score Over')
      for (const f of i.falls) lines.push([f.name, f.score, f.over].join(' '))
    }
    assert.deepEqual(lines, pages.flat(), file)
  }
})

test('CSV preserves all structured data without the PDF or its pages', async () => {
  const rows = []
  for (const file of fs.readdirSync(folder).filter((f) => f.endsWith('.pdf'))) {
    const { hash, match } = await load(file)
    rows.push({ file, hash, match })
  }
  rows[0].file = '=1+2, "quoted".pdf'
  const csv = toCSV(rows)
  assert.ok(!csv.includes('%PDF-'))
  assert.ok(!csv.includes('Batsman R B 4s 6s SR'))
  assert.ok(csv.includes("'=1+2"))
  assert.deepEqual(fromCSV(csv), rows)
  assert.throws(() => fromCSV('not a scoresheet'), /CSV/)
})
