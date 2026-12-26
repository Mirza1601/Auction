import { build } from 'vite'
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
  if (req.url === '/lifetime-stats.json') {
    res.setHeader('Content-Type', 'application/json')
    res.end(fs.readFileSync('public/lifetime-stats.json'))
    return
  }
  const item =
    output.find((o) => '/' + o.fileName === req.url) ||
    output.find((o) => o.fileName === 'index.html')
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
  const context = await browser.newContext({ viewport: { width: 380, height: 844 } })
  const page = await context.newPage()
  page.setDefaultTimeout(5000)
  await page.route('**/*', (route) =>
    route.request().url().startsWith('http://127.0.0.1:') ? route.continue() : route.abort(),
  )
  page.on('pageerror', console.error)
  const origin = 'http://127.0.0.1:' + server.address().port
  const shot = async (name) => {
    await page.waitForTimeout(200)
    assert.ok(
      await page.evaluate(() => document.documentElement.scrollWidth <= 380),
      name + ' overflow',
    )
    await page.screenshot({ path: 'reports/scoresheets.' + name + '.png' })
  }
  await page.goto(origin + '/stats')
  await page.locator('.ls-table tbody tr').nth(3).waitFor()
  if (!process.env.HEALTH_ONLY)
    for (const t of ['Batting', 'Bowling', 'Fielding']) {
      await page.getByRole('tab', { name: t }).click()
      const th = page.locator('th[aria-sort]')
      for (let i = 0; i < (await th.count()); i++) {
        const b = th.nth(i).locator('button')
        await b.click()
        await page.waitForTimeout(80)
        const first = await th.nth(i).getAttribute('aria-sort')
        await b.click()
        await page.waitForTimeout(80)
        assert.notEqual(await th.nth(i).getAttribute('aria-sort'), first, t + i)
      }
      await page
        .getByRole('button', {
          name: 'Sort by ' + { Batting: 'Runs', Bowling: 'Wkts', Fielding: 'Total' }[t],
          exact: true,
        })
        .click()
      await page.locator('.ls-table-wrap').evaluate((n) => {
        n.scrollLeft = n.getAttribute('aria-label').includes('fielding') ? n.scrollWidth : 0
        window.scrollBy(0, n.getBoundingClientRect().top - 250)
      })
      await shot(t)
    }
  await page.goto(origin + '/players/master_unais')
  await page.getByRole('heading', { name: 'Unais' }).waitFor()
  assert.match(await page.locator('.player-tiles').innerText(), /48\*/)
  await shot('player')
  await page.getByLabel('Match range').selectOption('5')
  assert.equal(await page.locator('section:last-child tbody tr').last().isVisible(), true)
  assert.equal(await page.locator('.players > section:last-child tbody tr').count(), 5)
  await page.getByLabel('Compare player').selectOption('master_zabi')
  await page.locator('.player-section.selected .wins').first().waitFor()
  await shot('compare')
  await page.locator('.players > section:last-child tbody button').first().click()
  await page.getByRole('dialog').waitFor()
  await page
    .getByText(/overs.*extras/)
    .first()
    .waitFor()
  page.on('dialog', (d) => d.accept())
  await page.goto(origin + '/admin/dashboard')
  await page.getByText('Scoresheets', { exact: true }).click()
  await page
    .locator('input[type=file]')
    .first()
    .setInputFiles(['reports/player-names.csv', 'reports/scoresheets.reviewed.csv'])
  await page.getByText('Data Health', { exact: true }).click()
  await page.locator('.data-health').waitFor()

  await page.getByText('Checks passed').waitFor()
  await page.evaluate(() => window.scrollTo(0, 0))
  await shot('health')
  await page.getByText('Verify', { exact: true }).first().click()
  await page.getByText('Report a problem', { exact: true }).click()
  await page.getByText('Reported for review').waitFor()
  const audience = await page.context().newPage()
  audience.setDefaultTimeout(5000)
  await audience.goto(origin + '/stats')
  audience.on('pageerror', console.error)
  await audience.getByText('33', { exact: true }).first().waitFor()
  await page.getByRole('button', { name: 'Matches', exact: true }).click()
  await page.getByText('Void match', { exact: true }).first().click()

  await audience.locator('.ls-meta b').filter({ hasText: '32' }).waitFor()
  await page.getByText('Restore match', { exact: true }).first().click()
  await audience.locator('.ls-meta b').filter({ hasText: '33' }).waitFor()
  await audience.close()
  await page.getByRole('button', { name: 'Ratings', exact: true }).click()
  const heads = page.locator('.rating-scroll thead th')
  await heads.first().waitFor()
  for (const h of await heads.all()) {
    await h.locator('button').click()
    await page.waitForTimeout(70)
    assert.notEqual(await h.getAttribute('aria-sort'), 'none')
  }
  await shot('ratings')
  console.log('380px tables, profile, compare, scorecard, health and live void/restore passed')
} finally {
  await browser?.close()
  server.close()
}
