const { chromium } = require('playwright-core')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const snapshot = JSON.parse(fs.readFileSync('public/lifetime-stats.json'))
const url = 'https://auction-azure-alpha.vercel.app'
async function check() {
  const browser = await chromium.launch({ channel: 'msedge', headless: true })
  try {
    const page = await browser.newPage({ viewport: { width: 380, height: 844 } })
    page.setDefaultTimeout(15000)
    page.on('pageerror', (err) => console.error(err.message))
    const report = page.waitForResponse((r) => r.url().includes('/rpc/get_lifetime_stats'))
    await page.goto(url + '/stats')
    const data = await (await report).json()
    assert.deepEqual(data.players, snapshot.players)
    assert.deepEqual(data.scorecards, snapshot.scorecards)
    assert.equal(data.publication.status, 'published')
    for (const card of data.publication.cards)
      assert.deepEqual(Object.keys(card).sort(), ['ar','bat','bowl','field','id','name','overall','tags'])
    await page
      .locator('.ls-meta b')
      .filter({ hasText: String(data.matchesCounted) })
      .waitFor()
    for (const [tab, key] of [
      ['batting', 'runs'],
      ['bowling', 'wickets'],
      ['fielding', 'contributions'],
    ]) {
      const title = tab[0].toUpperCase() + tab.slice(1)
      await page.goto(
        url + '/stats?tab=' + tab + '&' + tab + 'Sort=' + key + '&' + tab + 'Dir=desc',
      )
      await page.locator('tbody .ls-name-btn').first().waitFor()
      const first = await page.locator('tbody .ls-name-btn').first().textContent()
      assert.equal(
        first,
        snapshot.players.slice().sort((a, b) => b[tab][key] - a[tab][key])[0].name,
      )
      await page.locator('.ls-table-wrap').evaluate((n) => {
        n.scrollLeft = n.getAttribute('aria-label').includes('fielding') ? n.scrollWidth : 0
        window.scrollBy(0, n.getBoundingClientRect().top - 220)
      })
      await page.waitForTimeout(300)
      await page.screenshot({ path: 'reports/scoresheets.' + title + '.png' })
      console.log(title, first)
    }
    for (const id of process.argv.slice(2)) {
      const p = snapshot.players.find((x) => x.id === id)
      await page.goto(url + '/players/' + id)
      await page.getByRole('heading', { name: p.name, exact: true }).waitFor()
      const tiles = await page.locator('.player-tiles strong').allTextContents()
      assert.deepEqual(
        tiles,
        [
          p.matches,
          p.batting.runs,
          p.bowling.wickets,
          p.fielding.catches,
          p.batting.highestLabel,
          p.bowling.bestFigures,
        ].map(String),
      )
      console.log(p.name, tiles)
      await page.waitForTimeout(400)
      await page.screenshot({ path: 'reports/scoresheets.' + id + '.png' })
    }
    const legacy = await page.request.get(url + '/lifetime-stats.json')
    assert.ok(!legacy.headers()['content-type']?.includes('application/json'))
    console.log('Live data and mobile routes verified')
  } finally {
    await browser.close()
  }
}
check().catch((e) => {
  console.error(e.message.slice(0, 360))
  process.exitCode = 1
})
