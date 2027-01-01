// Solo notifiche: nessuna cache, l'app si carica sempre dalla rete.
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()))
self.addEventListener('push', (e) => {
  let d = {}
  try { d = e.data?.json() || {} } catch { /* notifica senza dati */ }
  e.waitUntil(self.registration.showNotification(d.title || 'WisiScalper', {
    body: d.body || '', icon: '/icon-192.png', tag: d.tag || 'wisi', renotify: true, vibrate: [200, 90, 200, 90, 350], data: { url: d.url || '/' },
  }))
})
// App già aperta: la porto davanti sul grafico giusto. Altrimenti la apro lì.
self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  const url = new URL(e.notification.data?.url || '/', self.location.origin).href
  e.waitUntil((async () => {
    const win = (await self.clients.matchAll({ type: 'window', includeUncontrolled: true }))[0]
    if (!win) return self.clients.openWindow(url)
    await win.focus()
    win.postMessage({ wisi: 'open', url })
  })())
})
