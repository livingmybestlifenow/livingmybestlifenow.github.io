// Changes survive a closed page, a wiped database, and an offline reload.
import { createRequire } from 'node:module'
import { spawn } from 'node:child_process'

const require = createRequire(import.meta.url)
const { chromium, devices } = require('playwright-core')

const PORT = 8794
const ORIGIN = `http://127.0.0.1:${PORT}`

function assert(condition, message) {
  if (!condition) throw new Error(message)
}

const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], {
  cwd: new URL('../..', import.meta.url),
  stdio: 'ignore',
})

async function waitUp() {
  for (let i = 0; i < 40; i += 1) {
    try {
      if ((await fetch(`${ORIGIN}/routinejot/`)).ok) return
    } catch {
      /* starting */
    }
    await new Promise((resolve) => setTimeout(resolve, 150))
  }
  throw new Error('server did not start')
}

const browser = await chromium.launch({
  executablePath: '/usr/local/bin/google-chrome',
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
})

try {
  await waitUp()
  const context = await browser.newContext({ ...devices['Pixel 7'], locale: 'en-US', serviceWorkers: 'allow' })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto(`${ORIGIN}/routinejot/`, { waitUntil: 'domcontentloaded' })
  await page.getByTestId('app-ready').waitFor({ timeout: 15000 })
  await page.getByTestId('onboard-next').click()
  await page.getByRole('heading', { name: 'One value or goal' }).waitFor()
  await page.getByTestId('onboard-goal').fill('Walk most days')
  await page.getByTestId('onboard-value').fill('Care for the body')
  await page.close()

  const again = await context.newPage()
  again.on('pageerror', (error) => errors.push(error.message))
  await again.goto(`${ORIGIN}/routinejot/`, { waitUntil: 'domcontentloaded' })
  await again.getByRole('heading', { name: 'One value or goal' }).waitFor({ timeout: 15000 })
  assert((await again.getByTestId('onboard-goal').inputValue()) === 'Walk most days', 'goal draft was forgotten')
  assert((await again.getByTestId('onboard-value').inputValue()) === 'Care for the body', 'value draft was forgotten')
  await again.getByTestId('onboard-save').click()
  await again.getByTestId('template-morning').click()
  await again.getByRole('heading', { name: 'Morning' }).waitFor()
  await again.getByTestId('task-title').fill('Call the shop')
  await again.getByTestId('task-add').click()
  await again.getByText('Call the shop', { exact: true }).waitFor()
  await again.getByTestId('daily-notes').fill('Market on the way home')
  await again.evaluate(() => {
    document.dispatchEvent(new Event('visibilitychange'))
    window.dispatchEvent(new Event('pagehide'))
  })
  await again.close()

  const reopened = await context.newPage()
  reopened.on('pageerror', (error) => errors.push(error.message))
  await reopened.goto(`${ORIGIN}/routinejot/`, { waitUntil: 'domcontentloaded' })
  await reopened.getByText('Call the shop', { exact: true }).waitFor({ timeout: 15000 })
  await reopened.getByTestId('tab-plan').click()
  await reopened.getByText('Walk most days').waitFor()
  await reopened.getByTestId('tab-today').click()
  assert((await reopened.getByTestId('daily-notes').inputValue()) === 'Market on the way home', 'note was forgotten')

  await reopened.evaluate(async () => {
    await new Promise((resolve, reject) => {
      const request = indexedDB.deleteDatabase('routinejot')
      request.onsuccess = () => resolve(undefined)
      request.onerror = () => reject(request.error)
      request.onblocked = () => resolve(undefined)
    })
  })
  await reopened.reload({ waitUntil: 'domcontentloaded' })
  await reopened.getByText('Call the shop', { exact: true }).waitFor({ timeout: 15000 })

  await context.setOffline(true)
  await reopened.reload({ waitUntil: 'domcontentloaded' })
  await reopened.getByText('Call the shop', { exact: true }).waitFor({ timeout: 15000 })
  assert((await reopened.getByTestId('daily-notes').inputValue()) === 'Market on the way home', 'offline note was forgotten')

  await context.setOffline(false)
  await reopened.getByRole('button', { name: /Make the bed/ }).click()
  await reopened.getByRole('button', { name: 'Mark Make the bed not done' }).waitFor()
  await reopened.getByTestId('tab-plan').click()
  await reopened.getByRole('heading', { name: 'Plan' }).waitFor()
  await reopened.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' })
    document.dispatchEvent(new Event('visibilitychange'))
    window.dispatchEvent(new Event('pagehide'))
  })
  await reopened.waitForTimeout(400)
  await reopened.close()

  const onPlan = await context.newPage()
  onPlan.on('pageerror', (error) => errors.push(error.message))
  await onPlan.goto(`${ORIGIN}/routinejot/`, { waitUntil: 'domcontentloaded' })
  await onPlan.getByRole('heading', { name: 'Plan' }).waitFor({ timeout: 15000 })
  await onPlan.getByTestId('tab-routines').click()
  await onPlan.getByRole('button', { name: /^Morning/ }).click()
  await onPlan.getByRole('heading', { name: 'Edit routine' }).waitFor()
  await onPlan.getByTestId('routine-name').fill('Morning stretch')
  await onPlan.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' })
    document.dispatchEvent(new Event('visibilitychange'))
    window.dispatchEvent(new Event('pagehide'))
  })
  await onPlan.waitForTimeout(300)
  await onPlan.close()

  const editing = await context.newPage()
  editing.on('pageerror', (error) => errors.push(error.message))
  await editing.goto(`${ORIGIN}/routinejot/`, { waitUntil: 'domcontentloaded' })
  await editing.getByRole('heading', { name: 'Edit routine' }).waitFor({ timeout: 15000 })
  assert((await editing.getByTestId('routine-name').inputValue()) === 'Morning stretch', 'routine draft was forgotten')
  await editing.getByTestId('screen-back').click()
  await editing.getByRole('heading', { name: 'Routines' }).waitFor()
  await editing.getByTestId('tab-today').click()
  assert((await editing.getByRole('button', { name: /Make the bed/ }).getAttribute('aria-pressed')) === 'true', 'step check was forgotten')
  assert(errors.length === 0, errors.join('\n'))
  console.log('remember check ok')
} finally {
  await browser.close()
  server.kill()
}
