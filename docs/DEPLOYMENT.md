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

   Run only **one** API process; it also runs the dispatch timer. Keep `backend/uploads/` on persistent disk and back it up, because it holds shop documents and photos.

3. **Apps.** Run `npm run build`. Each app's `dist/` folder is static files. Serve each one on its own domain, and send every unknown path to `index.html` (single-page app). Forward `/api` and `/uploads` on each domain to the API. The other option is to serve the apps from the API domain's sub-paths.

4. **HTTPS is required.** Phones only share GPS location with https sites, and Android, Samsung and iPhone only install an app ("Add to Home Screen" / "Install") from an https site.

   **Phone apps (PWA).** All five apps install from the browser; there is no Play Store or App Store step. Each app has its manifest, PNG icons (also a maskable one for Android round icons and a 180 px one for iPhone) and a service worker in `public/`. Serve `sw.js` and `manifest.webmanifest` from the root of each domain, with `Cache-Control: no-cache` for `sw.js`. The service worker caches nothing, so prices, stock and orders are always live. Each app shows an "Install" strip: one tap on Android, Samsung Internet and computers; Share → Add to Home Screen steps on iPhone. A shop owner or rider installs only their own app.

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

- [ ] On a real iPhone (Safari) and a real Samsung phone (Samsung Internet), open each app on the live https domain, install it, sign in and place / take one order. The automatic tests cover Chrome and Edge with phone screens, but not real Safari.
- [ ] Never run `npm run test:load` on the production database: it creates 100 test customers and 300+ orders.
- [ ] Never run `npm run db:demo` on the production database. Its reset refuses to run when `NODE_ENV=production`.
- [ ] Change every password listed in TEST_ACCOUNTS.md. Those accounts exist only in the local test database.
- [ ] Map tiles: the public OpenStreetMap servers are fine for testing, but their usage policy does not allow heavy app traffic. Use a tile provider (for example MapTiler or Stadia) by changing `TILES` in `shared/src/map.jsx`.
- [ ] Confirm the money defaults with the franchise owners: partner pay ₹40, commission 10%, franchise share 70%, minimum order ₹99.
- [ ] Set shop opening hours. Demo shops use 00:00–23:59.
- [ ] Decide on SMS / WhatsApp notifications and an online payment gateway (see "Next steps" in TEST_REPORT.md).
