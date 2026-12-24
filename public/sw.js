const version = 'krikbuzz-shell-v4'
self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(version)
      const index = await fetch('/', { cache: 'reload' })
      const html = await index.clone().text()
      const assets = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1])
      await cache.addAll(
        ['/ball.svg', '/drive.svg', '/manifest.webmanifest', ...assets].map(
          (path) => new Request(path, { cache: 'reload' }),
        ),
      )
      await cache.put('/', index)
      await self.skipWaiting()
    })(),
  )
})
self.addEventListener('activate', (event) =>
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys())
        if (name.startsWith('krikbuzz-shell-') && name !== version) await caches.delete(name)
      await self.clients.claim()
    })(),
  ),
)
self.addEventListener('fetch', (event) => {
  const request = event.request
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/'))
    return
  event.respondWith(
    (async () => {
      const cache = await caches.open(version)
      try {
        const response = await fetch(request)
        if (
          response.ok &&
          (url.pathname === '/' || url.pathname.startsWith('/assets/') || url.pathname === '/drive.svg')
        )
          await cache.put(request, response.clone())
        return response
      } catch {
        return (await cache.match(request, { ignoreSearch: true })) || Response.error()
      }
    })(),
  )
})

self.addEventListener('push', (event) => {
  event.waitUntil(
    (async () => {
      let data
      try {
        data = event.data?.json()
      } catch {
        return
      }
      if (!data?.title || !data?.body) return
      // Reusing one unchanging tag can silently replace the last notification.
      // Each delivery has a unique seq. A retry of the same delivery keeps its tag.
      const tag = data.testId
        ? 'krikbuzz-test-' + data.testId
        : 'krikbuzz-wicket-' + (data.seq ?? Date.now())
      await self.registration.showNotification(data.title, {
        body: data.body,
        icon: '/ball.svg',
        tag,
      })
      // Only acknowledge after the browser accepts the notification for display.
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      for (const client of windows)
        client.postMessage({ type: 'alert-shown', testId: data.testId, seq: data.seq, tag })
    })(),
  )
})
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      const match = windows.find((client) => new URL(client.url).origin === self.location.origin)
      if (match) return match.focus()
      return self.clients.openWindow('/')
    })(),
  )
})
