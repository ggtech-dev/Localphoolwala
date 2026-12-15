/* LocalPhoolwala marketplace service worker: only makes the app installable ("Install app").
 * It caches nothing — prices, stock, shops and orders are always live from the server. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});
