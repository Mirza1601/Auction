import { calculate, stars } from '../src/ratings/engine.js'
import { build } from 'vite'
import { fromCSV, restoreIdentities } from '../src/ratings/csv.js'
import { collect, resolve } from '../src/ratings/identities.js'
import { createRequire } from 'node:module'
import { createServer } from 'node:http'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const { chromium } = createRequire(import.meta.url)('playwright-core')
const { output } = await build({
  mode: 'mock',
  build: { write: false },
  define: {
    'import.meta.env.VITE_SUPABASE_URL': "''",
    'import.meta.env.VITE_SUPABASE_ANON_KEY': "''",
  },
})
const server = createServer((req, res) => {
  const item =
    output.find((o) => '/' + o.fileName === req.url) || output.find((o) => o.fileName === 'index.html')
  res.setHeader(
    'Content-Type',
    item.fileName.endsWith('.html')
      ? 'text/html; charset=utf-8'
      : item.fileName.endsWith('.css')
        ? 'text/css'
        : 'text/javascript',
  )
  res.end(item.code || item.source)
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
let browser
try {
  browser = await chromium.launch({ channel: 'msedge', headless: true })
  const page = await browser.newPage()
  await page.route('**/*', (route) =>
    route.request().url().startsWith('http://127.0.0.1:') ? route.continue() : route.abort(),
  )
  page.on('pageerror', console.error)
  await page.goto('http://127.0.0.1:' + server.address().port + '/admin/dashboard')
  await page.getByText('Scoresheets', { exact: true }).click()
  const files = fs
    .readdirSync('scoresheets')
    .filter((f) => f.endsWith('.pdf'))
    .map((f) => 'scoresheets/' + f)
  await page.locator('input[type=file]').setInputFiles([...files, files[0]])
  await page.getByText(/Duplicate of/).waitFor({ timeout: 60000 })
  console.log(await page.locator('.counts').innerText())
  assert.equal(await page.locator('article').count(), files.length + 1)
  assert.equal(await page.locator('.issue').count(), 1, await page.locator('.issue').first().innerText())
  await page.locator('.sheet-title').first().click()
  const runs = page.locator('section input[type=number]').first()
  const value = await runs.inputValue()
  await runs.fill('999')
  await page
    .getByText(/Batting .*extras/)
    .first()
    .waitFor()
  await runs.fill(value)
  const downloaded = page.waitForEvent('download')
  await page.getByText(/Export .* matches to CSV/).click()
  const path = await (await downloaded).path()
  assert.equal(fs.readFileSync(path, 'utf8'), fs.readFileSync('reports/scoresheets.csv', 'utf8'))
  assert.equal(await page.evaluate(() => localStorage.getItem('auction_scoresheet_drafts_v1')), null)
  await page.reload()
  await page.getByText('Scoresheets', { exact: true }).click()
  assert.equal(await page.locator('article').count(), 0)
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: 'review.csv', mimeType: 'text/csv', buffer: fs.readFileSync(path) })
  await page.locator('article').first().waitFor()
  assert.equal(await page.locator('article').count(), files.length)
  page.setDefaultTimeout(6000)
  await page.getByRole('button', { name: 'Name Review (44)' }).click()
  assert.equal(await page.locator('.sheets article').count(), 44)
  await page.locator('.sheet-title').filter({ hasText: 'Unais ·' }).first().click()
  assert.equal(await page.getByLabel('Decision').locator('option').count(), 1)
  await page.getByLabel('Search names').fill('Adeen')
  await page.locator('.sheet-title').first().click()
  await page.getByLabel('Decision').selectOption('create')
  await page.getByText('Preview decision').click()
  await page.getByText('Confirm changes').click()
  await page.getByRole('button', { name: 'Names', exact: true }).click()
  await page.getByText(/Decision log .*1/).waitFor()
  const ledger = await page.evaluate(() => JSON.parse(localStorage.getItem('auction_identity_book_v1')))
  assert.equal(ledger.created[0].name, 'Adeen')
  assert.equal(JSON.stringify(ledger).includes('.pdf'), false)
  await page.locator('.sheet-title').first().click()
  await page.getByText(/Delete alias/).click()
  await page.getByText('Confirm changes').click()
  assert.equal(await page.locator('.sheets article').count(), 0)
  page.once('dialog', (d) => d.accept())
  await page.getByText('← Auction').click()
  await page.getByText('Scoresheets', { exact: true }).waitFor()
  if (fs.existsSync('reports/player-names.csv') && fs.existsSync('reports/scoresheets-linked.csv')) {
    const context = await browser.newContext()
    const pageErrors = []
    context.on('page', (p) => p.on('pageerror', (error) => pageErrors.push(error.message)))
    const clean = await context.newPage()
    await clean.route('**/*', (route) =>
      route.request().url().startsWith('http://127.0.0.1:') ? route.continue() : route.abort(),
    )
    clean.setDefaultTimeout(7000)
    await clean.goto('http://127.0.0.1:' + server.address().port + '/admin/dashboard')
    const original = 'reports/baseline/run.json'
    const baseline = fs.existsSync(original) ? JSON.parse(fs.readFileSync(original, 'utf8')) : null
    if (baseline)
      await clean.evaluate(
        (run) =>
          new Promise((resolve, reject) => {
            const req = indexedDB.open('auction_rating_drafts_v1', 1)
            req.onupgradeneeded = () => req.result.createObjectStore('runs', { autoIncrement: true })
            req.onerror = () => reject(req.error)
            req.onsuccess = () => {
              const tx = req.result.transaction('runs', 'readwrite')
              tx.objectStore('runs').add(run)
              tx.oncomplete = () => {
                req.result.close()
                resolve()
              }
              tx.onabort = () => reject(tx.error)
            }
          }),
        baseline,
      )
    await clean.getByText('Scoresheets', { exact: true }).click()
    await clean.getByRole('button', { name: 'Names', exact: true }).click()
    clean.once('dialog', (d) => d.accept())
    await clean.locator('input[type=file]').setInputFiles('reports/player-names.csv')
    await clean.getByText(/Decision log/).waitFor()
    await clean.waitForFunction(() => localStorage.getItem('auction_identity_book_v1') != null)
    const decisions = await clean.evaluate(() =>
      JSON.parse(localStorage.getItem('auction_identity_book_v1')),
    )
    const backup = restoreIdentities(fs.readFileSync('reports/player-names.csv', 'utf8'))
    assert.deepEqual(decisions.aliases, backup.aliases)
    const linked = collect(fromCSV(fs.readFileSync('reports/scoresheets-linked.csv', 'utf8')))
    const pending = resolve(linked, backup, [...backup.directory, ...backup.created]).pending.size
    await clean.getByRole('button', { name: 'Upload & Review' }).click()
    await clean.locator('input[type=file]').setInputFiles('reports/scoresheets-linked.csv')
    await clean.getByRole('button', { name: 'Name Review (' + pending + ')' }).click()
    assert.equal(await clean.locator('.sheets article').count(), pending)
    if (pending) {
      await clean.locator('.sheet-title').first().click()
      await clean.getByLabel('Decision').waitFor()
    }
    const tab = (name) => clean.getByRole('button', { name, exact: true }).click()
    await tab('Ratings')
    const table = clean.locator('.rating-view tbody')
    await table.waitFor()
    const before = await table.locator('tr td.overall').allTextContents()
    const players = [...backup.directory, ...backup.created]
    const expected = calculate(linked, resolve(linked, backup, players), players, backup)
    const first = expected.ratings[0]
    assert.deepEqual(
      before,
      expected.ratings.map((p) => (p.rank ? stars(p.overall) : '—')),
    )
    assert.equal(await clean.locator('.distribution i').count(), expected.health.histogram.length)
    await clean.getByText(/Complete minus other median/).waitFor()
    await tab(first.name)
    await clean.getByText('Wicket log', { exact: true }).waitFor()
    assert.equal(
      await clean.locator('.rating-view tbody').last().locator('tr').count(),
      expected.events.filter((e) => e.playerId === first.id).length,
    )
    assert.equal(await clean.locator('progress').count(), 8)
    const pure = clean.getByRole('checkbox', { name: /Pure batter/ })
    await pure.check()
    await tab('Save player settings')
    await clean.getByText('Bowling excluded', { exact: true }).waitFor()
    assert.equal(await clean.locator('progress').count(), 6)
    await pure.uncheck()
    await tab('Save player settings')
    await clean.getByText('Bowling excluded', { exact: true }).waitFor({ state: 'hidden' })
    await clean.getByLabel('Overall override').fill('4.9')
    await tab('Save player settings')
    await clean.getByText(first.name + ' · 4.9').waitFor()
    await clean.getByLabel('Overall override').fill('')
    await tab('Save player settings')
    await clean.getByText(first.name + ' · ' + stars(first.overall)).waitFor()
    await tab('← All ratings')
    await tab('Matches')
    await clean.getByText('Void match', { exact: true }).first().click()
    await tab('Ratings')
    await clean.getByText(`${expected.included.length - 1} matches ·`).waitFor()
    await tab('Matches')
    await tab('Restore match')
    await tab('Ratings')
    await clean.getByText(`${expected.included.length} matches · 33 ranked`).waitFor()
    await tab('Recalculate')
    await tab('Before and after')
    if (baseline) {
      const comparison = clean.getByLabel('Compare with')
      await comparison.selectOption('1')
      assert.match(await comparison.locator('option:checked').innerText(), /Legacy/)
      const prev = baseline.ratings.find((p) => p.id === first.id)
      const row = table
        .locator('tr')
        .filter({ has: clean.getByRole('button', { name: first.name, exact: true }) })
      assert.equal(await row.locator('td').nth(7).innerText(), stars(prev.overall))
    }
    await clean.getByLabel('Filter ratings').selectOption('Unranked')
    assert.equal(await table.locator('tr').count(), expected.ratings.filter((p) => !p.rank).length)
    await clean.getByLabel('Filter ratings').selectOption('All')
    await clean.getByLabel('Sort ratings').selectOption('rank')
    assert.deepEqual(await table.locator('tr td.overall').allTextContents(), before)
    await tab('Settings')
    await clean.getByLabel('Economy').fill('0.91')
    await tab('Save settings')
    await clean.getByText(/must add up to 1/).waitFor()
    await tab('Restore defaults')
    await tab('Save settings')
    await clean.getByText(/Saved locally/).waitFor()
    await clean.reload()
    await tab('Scoresheets')
    await tab('Ratings')
    await clean.getByText(/Previous local draft/).waitFor()
    assert.equal(await table.locator('tr').count(), 34)
    await tab('Upload & Review')
    await clean
      .locator('input[type=file]')
      .setInputFiles(['reports/player-names.csv', 'reports/scoresheets-linked.csv'])
    await clean.getByText(`${expected.included.length} committed matches`).waitFor()
    await tab('Ratings')
    await clean.getByRole('button', { name: 'Recalculate' }).click()
    const spectator = await clean.context().newPage()
    spectator.setDefaultTimeout(8000)
    await spectator.route('**/*', (r) =>
      r.request().url().startsWith('http://127.0.0.1:') ? r.continue() : r.abort(),
    )
    await spectator.setViewportSize({ width: 375, height: 812 })
    await spectator.goto(new URL('/', clean.url()).href)
    assert.equal(await spectator.locator('.player-rating').count(), 0)
    await tab(first.name)
    await clean.getByLabel('Price override').fill('450')
    await tab('Save player settings')
    await clean.getByText(/Base price 4.5 cr/).waitFor()
    await tab('← All ratings')
    clean.once('dialog', (d) => d.dismiss())
    await tab('Publish ratings')
    const readAuction = () => clean.evaluate(() => JSON.parse(localStorage.getItem('auction_nexus_v1')))
    assert.ok(!(await readAuction())?.market)
    clean.once('dialog', (d) => d.accept())
    await tab('Publish ratings')
    await clean.getByText(/This run is pinned/).waitFor()
    const frozen = (await readAuction()).market.publication
    assert.ok(!frozen.profiles)
    await tab(first.name)
    await clean.getByLabel('Price override').fill('250')
    await tab('Save player settings')
    await clean.getByText(/Base price 2.5 cr/).waitFor()
    assert.deepEqual((await readAuction()).market.publication, frozen)
    await tab('← All ratings')
    await tab('← Auction')
    await tab('Captain Setup')
    await clean.getByText('Add published players to the pool').click()
    for (let i = 0; i < 3; i++) await clean.locator('.published-list button').first().click()
    const waitForState = (predicate) => clean.waitForFunction(predicate)
    await waitForState(() => JSON.parse(localStorage.auction_nexus_v1).playerPool.length === 3)
    const ids = (await readAuction()).playerPool.map((p) => p.id)
    await clean.getByLabel('Captain A', { exact: true }).selectOption(ids[0])
    await clean.getByText('95.5 cr', { exact: true }).waitFor()
    await spectator.locator('summary .captain-mark').first().waitFor()
    await clean.getByLabel('Captain A', { exact: true }).selectOption(ids[1])
    await waitForState(() => JSON.parse(localStorage.auction_nexus_v1).market.audit.length === 2)
    const swap = await readAuction()
    assert.equal(swap.teamA.purseLakh, 10000 - swap.playerPool[1].basePriceLakh)
    assert.equal(swap.market.ledger[1].reverses, swap.market.ledger[0].id)
    assert.equal(swap.playerPool[0].status, 'available')
    assert.equal(
      await clean.locator('select[aria-label="Captain B"] option[value="' + ids[1] + '"]').count(),
      0,
    )
    await tab('Remove captain')
    await waitForState(() => JSON.parse(localStorage.auction_nexus_v1).market.audit.length === 3)
    assert.equal((await readAuction()).teamA.purse, 100)
    await clean.getByLabel('Captain A', { exact: true }).selectOption(ids[0])
    await waitForState(() => JSON.parse(localStorage.auction_nexus_v1).market.audit.length === 4)
    await tab('← Auction')
    await tab('Scoresheets')
    await tab('Ratings')
    await clean.getByRole('heading', { name: 'Ratings Published' }).waitFor()
    assert.equal(await clean.locator('.rating-view tbody tr').count(), frozen.cards.length)
    await clean.getByLabel('Current pool only').check()
    assert.equal(await clean.locator('.rating-view tbody tr').count(), 3)
    assert.equal(
      await clean.locator('.rating-view tbody tr').first().locator('td').nth(5).textContent(),
      '4.5 cr',
    )
    await tab('View local draft')
    await clean.getByText(/Clear captains first/).waitFor()
    assert.equal(await clean.getByRole('button', { name: 'Publish ratings' }).isDisabled(), true)
    await tab('← Auction')
    await tab('Continue to Player Pool →')
    await tab('Go to Auction →')
    await tab('▶ Start Auction')
    await tab('Next [N]')
    await spectator.locator('.lot-foot summary').click()
    await spectator.locator('.lot-foot .player-rating:visible').waitFor()
    assert.ok(await spectator.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    const lot = await readAuction()
    assert.equal(lot.market.locked, true)
    assert.notEqual(lot.activePlayerId, ids[0])
    const opening = lot.playerPool.find((p) => p.id === lot.activePlayerId).basePriceLakh
    assert.equal(lot.currentBidLakh, opening)
    await clean.getByRole('button', { name: /\[A\]/ }).first().click()
    await waitForState(() => JSON.parse(localStorage.auction_nexus_v1).currentBidder === 'A')
    await clean.getByRole('button', { name: /\[B\]/ }).first().click()
    await waitForState(() => JSON.parse(localStorage.auction_nexus_v1).currentBidder === 'B')
    assert.equal((await readAuction()).currentBidLakh, opening + 2 * frozen.settings.step_lakh)
    await tab('Undo Bid [U]')
    await waitForState(() => JSON.parse(localStorage.auction_nexus_v1).currentBidder === 'A')
    const winning = opening + frozen.settings.step_lakh
    assert.equal((await readAuction()).currentBidLakh, winning)
    await tab('🔨 Sell [S]')
    await waitForState(() => JSON.parse(localStorage.auction_nexus_v1).teamA.players.length === 2)
    assert.equal((await readAuction()).teamA.players.length, 2)
    assert.equal((await readAuction()).teamA.purseLakh, 9550 - winning)
    await tab('Trade Center')
    const bought = (await readAuction()).teamA.players[1]
    await clean
      .getByText((await readAuction()).playerPool.find((p) => p.id === bought).name, {
        exact: true,
      })
      .first()
      .click()
    await clean.getByPlaceholder('0', { exact: true }).fill('2')
    await tab('B→A')
    await tab('Confirm Trade ✓')
    await waitForState(() => JSON.parse(localStorage.auction_nexus_v1).teamB.players.length === 1)
    assert.deepEqual((await readAuction()).teamB.players, [bought])
    const final = await readAuction()
    assert.equal(final.teamA.purseLakh, 9550 - winning + 200)
    assert.equal(final.teamB.purseLakh, 9800)
    assert.deepEqual(final.teamA.players, [ids[0]])
    assert.deepEqual(final.market.publication, frozen)
    for (const [i, team] of [final.teamA, final.teamB].entries()) {
      await spectator.locator('.team-picker button').nth(i).click()
      await spectator.locator('.team-funds')
        .getByText('₹' + (team.purseLakh / 100).toFixed(1) + ' Cr', { exact: true })
        .first()
        .waitFor()
    }
    console.log('Mock auction verified in lakh', {
      opening,
      winning,
      teamA: final.teamA.purseLakh,
      teamB: final.teamB.purseLakh,
    })
    await tab('Captain Setup')
    await clean.getByText(/Captains and squad size are locked/).waitFor()
    await tab('← Auction')
    await tab('■ End Auction')
    await waitForState(() => JSON.parse(localStorage.auction_nexus_v1).auctionStatus === 'completed')
    await clean.reload()
    await tab('Captain Setup')
    await clean.getByText(/Captains and squad size are locked/).waitFor()
    assert.deepEqual((await readAuction()).market, final.market)
    assert.deepEqual(pageErrors, [])
    console.log('Verified publication, freeze, picks, live mobile cards, bidding, sale and trade')
    console.log('Verified ratings, player detail, void/restore, overrides, settings, and local archive')
  }
  console.log('Browser checks passed')
} finally {
  await browser?.close()
  server.close()
}
