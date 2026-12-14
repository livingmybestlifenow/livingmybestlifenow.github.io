// Daily copies stay on the device, restore, download, and drop anything older than 30 days.
import { createRequire } from 'node:module'
import { spawn } from 'node:child_process'
import { mkdir } from 'node:fs/promises'

const require = createRequire(import.meta.url)
const { chromium, devices } = require('playwright-core')

const PORT = 8790
const ORIGIN = `http://127.0.0.1:${PORT}`

function assert(condition, message) {
  if (!condition) throw new Error(message)
}

function isoShift(iso, days) {
  const [year, month, day] = iso.split('-').map(Number)
  const date = new Date(year, month - 1, day)
  date.setDate(date.getDate() + days)
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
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

async function hideAfterAnHour(page) {
  await page.evaluate(async () => {
    await new Promise((resolve, reject) => {
      const request = indexedDB.open('routinejot-daily')
      request.onerror = () => reject(request.error)
      request.onsuccess = () => {
        const db = request.result
        const tx = db.transaction('days', 'readwrite')
        const store = tx.objectStore('days')
        const read = store.getAll()
        read.onsuccess = () => {
          for (const row of read.result) store.put({ ...row, savedAt: Date.now() - 2 * 60 * 60 * 1000 })
        }
        tx.oncomplete = () => {
          db.close()
          resolve(undefined)
        }
        tx.onerror = () => reject(tx.error)
      }
    })
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' })
    document.dispatchEvent(new Event('visibilitychange'))
  })
}

async function waitForCopy(page, date) {
  await page.waitForFunction(async (wanted) => {
    const rows = await new Promise((resolve, reject) => {
      const request = indexedDB.open('routinejot-daily')
      request.onerror = () => reject(request.error)
      request.onsuccess = () => {
        const db = request.result
        const read = db.transaction('days').objectStore('days').getAllKeys()
        read.onsuccess = () => {
          db.close()
          resolve(read.result.map(String))
        }
        read.onerror = () => reject(read.error)
      }
    })
    return rows.includes(wanted)
  }, date)
}

const browser = await chromium.launch({
  executablePath: '/usr/local/bin/google-chrome',
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
})

try {
  await waitUp()
  await mkdir('/opt/cursor/artifacts', { recursive: true })
  const context = await browser.newContext({ ...devices['Pixel 7'], locale: 'en-US', acceptDownloads: true })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto(`${ORIGIN}/routinejot/`, { waitUntil: 'domcontentloaded' })
  await page.getByTestId('onboard-next').click()
  await page.getByTestId('onboard-skip').click()
  await page.getByTestId('template-morning').click()
  const today = await page.evaluate(() => {
    const date = new Date()
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
  })
  await page.getByTestId('task-title').fill('Call the shop')
  await page.getByTestId('task-add').click()
  await page.getByText('Call the shop').waitFor()
  await hideAfterAnHour(page)
  await page.waitForFunction(async (day) => {
    const fresh = await new Promise((resolve, reject) => {
      const request = indexedDB.open('routinejot-daily')
      request.onerror = () => reject(request.error)
      request.onsuccess = () => {
        const db = request.result
        const read = db.transaction('days').objectStore('days').get(day)
        read.onsuccess = () => {
          db.close()
          resolve(read.result && read.result.savedAt > Date.now() - 30_000)
        }
      }
    })
    return fresh
  }, today)
  await page.getByTestId('tab-more').click()
  await page.getByTestId(`daily-copy-${today}`).waitFor()
  await page.getByTestId('daily-backups').scrollIntoViewIfNeeded()
  await page.screenshot({ path: '/opt/cursor/artifacts/routinejot-daily-phone.png' })
  const downloadPromise = page.waitForEvent('download')
  await page.getByTestId(`daily-download-${today}`).click()
  const download = await downloadPromise
  const path = `/tmp/routinejot-daily-${today}.json`
  await download.saveAs(path)
  const { readFile } = await import('node:fs/promises')
  const body = await readFile(path, 'utf8')
  assert(body.includes('Call the shop'), 'download missing the task')
  assert(!body.includes('Later errand'), 'download included a later task')

  const yesterday = isoShift(today, -1)
  const stale = isoShift(today, -40)
  await page.evaluate(
    async ({ yesterday: previous, stale: old }) => {
      await new Promise((resolve, reject) => {
        const request = indexedDB.open('routinejot-daily')
        request.onerror = () => reject(request.error)
        request.onsuccess = () => {
          const db = request.result
          const tx = db.transaction('days', 'readwrite')
          const store = tx.objectStore('days')
          const read = store.getAll()
          read.onsuccess = () => {
            const row = read.result[0]
            store.put({ ...row, date: previous })
            store.delete(row.date)
            store.put({ date: old, savedAt: 1, body: row.body })
          }
          tx.oncomplete = () => {
            db.close()
            resolve()
          }
          tx.onerror = () => reject(tx.error)
        }
      })
    },
    { yesterday, stale },
  )

  await page.getByTestId('tab-today').click()
  await page.getByTestId('task-title').fill('Later errand')
  await page.getByTestId('task-add').click()
  await page.getByText('Later errand', { exact: true }).waitFor()
  await page.getByTestId('tab-more').click()
  await page.getByTestId(`daily-copy-${yesterday}`).waitFor()
  assert((await page.getByTestId(`daily-copy-${stale}`).count()) === 0, 'a copy older than 30 days was kept')
  await page.getByTestId('gap-preview').click()
  await page.getByTestId('gap-preview-list').waitFor()
  await page.getByTestId('gap-apply').click()
  await page.getByTestId('merge-summary').waitFor()
  await page.getByTestId('tab-today').click()
  await page.getByText('Call the shop', { exact: true }).waitFor()
  await page.getByText('Later errand', { exact: true }).waitFor()
  assert(errors.length === 0, errors.join('\n'))
  console.log('daily check ok')
} finally {
  await browser.close()
  server.kill()
}
