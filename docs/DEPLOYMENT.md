# Going live

A suggested layout on one Linux server (or any Node host plus a managed PostgreSQL):

| Domain | Serves |
|---|---|
| `api.localphoolwala.com` | `backend` (Node, behind nginx, run with pm2 or systemd) |
| `localphoolwala.com` | `apps/customer/dist` |
| `shop.localphoolwala.com` | `apps/shop/dist` |
| `partner.localphoolwala.com` | `apps/agent/dist` |
| `admin.localphoolwala.com` | `apps/admin/dist` |
| `hq.localphoolwala.com` | `apps/superadmin/dist` |

## Steps

1. **Database.** Create a PostgreSQL database and a user of its own. Set `DB_SCHEMA=public`. Turn on daily backups.

2. **API.** Set these in `backend/.env`:
   - `NODE_ENV=production`
   - a new long `JWT_SECRET`
   - `CORS_ORIGINS` = the five app domains, comma-separated
   - a strong `SUPER_ADMIN_PASSWORD`

   Then run:

   ```bash
   npm ci
   npm run db:migrate
   npm run db:catalog
   npm --workspace backend run create-super-admin
   npm --workspace backend start
   ```

   `db:catalog` loads every flower, fruit and pooja item, with photos, from `backend/seed/`. The 117 pooja items come with an MRP. `backend/scripts/import-pooja.mjs` is only needed to rebuild the pooja items from the original image folder.

   Run only **one** API process; it also runs the dispatch timer. Keep `backend/uploads/` on persistent disk and back it up, because it holds shop documents and photos.

3. **Apps.** Run `npm run build`. Each app's `dist/` folder is static files. Serve each one on its own domain, and send every unknown path to `index.html` (single-page app). Forward `/api` and `/uploads` on each domain to the API. The other option is to serve the apps from the API domain's sub-paths.

4. **HTTPS is required.** Phones only share GPS location with https sites, and Android, Samsung and iPhone only install an app ("Add to Home Screen" / "Install") from an https site.

   **Phone apps (PWA).** All five apps install from the browser; there is no Play Store or App Store step. Each app has its manifest, PNG icons (also a maskable one for Android round icons and a 180 px one for iPhone) and a service worker in `public/`. Serve `sw.js` and `manifest.webmanifest` from the root of each domain, with `Cache-Control: no-cache` for `sw.js`. The service worker caches nothing, so prices, stock and orders are always live. Each app shows an "Install" strip: one tap on Android, Samsung Internet and computers; Share → Add to Home Screen steps on iPhone. A shop owner or rider installs only their own app; the shop and rider sign-in screens also have a "Download the app" button, and the customer site's "Sell with us" / "Ride with us" links open those screens on the sign-up tab (`?join=1`).

   **Order alerts (Web Push).** The shop and rider apps can ring with a popup for every new order / delivery offer, even when the app is closed or the phone is locked. The server needs one key pair, made once and then **kept forever** (new keys mean every rider and shop has to turn alerts on again):

   ```
   npx web-push generate-vapid-keys      # run once, in backend/
   ```

   Put the two keys in `backend/.env` as `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY`, and set `VAPID_SUBJECT=mailto:<a support email you read>`. Without the keys the apps still work and simply show "Alerts are not set up on the server yet". The API sends alerts every `PUSH_TICK_SECONDS` (default 2). The server must be able to reach the browsers' push services on the internet (fcm.googleapis.com for Chrome / Android, updates.push.services.mozilla.com, web.push.apple.com for iPhone). On iPhone, alerts work only after the app was added to the Home Screen (iOS 16.4 or newer); the apps tell the user so.

5. **nginx example** for one app:

   ```nginx
   server {
     server_name shop.localphoolwala.com;
     root /srv/phoolwala/apps/shop/dist;
     location /api/     { proxy_pass http://127.0.0.1:6060; proxy_set_header Host $host; proxy_set_header X-Forwarded-For $remote_addr; }
     location /uploads/ { proxy_pass http://127.0.0.1:6060; }
     location /         { try_files $uri /index.html; }
   }
   ```

## Before real customers

- Never run `db:demo:reset` or `test:load` on the live database. If the live database was filled with test activity, `npm run db:clear-test -- --yes --production` removes all customers, orders and riders (except one, kept as "(Test)") and marks every shop "(Test)"; the city manager then removes test shops from the admin panel as real shops join.


- [ ] Make the order-alert keys once and keep them (see "Order alerts" above).
- [ ] On a real iPhone (Safari) and a real Samsung phone (Samsung Internet), open each app on the live https domain, install it, sign in, turn on order alerts, and place / take one order with the phone locked. The automatic tests cover Chrome and Edge with phone screens, but not real Safari.
- [ ] Never run `npm run test:load` on the production database: it creates 100 test customers and 300+ orders.
- [ ] Never run `npm run db:demo` on the production database. Its reset refuses to run when `NODE_ENV=production`.
- [ ] Change every password listed in TEST_ACCOUNTS.md. Those accounts exist only in the local test database.
- [ ] Map tiles: the public OpenStreetMap servers are fine for testing, but their usage policy does not allow heavy app traffic. Use a tile provider (for example MapTiler or Stadia) by changing `TILES` in `shared/src/map.jsx`.
- [ ] Confirm the money defaults with the franchise owners: partner pay ₹40, commission 10%, franchise share 70%, minimum order ₹99.
- [ ] Set shop opening hours. Demo shops use 00:00–23:59.
- [ ] Decide on SMS / WhatsApp notifications and an online payment gateway (see "Next steps" in TEST_REPORT.md).
