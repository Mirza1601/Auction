// Exercise the production auth guard with a local Auth fixture. No external requests.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { build } from 'vite'
const { chromium } = createRequire(import.meta.url)('playwright-core')
const site = 'https://auction.invalid'
const auth = 'https://auth.invalid'
const { output } = await build({
  build: { write: false },
  define: {
    'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(auth),
    'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify('test-only')
  }
})
const browser = await chromium.launch({ channel: 'msedge', headless: true })
try {
  const page = await browser.newPage()
  page.setDefaultTimeout(6000)
  const user = { id: crypto.randomUUID(), email: 'test@example.invalid', app_metadata: {} }
  let verified = 0
  let reads = 0
  await page.routeWebSocket('**/*', socket => socket.close())
  await page.route('**/*', async route => {
    const request = route.request()
    const { origin, pathname } = new URL(request.url())
    if (origin === site) {
      const item = output.find(asset => '/' + asset.fileName === pathname) || output.find(asset => asset.fileName === 'index.html')
      const contentType = item.fileName.endsWith('.html') ? 'text/html' : item.fileName.endsWith('.css') ? 'text/css' : 'application/javascript'
      return route.fulfill({ contentType, body: item.code || item.source })
    }
    if (origin !== auth) return route.abort()
    if (pathname === '/auth/v1/token') return route.fulfill({ json: {
      user, access_token: 'test-session', refresh_token: 'test-refresh', token_type: 'bearer', expires_in: 3600
    } })
    if (pathname === '/auth/v1/user') {
      verified++
      return route.fulfill({ json: user })
    }
    if (pathname === '/auth/v1/logout') return route.fulfill({ status: 204 })
    if (pathname === '/rest/v1/auction_state' && request.method() === 'GET') {
      reads++
      return route.fulfill({ json: { auction_status: 'upcoming', state_json: {} } })
    }
    return route.abort()
  })
  await page.addInitScript(() => localStorage.setItem('auction_nexus_admin_session', JSON.stringify({role:'admin'})))
  await page.goto(site + '/admin/dashboard')
  await page.waitForURL(site + '/admin/login')
  await page.locator('input[type=email]').fill(user.email)
  await page.locator('input[type=password]').fill(crypto.randomUUID())
  const signIn = page.getByRole('button',{ name:'SIGN IN AS ADMIN' })
  await signIn.click()
  await page.getByText(/does not have auction admin access/).waitFor()
  assert.equal(reads, 0)
  user.app_metadata.ratings_admin = true
  await signIn.click()
  await page.getByRole('button',{ name:'Captain Setup' }).waitFor()
  assert.ok(verified && reads)
  await page.getByRole('button',{ name:'LOGOUT' }).click()
  await page.waitForURL(site + '/admin/login')
  console.log('Verified signed-out redirect, account permission check, dashboard navigation and sign-out.')
} finally {
  await browser.close()
}