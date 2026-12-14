// Browser check for IntentJot. Needs playwright-core and Chrome.
import { createRequire } from 'node:module'
import { spawn } from 'node:child_process'
import { mkdir, writeFile, copyFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const { chromium, devices } = require('playwright-core')

const PORT = 8796
const ORIGIN = `http://127.0.0.1:${PORT}`
const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const SHOTS = '/tmp/intentjot-shots'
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
      const res = await fetch(`${ORIGIN}/intentjot/`)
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
  args: [
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--use-fake-device-for-media-stream',
    '--use-fake-ui-for-media-stream',
    '--autoplay-policy=no-user-gesture-required',
  ],
})

const hosts = new Set()
try {
  await waitForServer()
  await mkdir(SHOTS, { recursive: true })
  await mkdir(ARTIFACTS, { recursive: true })
  const manifest = await (await fetch(`${ORIGIN}/intentjot/manifest.webmanifest`)).json()
  assert(manifest.name === 'IntentJot', `manifest name ${manifest.name}`)
  assert(manifest.short_name === 'IntentJot', manifest.short_name)
  assert(manifest.start_url === '/intentjot/', manifest.start_url)
  assert(manifest.scope === '/intentjot/', manifest.scope)
  assert(manifest.id === '/intentjot/', manifest.id)
  assert(manifest.display === 'standalone', manifest.display)
  assert(manifest.icons.some((icon) => icon.purpose === 'maskable'), 'missing maskable icon')

  const context = await browser.newContext({
    ...devices['Pixel 7'],
    locale: 'en-US',
    serviceWorkers: 'allow',
    acceptDownloads: true,
  })
  await context.grantPermissions(['microphone'])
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

  await page.goto(`${ORIGIN}/intentjot/`, { waitUntil: 'domcontentloaded' })
  await page.getByTestId('app-ready').waitFor({ timeout: 15000 })
  await page.getByTestId('disclaimer').waitFor()
  await page.getByText('IntentJot is a personal growth tool, not medical or mental-health treatment.').first().waitFor()
  await page.screenshot({ path: path.join(SHOTS, 'today.png'), fullPage: true })

  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.getByTestId('app-ready').waitFor()
  assert(await page.evaluate(() => navigator.serviceWorker.controller != null), 'service worker is not controlling the page')
  const swText = await (await fetch(`${ORIGIN}/intentjot/sw.js`)).text()
  assert(swText.includes('sw-update.js'), 'service worker does not import the update script')
  assert(swText.includes("scope") || swText.includes('/intentjot/'), 'service worker missing scope hint')

  await page.getByTestId('tab-words').click()
  for (const name of ['Spiritual', 'Mind', 'Family', 'Health', 'Social', 'Finances']) {
    await page.getByLabel(`Rename ${name}`).waitFor()
  }
  await page.getByTestId('add-statement-Spiritual').click()
  const editor = page.getByTestId('statement-text')
  await editor.waitFor()
  assert((await editor.inputValue()).startsWith('It is my intention to'), 'new statement is not prefilled')
  await editor.fill('It is my intention to notice one good thing')
  await page.getByTestId('voice-builtin').check()
  await page.screenshot({ path: path.join(SHOTS, 'statement.png'), fullPage: true })
  await page.getByTestId('save-statement').click()
  await page.getByText('It is my intention to notice one good thing').waitFor()

  await page.getByText('It is my intention to notice one good thing').click()
  await editor.waitFor()
  await editor.fill('It is my intention to notice one quiet thing')
  await page.getByTestId('save-statement').click()
  await page.getByText('It is my intention to notice one quiet thing').click()
  await page.getByTestId('version-history').click()
  await page.getByText('It is my intention to notice one good thing').waitFor()
  await page.getByRole('button', { name: 'Back' }).click()

  await page.getByTestId('add-statement-Spiritual').click()
  await editor.fill('It is my intention to take a short walk')
  await page.getByTestId('voice-builtin').check()
  await page.getByTestId('save-statement').click()
  await page.getByTestId('add-statement-Spiritual').click()
  await editor.fill('It is my intention to drink water')
  await page.getByTestId('voice-builtin').check()
  await page.getByTestId('save-statement').click()
  await expectDisabled(page.getByTestId('add-statement-Spiritual'))
  await page.screenshot({ path: path.join(SHOTS, 'words.png'), fullPage: true })

  await page.getByTestId('tab-listen').click()
  await page.getByTestId('pause-short').click()
  await page.getByTestId('music-hearth').click()
  assert((await page.getByTestId('export-wav').count()) === 0, 'WAV export was available on Free')
  await page.getByText('coming soon').first().waitFor()
  await page.screenshot({ path: path.join(SHOTS, 'listen.png'), fullPage: true })
  await page.getByTestId('render-session').click()
  const audio = page.getByTestId('session-audio')
  await page.waitForFunction(() => {
    const element = document.querySelector('[data-testid="session-audio"]')
    return element instanceof HTMLAudioElement && element.loop === false && Number.isFinite(element.duration) && element.duration > 5
  }, null, { timeout: 20000 })
  const duration = await audio.evaluate((element) => element.duration)
  assert(duration > 5, `session duration ${duration}`)
  await page.screenshot({ path: path.join(SHOTS, 'playing.png') })

  await page.getByTestId('tab-more').click()
  await page.getByTestId('pro-toggle').click()
  await page.getByText('On for this test').waitFor()
  await page.getByText('$2.99/mo').waitFor()
  await page.getByText('$24.99/yr').waitFor()
  await page.screenshot({ path: path.join(SHOTS, 'more.png'), fullPage: true })

  await page.getByTestId('tab-words').click()
  assert(await page.getByTestId('add-statement-Spiritual').isEnabled(), 'Pro did not lift the statement cap')
  await page.getByText('It is my intention to take a short walk').click()
  await page.getByTestId('record-voice').click()
  await page.waitForTimeout(1200)
  await page.getByTestId('stop-recording').click()
  await page.getByText('Recording saved on this device.').waitFor({ timeout: 10000 })
  await page.getByTestId('save-statement').click()

  await page.getByTestId('tab-listen').click()
  await page.getByTestId('render-session').click()
  await page.waitForFunction(() => {
    const element = document.querySelector('[data-testid="session-audio"]')
    return element instanceof HTMLAudioElement && element.loop === false && Number.isFinite(element.duration) && element.duration > 5
  }, null, { timeout: 20000 })
  const download = page.waitForEvent('download')
  await page.getByTestId('export-wav').click()
  const file = await download
  assert(file.suggestedFilename().endsWith('.wav'), file.suggestedFilename())

  const tone = wavBytes()
  const tonePath = path.join(SHOTS, 'tone.wav')
  await writeFile(tonePath, tone)
  await page.getByTestId('music-file').setInputFiles(tonePath)
  await page.getByText('tone.wav').waitFor()

  const csvDownload = page.waitForEvent('download')
  await page.getByTestId('tab-more').click()
  await page.getByTestId('export-csv').click()
  const csv = await csvDownload
  const csvPath = path.join(SHOTS, 'statements.csv')
  await csv.saveAs(csvPath)
  const csvText = await (await fetch('file://' + csvPath).catch(() => null))
  void csvText
  const { readFile } = await import('node:fs/promises')
  const csvBody = await readFile(csvPath, 'utf8')
  assert(csvBody.includes('It is my intention to notice one quiet thing'), 'csv missing statement')
  assert(csvBody.includes('Spiritual'), 'csv missing area')

  const backupDownload = page.waitForEvent('download')
  await page.getByTestId('export-backup').click()
  const backup = await backupDownload
  assert(backup.suggestedFilename().endsWith('.zip'), backup.suggestedFilename())

  await page.getByTestId('tab-words').click()
  await page.getByTestId('import-open').click()
  await page.getByTestId('import-paste').fill('Health:\n\n- I am strong and steady\n- I will walk each morning\n')
  await page.getByTestId('rewrite-toggle').check()
  await page.getByTestId('import-read-paste').click()
  await page.getByTestId('import-preview').waitFor()
  await page.getByText('It is my intention to be strong and steady.').waitFor()
  await page.getByText('Was: I am strong and steady').waitFor()
  await page.screenshot({ path: path.join(SHOTS, 'import.png'), fullPage: true })
  await page.getByTestId('confirm-import').click()
  await page.getByLabel('Rename Health').waitFor()
  await page.getByText('It is my intention to be strong and steady.').waitFor()
  await page.getByText('It is my intention to be strong and steady.').click()
  await page.getByTestId('version-history').click()
  await page.getByText('I am strong and steady').waitFor()
  await page.getByRole('button', { name: 'Back' }).click()

  const docx = await makeDocx()
  const docxPath = path.join(SHOTS, 'intentions.docx')
  await writeFile(docxPath, docx)
  await page.getByTestId('import-open').click()
  await page.getByTestId('import-file').setInputFiles(docxPath)
  await page.getByTestId('import-read-file').click()
  await page.getByText('It is my intention to drink water often.').waitFor()
  await page.getByTestId('confirm-import').click()
  await page.getByText('It is my intention to drink water often.').waitFor()

  const txtPath = path.join(SHOTS, 'lines.txt')
  await writeFile(txtPath, 'Mind:\n\nI have a quiet focus today\n')
  await page.getByTestId('import-open').click()
  await page.getByTestId('import-file').setInputFiles(txtPath)
  await page.getByTestId('import-read-file').click()
  await page.getByText('It is my intention to have a quiet focus today.').waitFor()
  await page.getByTestId('confirm-import').click()

  await page.getByTestId('tab-listen').click()
  await page.getByTestId('play-rounds-2').click()
  await page.getByText('Round 1 of 2').waitFor()
  await page.getByTestId('music-only').click()
  await page.waitForFunction(() => {
    const element = document.querySelector('[data-testid="session-audio"]')
    return element instanceof HTMLAudioElement && element.loop === true && Number.isFinite(element.duration) && element.duration > 0.2
  }, null, { timeout: 10000 })
  await page.getByTestId('session-audio').evaluate((element) => element.pause())

  await page.getByTestId('tab-more').click()
  await page.getByTestId('theme-toggle').click()
  await page.screenshot({ path: path.join(SHOTS, 'light.png'), fullPage: true })

  await context.setOffline(true)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.getByTestId('app-ready').waitFor()
  await page.getByTestId('tab-words').click()
  await page.getByText('It is my intention to notice one quiet thing').waitFor()
  await context.setOffline(false)

  assert(!pageErrors.length, pageErrors.join('\n'))
  const outside = [...hosts].filter((host) => host && host !== '127.0.0.1' && host !== 'localhost')
  assert(outside.length === 0, `unexpected hosts ${outside.join(',')}`)

  const desktop = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'en-US', serviceWorkers: 'allow' })
  const wide = await desktop.newPage()
  await wide.goto(`${ORIGIN}/intentjot/`, { waitUntil: 'domcontentloaded' })
  await wide.getByTestId('app-ready').waitFor()
  await wide.screenshot({ path: path.join(SHOTS, 'desktop.png') })
  await desktop.close()

  for (const name of ['today.png', 'statement.png', 'words.png', 'listen.png', 'playing.png', 'more.png', 'light.png', 'desktop.png', 'import.png']) {
    await copyFile(path.join(SHOTS, name), path.join(ARTIFACTS, `intentjot-${name}`))
  }
  console.log('intentjot flow ok', { duration })
} finally {
  await browser.close()
  server.kill()
}

async function expectText(locator, text) {
  await locator.waitFor()
  const value = await locator.innerText()
  assert(value.includes(text), value)
}

async function makeDocx() {
  const { spawnSync } = await import('node:child_process')
  const path = (await import('node:path')).default
  const target = path.join(SHOTS, 'built.docx')
  const script = `
import zipfile
xml = '''<?xml version="1.0" encoding="UTF-8"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Health</w:t></w:r></w:p>
<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>I will drink water often</w:t></w:r></w:p>
</w:body></w:document>'''
with zipfile.ZipFile(${JSON.stringify(target)}, 'w', compression=zipfile.ZIP_DEFLATED) as z:
    z.writestr('word/document.xml', xml)
`
  const result = spawnSync('python3', ['-c', script], { encoding: 'utf8' })
  if (result.status !== 0) throw new Error(result.stderr || 'docx was not written')
  const { readFile } = await import('node:fs/promises')
  return readFile(target)
}

async function expectDisabled(locator) {
  await locator.waitFor()
  assert(await locator.isDisabled(), 'expected the control to be disabled')
}

function wavBytes() {
  const rate = 8000
  const length = rate
  const bytes = Buffer.alloc(44 + length * 2)
  bytes.write('RIFF', 0)
  bytes.writeUInt32LE(36 + length * 2, 4)
  bytes.write('WAVE', 8)
  bytes.write('fmt ', 12)
  bytes.writeUInt32LE(16, 16)
  bytes.writeUInt16LE(1, 20)
  bytes.writeUInt16LE(1, 22)
  bytes.writeUInt32LE(rate, 24)
  bytes.writeUInt32LE(rate * 2, 28)
  bytes.writeUInt16LE(2, 32)
  bytes.writeUInt16LE(16, 34)
  bytes.write('data', 36)
  bytes.writeUInt32LE(length * 2, 40)
  for (let i = 0; i < length; i += 1) {
    const sample = Math.sin((2 * Math.PI * 220 * i) / rate) * 0.2
    bytes.writeInt16LE(sample < 0 ? sample * 0x8000 : sample * 0x7fff, 44 + i * 2)
  }
  return bytes
}
