const NEW_APP = 'https://joewooten.com/stubjot/'

function openExistingDb() {
  return new Promise((resolve, reject) => {
    let missing = false
    const request = indexedDB.open('stubjot')
    request.onupgradeneeded = () => {
      missing = true
      request.transaction.abort()
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => {
      if (missing) resolve(null)
      else reject(request.error || new Error('Could not open the old receipt store.'))
    }
  })
}

function readAll(db, store) {
  return new Promise((resolve, reject) => {
    if (!db.objectStoreNames.contains(store)) {
      resolve([])
      return
    }
    const tx = db.transaction(store, 'readonly')
    const request = tx.objectStore(store).getAll()
    request.onsuccess = () => resolve(request.result || [])
    request.onerror = () => reject(request.error)
  })
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const result = String(reader.result || '')
      resolve(result.slice(result.indexOf(',') + 1))
    }
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

function stamp(date = new Date()) {
  const pad = (value) => String(value).padStart(2, '0')
  return (
    date.getFullYear() +
    pad(date.getMonth() + 1) +
    pad(date.getDate()) +
    '-' +
    pad(date.getHours()) +
    pad(date.getMinutes())
  )
}

async function buildBackup(db) {
  const receipts = await readAll(db, 'receipts')
  const photos = await readAll(db, 'photos')
  const encoded = []
  for (const photo of photos) {
    if (!photo || !photo.blob) continue
    encoded.push({
      id: photo.id,
      width: photo.width ?? null,
      height: photo.height ?? null,
      createdAt: photo.createdAt ?? null,
      type: photo.blob.type || 'image/jpeg',
      data: await blobToBase64(photo.blob),
    })
  }
  return {
    format: 'stubjot-backup',
    version: 1,
    exportedAt: Date.now(),
    source: 'https://livingmybestlifenow.github.io/stubjot/',
    receipts,
    photos: encoded,
  }
}

function downloadJson(backup) {
  const blob = new Blob([JSON.stringify(backup)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = 'stubjot-backup-' + stamp() + '.json'
  document.body.append(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1500)
}

async function start() {
  const checking = document.getElementById('checking')
  const backupSection = document.getElementById('backup')
  const problem = document.getElementById('problem')
  try {
    const db = await openExistingDb()
    const receipts = db ? await readAll(db, 'receipts') : []
    if (!receipts.length) {
      location.replace(NEW_APP)
      return
    }
    checking.hidden = true
    backupSection.hidden = false
    const count = document.getElementById('count')
    count.textContent =
      receipts.length === 1
        ? 'You have 1 receipt saved in this old copy'
        : 'You have ' + receipts.length + ' receipts saved in this old copy'
    document.getElementById('download').addEventListener('click', async () => {
      const button = document.getElementById('download')
      button.disabled = true
      try {
        const backup = await buildBackup(db)
        downloadJson(backup)
        const saved = document.getElementById('saved')
        saved.hidden = false
        saved.textContent = 'Backup downloaded. Restore it in the new StubJot from More.'
      } catch (error) {
        problem.hidden = false
      } finally {
        button.disabled = false
      }
    })
  } catch (error) {
    checking.hidden = true
    problem.hidden = false
  }
}

start()
