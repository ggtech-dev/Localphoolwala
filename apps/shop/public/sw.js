/* LocalPhoolwala service worker for the shop and rider apps.
 * - Makes the app installable ("Download the app"). It caches nothing: orders and money are always live.
 * - Shows order alerts (Web Push) with sound and vibration, even when the app is closed or the phone is locked. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});

self.addEventListener('push', (event) => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch { d = { body: event.data && event.data.text() }; }
  const title = d.title || 'LocalPhoolwala';
  event.waitUntil(self.registration.showNotification(title, {
    body: d.body || '',
    icon: '/icons/icon-192.png',
    badge: '/icons/favicon-32.png',
    tag: d.tag || undefined,          // one popup per order, updated instead of stacked
    renotify: true,                   // ring again when the same order is offered again
    requireInteraction: d.kind === 'offer' || d.kind === 'shop_order', // stays on screen until tapped
    vibrate: [250, 120, 250, 120, 400],
    timestamp: Date.now(),
    data: { url: d.url || '/' },
  }));
});

// Tap the alert → open the app (or bring it to the front) on the right screen
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL((event.notification.data && event.notification.data.url) || '/', self.location.origin).href;
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const w of wins) {
      if (new URL(w.url).origin === self.location.origin) { await w.focus(); if ('navigate' in w) await w.navigate(url).catch(() => {}); return; }
    }
    await self.clients.openWindow(url);
  })());
});
