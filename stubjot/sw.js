self.addEventListener('install', () => {
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys()
      await Promise.all(keys.map((key) => caches.delete(key)))
      await self.clients.claim()
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      const target = new URL('index.html', self.registration.scope).href
      await self.registration.unregister()
      for (const client of windows) {
        if (typeof client.navigate === 'function') {
          client.navigate(target).catch(() => undefined)
        }
      }
    })(),
  )
})
