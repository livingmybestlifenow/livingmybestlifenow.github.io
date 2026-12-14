// Browser check for RoutineJot. Needs playwright-core and Chrome.
import { createRequire } from 'node:module'
import { spawn } from 'node:child_process'
import { mkdir, writeFile, readFile, copyFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const { chromium, devices } = require('playwright-core')

const PORT = 8797
const ORIGIN = `http://127.0.0.1:${PORT}`
const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const SHOTS = '/tmp/routinejot-shots'
const ARTIFACTS = '/opt/cursor/artifacts'

function assert(condition, message) {
  if (!condition) throw new Error(message)
}

const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], {
  cwd: REPO,
  stdio: ['ignore', 'pipe', 'pipe'],
})

async function waitForServer() {
  for (let i = 0; i < 40; i += 1) {
    try {
      const res = await fetch(`${ORIGIN}/routinejot/`)
      if (res.ok) return
    } catch {
      /* not up yet */
    }
    await new Promise((resolve) => setTimeout(resolve, 150))
  }
  throw new Error('Static server did not start')
}

const browser = await chromium.launch({
  executablePath: '/usr/local/bin/google-chrome',
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
})

const hosts = new Set()
try {
  await waitForServer()
  await mkdir(SHOTS, { recursive: true })
  await mkdir(ARTIFACTS, { recursive: true })
  const manifest = await (await fetch(`${ORIGIN}/routinejot/manifest.webmanifest`)).json()
  assert(manifest.name === 'RoutineJot', `manifest name ${manifest.name}`)
  assert(manifest.short_name === 'RoutineJot', manifest.short_name)
  assert(manifest.start_url === '/routinejot/', manifest.start_url)
  assert(manifest.scope === '/routinejot/', manifest.scope)
  assert(manifest.id === '/routinejot/', manifest.id)
  assert(manifest.display === 'standalone', manifest.display)
  assert(manifest.icons.some((icon) => icon.purpose === 'maskable'), 'missing maskable icon')
  for (const icon of manifest.icons) {
    const response = await fetch(new URL(icon.src, ORIGIN))
    assert(response.ok, `icon ${icon.src} ${response.status}`)
  }

  const context = await browser.newContext({
    ...devices['Pixel 7'],
    locale: 'en-US',
    serviceWorkers: 'allow',
    acceptDownloads: true,
  })
  const page = await context.newPage()
  page.on('request', (request) => {
    try {
      hosts.add(new URL(request.url()).hostname)
    } catch {
      /* ignore */
    }
  })
  const pageErrors = []
  page.on('pageerror', (error) => {
    pageErrors.push(error.message)
    console.error('PAGEERROR', error.message)
  })

  await page.goto(`${ORIGIN}/routinejot/`, { waitUntil: 'domcontentloaded' })
  await page.getByTestId('app-ready').waitFor({ timeout: 15000 })
  await page.getByRole('heading', { name: 'Life pillars' }).waitFor()
  for (const name of ['Spiritual', 'Mind', 'Family', 'Health', 'Social', 'Finances']) {
    await page.getByLabel(`Rename ${name}`).waitFor()
  }
  await page.getByLabel('Rename Social').fill('Friends')
  await page.getByLabel('Rename Social').blur()
  await page.getByLabel('Rename Friends').waitFor()
  await page.getByTestId('add-pillar-name').fill('Work')
  await page.getByTestId('add-pillar').click()
  await page.getByLabel('Rename Work').waitFor()
  await page.getByRole('button', { name: 'Delete Work' }).click()
  await page.getByLabel('Rename Work').waitFor({ state: 'detached' })
  await page.screenshot({ path: path.join(SHOTS, 'onboarding.png'), fullPage: true })
  await page.getByTestId('onboard-next').click()
  await page.getByTestId('onboard-pillar').selectOption({ label: 'Health' })
  await page.getByTestId('onboard-value').fill('Care for the body')
  await page.getByTestId('onboard-goal').fill('Walk most days')
  await page.getByTestId('onboard-save').click()
  await page.getByTestId('template-morning').click()
  await page.getByRole('heading', { name: 'Morning' }).waitFor()
  await page.getByText('Make the bed', { exact: true }).waitFor()
  await page.getByText('Straighten the blanket and the pillow.').waitFor()
  await page.getByText('After I make the bed, I will sit for a quiet minute').waitFor()

  await page.getByRole('button', { name: 'Mark Make the bed done' }).click()
  await page.getByRole('button', { name: 'Mark Make the bed not done' }).waitFor()

  await page.getByTestId('task-title').fill('Call the shop')
  await page.getByTestId('task-add').click()
  await page.getByText('Call the shop', { exact: true }).waitFor()
  await page.getByTestId('task-title').fill('File papers')
  await page.getByTestId('task-add').click()
  await page.getByText('File papers', { exact: true }).waitFor()
  await page.getByTestId('task-priority').selectOption('B')
  await page.getByTestId('task-title').fill('Water plants')
  await page.getByTestId('task-add').click()
  await page.getByText('Water plants', { exact: true }).waitFor()
  await page.getByText('A1', { exact: true }).waitFor()
  await page.getByText('A2', { exact: true }).waitFor()
  await page.getByText('B1', { exact: true }).waitFor()

  const today = await page.getByTestId('today-date').getAttribute('data-date')
  const tomorrow = await page.evaluate((iso) => {
    const [year, month, day] = iso.split('-').map(Number)
    const date = new Date(year, month - 1, day + 1)
    const pad = (value) => String(value).padStart(2, '0')
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
  }, today)
  await page.getByRole('button', { name: 'Forward Call the shop' }).click()
  await page.getByTestId('forward-date').fill(tomorrow)
  await page.getByTestId('forward-confirm').click()
  await page.getByText('Call the shop').waitFor({ state: 'detached' })
  await page.getByText('File papers').waitFor()
  await page.screenshot({ path: path.join(SHOTS, 'today.png'), fullPage: true })

  await page.getByTestId('day-next').click()
  await page.getByText('Call the shop').waitFor()
  await page.getByText(/Forwarded from/).waitFor()
  await page.getByTestId('day-prev').click()
  await page.getByText('File papers').waitFor()

  await page.getByTestId('daily-notes').fill('Market on the way home')
  await page.getByTestId('daily-notes').blur()
  await page.waitForTimeout(400)

  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.getByTestId('app-ready').waitFor()
  assert(await page.evaluate(() => navigator.serviceWorker.controller != null), 'service worker is not controlling the page')
  const swText = await (await fetch(`${ORIGIN}/routinejot/sw.js`)).text()
  assert(swText.includes('sw-update.js'), 'service worker does not import the update script')
  assert(swText.includes('/routinejot/'), 'service worker missing scope hint')
  await expectValue(page.getByTestId('daily-notes'), 'Market on the way home')
  await page.getByText('File papers').waitFor()

  await context.setOffline(true)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.getByTestId('app-ready').waitFor({ timeout: 15000 })
  await page.getByText('Make the bed', { exact: true }).waitFor()
  await page.getByTestId('daily-notes').fill('Market on the way home. Offline note.')
  await page.getByTestId('daily-notes').blur()
  await page.waitForTimeout(400)
  await context.setOffline(false)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.getByTestId('app-ready').waitFor()
  await expectValue(page.getByTestId('daily-notes'), 'Market on the way home. Offline note.')

  await page.getByTestId('open-master').click()
  await page.getByRole('heading', { name: 'Master list' }).waitFor()
  await page.getByTestId('master-title').fill('Someday project')
  await page.getByTestId('master-add').click()
  await page.getByText('Someday project').waitFor()
  await page.screenshot({ path: path.join(SHOTS, 'master.png'), fullPage: true })
  await page.getByRole('button', { name: 'Schedule Someday project' }).click()
  await page.getByTestId('forward-date').fill(today)
  await page.getByTestId('forward-confirm').click()
  await page.getByText('Someday project').waitFor({ state: 'detached' })
  await page.getByTestId('screen-back').click()
  await page.getByText('Someday project').waitFor()

  await page.getByRole('button', { name: 'Write an identity line' }).click()
  await page.getByTestId('identity-pillar').selectOption({ label: 'Health' })
  await page.getByTestId('identity-text').fill('makes the bed before the day starts')
  await page.getByTestId('identity-add').click()
  await page.getByText('I am the kind of person who makes the bed before the day starts').waitFor()
  await page.screenshot({ path: path.join(SHOTS, 'identity.png'), fullPage: true })
  await page.getByTestId('screen-back').click()
  await page.getByTestId('identity-line').waitFor()

  await page.getByTestId('tab-routines').click()
  await page.getByRole('button', { name: /Morning/ }).click()
  await page.getByTestId('routine-name').waitFor()
  await page.getByTestId('add-step').click()
  await page.getByLabel('Step 4 name', { exact: true }).fill('Open the curtains')
  await page.getByTestId('step-chain-3').click()
  const chained = await page.getByLabel('Cue for step 4', { exact: true }).inputValue()
  assert(chained.startsWith('After I '), chained)
  await page.screenshot({ path: path.join(SHOTS, 'routine.png'), fullPage: true })
  await page.getByTestId('routine-save').click()
  await page.getByRole('heading', { name: 'Routines' }).waitFor()
  await page.getByText('4 steps').waitFor()

  await page.getByTestId('add-routine').click()
  await page.getByTestId('routine-name').fill('Midday')
  await page.getByTestId('add-step').click()
  await page.getByLabel('Step 1 name', { exact: true }).fill('Stretch')
  await page.getByTestId('routine-save').click()
  await page.getByText('Midday').waitFor()
  await page.getByTestId('add-routine').click()
  await page.getByTestId('routine-name').fill('Night')
  await page.getByTestId('add-step').click()
  await page.getByLabel('Step 1 name', { exact: true }).fill('Read a page')
  await page.getByTestId('routine-save').click()
  await page.getByText('Night').waitFor()
  await expectDisabled(page.getByTestId('add-routine'))
  await page.getByTestId('limit-message').waitFor()

  await page.getByRole('button', { name: /Morning/ }).click()
  let stepNo = 4
  for (const label of ['Drink water', 'Look outside', 'Note one thing', 'One extra']) {
    await page.getByTestId('add-step').click()
    stepNo += 1
    await page.getByLabel(`Step ${stepNo} name`, { exact: true }).fill(label)
    await page.getByRole('checkbox', { name: 'Track as a habit' }).last().click()
    if (label !== 'One extra') {
      assert(await page.getByRole('checkbox', { name: 'Track as a habit' }).last().isChecked(), `${label} was not tracked`)
    }
  }
  await page.getByTestId('limit-message').waitFor()
  const lastTracked = page.getByRole('checkbox', { name: 'Track as a habit' }).last()
  assert((await lastTracked.isChecked()) === false, 'the sixth habit was tracked')
  await page.getByTestId('routine-save').click()
  await page.getByRole('heading', { name: 'Routines' }).waitFor()

  await page.getByTestId('tab-plan').click()
  await expectValue(page.getByTestId('value-Health'), 'Care for the body')
  await page.getByText('Walk most days').waitFor()
  await page.getByTestId('week-locked').waitFor()
  await page.screenshot({ path: path.join(SHOTS, 'plan.png'), fullPage: true })

  await page.getByTestId('tab-progress').click()
  await page.getByText('Done 1 of the last 1 days').waitFor()
  await page.screenshot({ path: path.join(SHOTS, 'progress.png'), fullPage: true })

  await page.getByTestId('tab-more').click()
  const csvDownload = page.waitForEvent('download')
  await page.getByTestId('export-csv').click()
  const csvFile = await csvDownload
  const csvPath = path.join(SHOTS, 'tasks.csv')
  await csvFile.saveAs(csvPath)
  const csvBody = await readFile(csvPath, 'utf8')
  assert(csvBody.includes('Call the shop'), 'csv missing task')
  assert(csvBody.includes('Morning'), 'csv missing routine')
  assert(csvBody.includes('completion'), 'csv missing completion')

  const backupDownload = page.waitForEvent('download')
  await page.getByTestId('export-backup').click()
  const backupFile = await backupDownload
  assert(backupFile.suggestedFilename().endsWith('.json'), backupFile.suggestedFilename())
  const backupPath = path.join(SHOTS, 'backup.json')
  await backupFile.saveAs(backupPath)
  const backup = JSON.parse(await readFile(backupPath, 'utf8'))
  assert(backup.kind === 'routinejot-backup', backup.kind)
  assert(backup.tasks.some((item) => item.title === 'Call the shop'), 'backup missing task')

  await page.getByTestId('tab-today').click()
  await page.getByTestId('task-title').fill('Temporary errand')
  await page.getByTestId('task-add').click()
  await page.getByText('Temporary errand').waitFor()
  await page.getByTestId('tab-more').click()
  await page.getByTestId('restore-file').setInputFiles(backupPath)
  await page.getByText('Backup restored on this device.').waitFor()
  await page.getByTestId('tab-today').click()
  await page.getByText('Temporary errand').waitFor({ state: 'detached' })
  await page.getByText('File papers').waitFor()

  const badPath = path.join(SHOTS, 'bad.json')
  await writeFile(badPath, '{"hello":1}')
  await page.getByTestId('tab-more').click()
  await page.getByTestId('restore-file').setInputFiles(badPath)
  await page.getByText('That file is not a RoutineJot backup.').waitFor()

  assert((await page.getByText('Calendar file for routine reminders').count()) === 0, 'calendar file is still listed as Pro')
  assert((await page.getByText('The calendar file is part of Pro.').count()) === 0, 'calendar file still has an upsell')
  const icsDownload = page.waitForEvent('download')
  await page.getByTestId('export-ics').click()
  const icsFile = await icsDownload
  const icsPath = path.join(SHOTS, 'routines.ics')
  await icsFile.saveAs(icsPath)
  const ics = await readFile(icsPath, 'utf8')
  assert(ics.includes('BEGIN:VALARM'), 'ics missing alarm')
  assert(ics.includes('RRULE:'), 'ics missing recurrence')
  assert(ics.includes('SUMMARY:Morning'), 'ics missing routine')

  await page.getByTestId('pro-toggle').click()
  await page.getByText('On for this test').waitFor()
  await page.getByTestId('theme-toggle').click()
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark')
  await page.screenshot({ path: path.join(SHOTS, 'more.png'), fullPage: true })

  await page.getByTestId('tab-plan').click()
  await page.getByTestId('week-open').waitFor()
  await page.getByTestId('focus-Health').fill('A short walk')
  await page.getByTestId('focus-Health').blur()
  await page.getByText('File papers').waitFor()

  await page.getByTestId('tab-progress').click()
  await page.getByTestId('review-went-well').fill('The morning routine got a first check.')
  await page.getByTestId('review-went-well').blur()

  await page.getByTestId('tab-today').click()
  await page.getByTestId('step-timer').first().click()
  await page.getByTestId('step-timer-stop').waitFor()

  await page.setViewportSize({ width: 1280, height: 900 })
  await page.getByRole('navigation', { name: 'Primary' }).waitFor()
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.screenshot({ path: path.join(SHOTS, 'desktop.png') })
  await page.setViewportSize(devices['Pixel 7'].viewport)

  await page.getByTestId('tab-more').click()
  await page.getByTestId('open-about').click()
  await page.getByRole('heading', { name: 'About' }).waitFor()
  await page.getByText('cannot reliably').waitFor()
  const body = await page.locator('body').innerText()
  for (const banned of ['Atomic Habits', 'FranklinCovey', 'Franklin Planner', 'Franklin']) {
    assert(!body.includes(banned), `page contains ${banned}`)
  }
  await page.getByTestId('screen-back').click()
  await page.getByTestId('wipe').click()
  await page.getByTestId('wipe-text').fill('delete')
  await page.getByTestId('wipe-confirm').click()
  await page.getByRole('heading', { name: 'Life pillars' }).waitFor()

  assert(!pageErrors.length, pageErrors.join('\n'))
  const outside = [...hosts].filter((host) => host && host !== '127.0.0.1' && host !== 'localhost')
  assert(outside.length === 0, `unexpected hosts ${outside.join(',')}`)

  for (const name of ['onboarding.png', 'today.png', 'routine.png', 'plan.png', 'progress.png', 'more.png', 'identity.png', 'master.png', 'desktop.png']) {
    await copyFile(path.join(SHOTS, name), path.join(ARTIFACTS, `routinejot-${name}`))
  }
  console.log('routinejot flow ok')
} finally {
  await browser.close()
  server.kill()
}

async function expectDisabled(locator) {
  await locator.waitFor()
  assert(await locator.isDisabled(), 'expected the control to be disabled')
}

async function expectValue(locator, value) {
  await locator.waitFor()
  const current = await locator.inputValue()
  assert(current === value, `expected ${JSON.stringify(value)} but got ${JSON.stringify(current)}`)
}
