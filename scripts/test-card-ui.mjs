import { createServer } from 'vite'
import { chromium } from 'playwright-core'
import { testDb } from './card-test-db.mjs'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const out = 'reports/scorecards/'
fs.mkdirSync(out, { recursive: true })
const { db, run } = await testDb()
const vite = await createServer({ server: { host: '127.0.0.1', port: 5189 } })
await vite.listen()
const browser = await chromium.launch({ channel: 'msedge', headless: true })
try {
  const page = await browser.newPage({
    viewport: { width: 1040, height: 1060 },
    timezoneId: 'Asia/Kolkata',
  })
  await page.routeWebSocket('**/*', (socket) => socket.close())
  await page.route('**/rest/v1/master_players*', (route) => route.fulfill({ json: [] }))
  page.setDefaultTimeout(12000)
  page.on('pageerror', (e) => console.error(e.message))
  const url = vite.resolvedUrls.local[0]
  await page.route('**/rest/v1/rpc/*', async (route) => {
    const req = route.request(),
      f = new URL(req.url()).pathname.split('/').pop()
    const { op, p, n, fmt } = req.postDataJSON() || {}
    const data =
      f === 'scorecard_admin'
        ? (
            await db.query('select scorecard_admin($1,$2) data', [
              op || 'list',
              JSON.stringify(p || {}),
            ])
          ).rows[0].data
        : f === 'scorecards'
          ? (await db.query('select scorecards() data')).rows[0].data
          : (await db.query('select download_card($1,$2) data', [n, fmt])).rows[0].data
    await route.fulfill({ json: data, headers: { 'access-control-allow-origin': '*' } })
  })
  await page.route('**/fixture', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<body style="margin:0"><div id="root"></div><script type=module>
 import '/@vite/client';import RefreshRuntime from '/@react-refresh';RefreshRuntime.injectIntoGlobalHook(window);window.$RefreshReg$=()=>{};window.$RefreshSig$=()=>t=>t;window.__vite_plugin_react_preamble_installed__=true;
 const {default:{createRoot}}=await import('/node_modules/.vite/deps/react-dom_client.js')
 const {default:React}=await import('/node_modules/.vite/deps/react.js')
 const {default:Upload}=await import('/src/ratings/UploadReview.jsx')
 createRoot(document.getElementById('root')).render(React.createElement(Upload,{pool:[],auction:{}}))
 </script>`,
    }),
  )
  await page.goto(url + 'fixture')
  await page.getByText('Settings', { exact: true }).first().click()
  await page.getByText('Allow audience downloads').waitFor()
  assert.equal(await page.getByText('Day Organizer').count(), 0)
  await run('assign', {
    numbers: [17, 18, 19, 20, 21],
    date: '2026-12-14',
    title: 'Sample fixtures',
  })
  await run('assign', { numbers: [22, 23], date: '2026-12-15' })
  await page.setViewportSize({ width: 380, height: 844 })
  await page.goto(url + 'matches')
  await page.locator('.day-link').first().waitFor()
  assert.equal(await page.locator('.day-link').count(), 2)
  assert.equal(await page.locator('.sc-tile').count(), 0)
  assert.equal(await page.getByText(/Undated|CSV/).count(), 0)
  const width = async () =>
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= 380))
  await width()
  await page.screenshot({ path: out + 'matches.png' })
  await page.locator('.day-link').last().click()
  await page.locator('.sc-tile').first().waitFor()
  assert.equal(await page.locator('.sc-tile').count(), 5)
  await width()
  await page.getByText('All match days').click()
  await page.getByLabel('Search matches').fill('Match 19')
  await page.locator('.sc-tile').first().click()
  await page.locator('.sc h2').first().waitFor()
  await width()
  await page.screenshot({ path: out + 'scorecard.png', fullPage: true })
  await page.getByText('Download ↓').click()
  await page.screenshot({ path: out + 'menu.png' })
  for (const fmt of ['PDF', 'Excel', 'PNG']) {
    if (fmt !== 'PDF') await page.getByText('Download ↓').click()
    const downloaded = page.waitForEvent('download')
    await page.getByText(fmt, { exact: true }).click()
    const file = await downloaded
    await file.saveAs(out + file.suggestedFilename())
  }
  await page.emulateMedia({ media: 'print' })
  await page.pdf({ path: out + 'print.pdf', format: 'A4' })
  await page.emulateMedia({ media: 'screen' })
  await page.getByText('Next ', { exact: false }).click()
  await page.waitForURL('**/matches/20')
  await page.goto(url + 'matches/21')
  await page.getByText('Next ', { exact: false }).click()
  await page.waitForURL('**/matches/22')
  await run('settings', { allow: false, formats: ['PDF'] })
  await db.exec("set test.admin='false'")
  await page.reload()
  await page.locator('.sc h2').first().waitFor()
  assert.equal(await page.locator('.sc-download').count(), 0)
  await db.exec("reset role; set test.admin='true'")
  await db.exec(
    "insert into matches(source_key,card,match_day_id) select 'virtual-'||g,card,match_day_id from matches cross join generate_series(1,110) g where match_number=19",
  )
  await page.goto(url + 'matches?day=2026-12-14')
  await page.locator('.sc-tile').first().waitFor()
  assert.ok((await page.locator('.sc-tile').count()) < 100)
  await page.evaluate(() => {
    window.scrollTo(0, document.documentElement.scrollHeight)
  })
  await page.locator('a[href="/matches/149"]').waitFor()
  await width()
  console.log('Admin settings, date index, mobile list, details and downloads passed.')
} finally {
  await browser.close()
  await vite.close()
  await db.close()
}
