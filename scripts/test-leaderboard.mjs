import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { preview } from 'vite'
const { chromium } = createRequire(import.meta.url)('playwright-core')
const remote = process.argv[2]
const server = remote ? null : await preview({ preview: { host: '127.0.0.1', port: 0 } })
const base = remote || 'http://127.0.0.1:' + server.httpServer.address().port
let browser
try {
  browser = await chromium.launch({ channel: 'msedge', headless: true })
  for (const width of [380, 1280]) {
    const page = await browser.newPage({ viewport: { width, height: 840 } })
    page.setDefaultTimeout(10000)
    if (!remote) {
      const { readFileSync } = await import('node:fs')
      const { publication } = JSON.parse(readFileSync('reports/scoresheets.v2.json'))
      await page.route('**/rpc/get_lifetime_stats*', async (route) => {
        const data = JSON.parse(readFileSync('public/lifetime-stats.json'))
        await route.fulfill({ json: { ...data, publication } })
      })
    }
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.goto(base + '/')
    const link = page.getByRole('link', { name: 'Rating Leaderboard' })
    await link.waitFor()
    const result = page.waitForResponse((r) => r.url().includes('/rpc/get_lifetime_stats'))
    await link.click()
    const data = await (await result).json()
    const eligible = data.players.filter(
      (p) => p.matches >= 8 || ['Ali', 'Junaid'].includes(p.name),
    )
    const overall = data.publication.cards.filter((c) => c.overall != null)
    for (const name of ['Ali', 'Junaid']) assert.ok(overall.some((c) => c.name === name))
    for (const card of data.publication.cards) {
      if (!eligible.some((p) => p.id === card.id)) {
        for (const key of ['overall', 'bat', 'bowl', 'field', 'ar']) assert.equal(card[key], null)
      }
    }
    for (const [label, key] of [
      ['Batting', 'bat'],
      ['Bowling', 'bowl'],
      ['Fielding', 'field'],
      ['All-rounder', 'ar'],
    ]) {
      await page.getByRole('link', { name: label, exact: true }).click()
      await page.locator('.rating-tabs a[aria-current]').filter({ hasText: label }).waitFor()
      const expected = data.publication.cards
        .filter((c) => c[key] != null)
        .sort((a, b) => b[key] - a[key])
      assert.equal(await page.locator('.rb-player').count(), expected.length)
      assert.equal(
        await page.locator('.rb-player strong').first().textContent(),
        data.players.find((p) => p.id === expected[0].id)?.name || expected[0].name,
      )
    }
    await page.getByText('Hall of Shame', { exact: true }).click()
    await page.locator('.record-grid a').first().waitFor()
    await page.screenshot({ path: 'reports/scoresheets.hall-' + width + '.png' })
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await page.locator('.record-grid a').first().click()
    await page.getByRole('dialog').waitFor()
    await page.getByRole('button', { name: 'Close', exact: true }).click()
    await page.getByRole('link', { name: 'Ratings', exact: true }).click()
    const ranked = data.publication.cards.filter((c) => Number.isFinite(c.overall))
    const rows = page.locator('.rb-main tbody tr')
    await rows.first().waitFor()
    assert.equal(await rows.count(), ranked.length)
    assert.deepEqual(
      await page.locator('.rb-player strong').allTextContents(),
      ranked.map((c) => data.players.find((p) => p.id === c.id)?.name || c.name),
    )
    assert.equal(await page.locator('.rb-medalist').count(), Math.min(3, ranked.length))
    await page.screenshot({ path: 'reports/scoresheets.leaderboard-' + width + '.png' })
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    const sort = page.getByRole('button', { name: /^Rating/ })
    await sort.click()
    await page.waitForURL(/boardDir=desc/)
    await page.locator('th[aria-sort="descending"]').waitFor()
    assert.equal(
      await rows.first().locator('td').last().textContent(),
      (Math.max(...ranked.map((c) => c.overall)) / 20).toFixed(2),
    )
    await sort.click()
    await page.waitForURL(/boardDir=asc/)
    await page.reload()
    await page.locator('th[aria-sort="ascending"]').waitFor()
    const name = await rows.first().locator('strong').innerText()
    const search = page.getByRole('searchbox')
    await search.fill(name)
    assert.ok((await rows.count()) < ranked.length)
    await search.fill('no-player-matches-this')
    await page.getByRole('button', { name: 'Reset filters' }).click()
    await page.getByRole('combobox').selectOption({ index: 1 })
    assert.ok((await rows.count()) <= ranked.length)
    await page.locator('a.rb-player').first().click()
    await page.waitForURL(/players\//)
    await page.getByRole('link', { name: 'Ratings' }).click()
    await page.locator('.rb-podium').waitFor()
    await page.getByRole('link', { name: 'Lifetime Stats' }).click()
    await page.locator('.lifetime-grid').waitFor()
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await page.getByRole('link', { name: 'Ratings' }).click()
    await page.locator('.rb-podium').waitFor()
    assert.deepEqual(errors, [])
    console.log(
      width,
      'px:',
      ranked.length,
      'players, links, ranks, sort, reload and filters passed',
    )
    await page.close()
  }
} finally {
  await browser?.close()
  server?.httpServer.close()
}
