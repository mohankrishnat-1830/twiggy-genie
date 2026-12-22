// Independent browser contexts start with empty cookies and storage. This test
// never signs in to an existing account, places an order, or logs a credential.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const base = new URL(process.env.BASE_URL || 'http://127.0.0.1:8787')
const local = ['localhost', '127.0.0.1', '[::1]'].includes(base.hostname)
const proxy = !local && process.env.HTTPS_PROXY
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  proxy: proxy ? { server: proxy } : undefined,
})
const errors = []
async function visitor(width, height) {
  const context = await browser.newContext({ viewport: { width, height }, locale: 'en-IN' })
  assert.equal((await context.cookies()).length, 0)
  const page = await context.newPage()
  page.setDefaultTimeout(30000)
  page.on('pageerror', (e) => errors.push(e.name))
  const response = await page.goto(base.href)
  assert.equal(response.status(), 200)
  assert.equal(new URL(page.url()).origin, base.origin)
  await page.locator('.picks button').first().waitFor()
  assert.equal(await page.locator('#items').textContent(), '0')
  const artwork = await page.evaluate(async () => {
    const assets = ['/food.webp', '/mascots.webp']
    return Promise.all(assets.map(async url => {
      const image = new Image()
      image.src = url
      await image.decode()
      return image.naturalWidth > 0
    }))
  })
  assert.ok(artwork.every(Boolean))
  const cookie = (await context.cookies()).find((c) => c.name === 'twiggy')
  assert.ok(cookie?.httpOnly)
  if (!local) assert.ok(cookie.secure)
  return page
}
async function chat(page, message) {
  const input = page.getByRole('textbox', { name: 'Message Genie' })
  await input.fill(message)
  await page.getByRole('button', { name: 'Send message' }).click()
  await page.locator('.send:enabled').waitFor()
}
async function fits(page) {
  const overflow = await page
    .locator('body, #feed, #messages, .replybody, .recap, .option')
    .evaluateAll((nodes) =>
      nodes
        .filter((n) => n.clientWidth && n.scrollWidth > n.clientWidth + 1)
        .map((n) => n.className || n.id || n.tagName),
    )
  assert.deepEqual(overflow, [])
}
try {
  const desk = await visitor(1366, 850)
  await fits(desk)
  await chat(desk, 'Order the cheapest paneer')
  await desk.getByRole('button', { name: 'Yes, place order' }).waitFor()
  assert.equal(await desk.locator('#items').textContent(), '1')
  await desk.locator('.trace summary').click()
  const trace = await desk.locator('.trace section').innerText()
  for (const tool of ['search_restaurants', 'get_menu', 'add_to_cart', 'preview_order'])
    assert.ok(trace.includes(tool))
  await chat(desk, 'Make it two')
  await desk.locator('#messages > div:last-child .recap').waitFor()
  assert.equal(await desk.locator('#items').textContent(), '2')
  assert.ok(await desk.locator('.actions .primary').first().isDisabled())
  await chat(desk, 'Swap the paneer for something less spicy')
  await desk.locator('#messages > div:last-child .recap').waitFor()
  assert.equal(await desk.locator('#items').textContent(), '2')
  await fits(desk)
  await desk.getByRole('button', { name: 'Not now' }).last().click()
  await desk.locator('.send:enabled').waitFor()
  assert.equal(await desk.locator('.order').count(), 0)
  await desk.getByRole('button', { name: 'Connect an AI assistant' }).click()
  await desk.getByRole('button', { name: 'Test MCP connection' }).click()
  await desk.locator('#mcpcheck').filter({ hasText: '8 typed tools' }).waitFor()
  await desk.keyboard.press('Escape')
  console.log('Desktop guest, tool trace, quantity, swap, decline and MCP connection passed')

  const phone = await visitor(390, 844)
  assert.equal(await desk.locator('#items').textContent(), '2')
  await fits(phone)
  await chat(phone, 'Show options under ₹300')
  await phone.locator('.option').first().waitFor()
  await fits(phone)
  await phone.locator('.option').first().click()
  await phone.locator('.recap').waitFor()
  await fits(phone)
  await phone.getByRole('button', { name: 'View cart' }).click()
  await phone.locator('#basket .line').waitFor()
  assert.equal(await phone.locator('#items').textContent(), '1')
  console.log('Independent mobile guest, suggestions, preview and cart passed')
  if (local) {
    const compact = await visitor(320, 680)
    await fits(compact)
    await compact.getByRole('button', { name: 'Compare meals' }).click()
    await compact.locator('.option .reason').first().waitFor()
    await fits(compact)
    const ui = await visitor(390, 844)
    await ui.getByRole('button', { name: 'Compare meals' }).click()
    await ui.locator('.option .reason').first().waitFor()
    await fits(ui)
    await ui.locator('.option').first().click()
    await ui.locator('.recap .breakdown').waitFor()
    await ui.locator('.review-time').waitFor()
    await fits(ui)
    await ui.getByRole('button', { name: 'Not now' }).click()
    await ui.locator('.send:enabled').waitFor()
    await ui.getByRole('button', { name: 'Sign in' }).click()
    await ui.getByRole('button', { name: 'Create account' }).click()
    const account = { email: crypto.randomUUID() + '@example.test', password: crypto.randomUUID() }
    async function submit() {
      await ui.locator('#auth input[type=email]').fill(account.email)
      await ui.locator('#auth input[type=password]').fill(account.password)
      await ui.locator('#auth button').click()
      await ui.getByRole('button', { name: 'Account', exact: true }).waitFor()
    }
    await submit()
    assert.equal(await ui.locator('#items').textContent(), '0')
    await ui.getByRole('button', { name: 'Account', exact: true }).click()
    await ui.getByRole('button', { name: 'Sign out' }).click()
    await ui.getByRole('button', { name: 'Sign in' }).click()
    await submit()
    console.log('Local meal comparison, review details, account isolation, signup and login passed')
  }
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
