/* LocalPhoolwala Admin service worker — only makes the admin installable ("Add to Home screen").
 * Nothing is cached: orders, stock and prices must always be live. Offline, pages show a short notice. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (event) => {
  if (event.request.mode !== 'navigate') return;
  event.respondWith(fetch(event.request).catch(() => new Response(
    '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>Offline</title>'
    + '<body style="font-family:system-ui;padding:40px 20px;text-align:center;color:#1f2430"><h2>📶 No internet</h2>'
    + '<p>The admin needs a connection to show live orders.</p><button onclick="location.reload()" style="padding:10px 18px;font-size:16px">Try again</button></body>',
    { headers: { 'Content-Type': 'text/html; charset=utf-8' } },
  )));
});
