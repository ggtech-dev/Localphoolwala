# LocalPhoolwala — Deployment Guide

For the developer or hosting provider who puts the shop online. Tested setup: **Ubuntu 24.04**, **Node.js 22 LTS or newer**, **PostgreSQL 16 or newer**, **nginx**, **PM2**, Let's Encrypt HTTPS.

## 1. What runs where

```
Browser ──HTTPS──> nginx ─┬─ localphoolwala.com        → customer-web/dist (static)  + /api, /uploads → API
                          └─ admin.localphoolwala.com  → admin-web/dist (static)     + /api, /uploads → API
                                      API (Node/Express, PM2, 127.0.0.1:5050) ──> PostgreSQL
                                      backend/uploads/  (product photos, category icons — keep and back up)
```

- Both front-ends call relative URLs (`/api/...`, `/uploads/...`), so each domain proxies those paths to the same API.
- All price calculations (weights, line totals, delivery fee, minimum order, quotations, refunds) are PostgreSQL functions — migrations `004_pricing_functions.sql` and `005_admin_money_functions.sql`.
- Customer GPS pins (optional) are stored in `addresses.latitude/longitude` (migration `006_address_location.sql`) and copied into each order's address. Location sharing in the browser needs HTTPS.
- Pooja price requests (bargaining) live in `price_requests` / `price_offers` / `pooja_templates` (migration `008_pooja_price_requests.sql`). Migration `009_report_fixes.sql` corrects net sales (refunds of cancelled orders no longer reduce sales) and the top-products list, and starts new order numbers with LP (LocalPhoolwala). Migration `010_first_order_free_delivery.sql` adds the first-order free delivery offer (`fn_first_order_free`, once per mobile number; on/off in Admin → Settings). The ready-made pooja lists are in the database dump; on an empty database run `npm --prefix backend run seed:pooja` (safe to re-run, never changes existing lists).
- The admin "new order" banner uses Server-Sent Events on `/api/admin/events` — nginx must not buffer it (see the config).

## 2. Handover package

| File | Contents |
|---|---|
| `LocalPhoolwala_source.zip` | This repository (code, migrations, docs) |
| `database/localphoolwala.sql` | Full database: products, prices, categories, festival collection, delivery areas and slots, settings. No admin logins, customers or orders — create the owner's login after restoring (§4). |
| `uploads.zip` | `backend/uploads/` — all product photos and category icons (not in git) |

**Do not run `npm run seed` in production.** The live catalogue (photos, Telugu names, prices) comes from the database dump, not from the seed script.

## 3. Server setup (once)

```bash
sudo apt update && sudo apt install -y nginx postgresql unzip
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt install -y nodejs
sudo npm install -g pm2
sudo ufw allow OpenSSH && sudo ufw allow "Nginx Full" && sudo ufw enable   # API port 5050 stays private
```

### Database

```bash
sudo -u postgres psql <<'SQL'
CREATE ROLE flower_app LOGIN PASSWORD 'a-long-random-password';
CREATE DATABASE flower_marketplace OWNER flower_app;
SQL
psql "postgresql://flower_app:a-long-random-password@localhost/flower_marketplace" -f database/localphoolwala.sql
```

The database must use `TimeZone = Asia/Kolkata` per session — the API sets this itself on every connection.

### Code

```bash
sudo mkdir -p /srv/localphoolwala && sudo chown $USER /srv/localphoolwala
cd /srv/localphoolwala && unzip ~/LocalPhoolwala_source.zip
unzip ~/uploads.zip -d backend/            # → backend/uploads/products, backend/uploads/categories
npm run install:all
npm run build                              # → customer-web/dist and admin-web/dist
```

### API environment — `backend/.env`

```ini
PORT=5050
NODE_ENV=production
CORS_ORIGINS=https://localphoolwala.com,https://admin.localphoolwala.com
DB_HOST=localhost
DB_PORT=5432
DB_USER=flower_app
DB_PASSWORD=a-long-random-password
DB_NAME=flower_marketplace
# Two different long random strings:  node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
CUSTOMER_JWT_SECRET=...
ADMIN_JWT_SECRET=...
```

`CORS_ORIGINS` must list the exact shop and admin addresses (with `https://`), otherwise sign-in and orders are refused.

```bash
npm --prefix backend run migrate           # safe: applies only migrations the database does not have yet
pm2 start deploy/ecosystem.config.cjs && pm2 save && pm2 startup
curl -s http://127.0.0.1:5050/api/config | head -c 200   # should print the store settings
```

### Domain (DNS) — localphoolwala.com

The domain **localphoolwala.com** is registered (GoDaddy). In GoDaddy → My Products → localphoolwala.com → **DNS**, add these records pointing at the server's public IP address:

| Type | Name | Value | TTL |
|---|---|---|---|
| A | `@` | server IP (e.g. `203.0.113.10`) | 1 hour |
| A | `www` | same server IP | 1 hour |
| A | `admin` | same server IP | 1 hour |

Delete GoDaddy's default "Parked" A record for `@` first. Changes usually work within an hour (up to 48 h).
Check with `nslookup localphoolwala.com` and `nslookup admin.localphoolwala.com` — both must show the server IP **before** running certbot below.

The shop is then at **https://localphoolwala.com** and the admin portal at **https://admin.localphoolwala.com**.

### nginx and HTTPS

```bash
sudo cp deploy/nginx.conf.example /etc/nginx/sites-available/localphoolwala
# edit server_name lines and the /srv/localphoolwala paths if different
sudo ln -s /etc/nginx/sites-available/localphoolwala /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
sudo apt install -y certbot python3-certbot-nginx
sudo certbot --nginx -d localphoolwala.com -d www.localphoolwala.com -d admin.localphoolwala.com
```

HTTPS is required: the installable app (PWA) and the service worker only work over HTTPS.

## 4. First login and hand-over to the owner

The handover database has **no admin logins** (the developer's test account is not included). Create the owner's account on the server:

```bash
npm --prefix backend run create-admin -- owner@email.com "Owner Name" owner "Strong-Password-123"
```

The owner signs in to the admin portal with that email and password, changes the password (Settings → Change password) and adds staff logins under Settings → **Admin users**.
Running the same command again with the same email resets that password, if it is ever forgotten.

## 5. Updating the site later

```bash
cd /srv/localphoolwala
# copy in the new code (git pull or unzip), then:
npm run install:all
npm --prefix backend run migrate
npm run build
pm2 restart localphoolwala-api
```

When the shop's static files change, bump `VERSION` in `customer-web/public/sw.js` so installed apps drop old cached files.

## 6. Adding photo sets later

Photos for new products can be uploaded one by one in Admin → Products. For a whole folder of photos (file names as in `docs/flower_image_list.csv`):

```bash
npm --prefix backend run import:flowers -- <set> "/path/to/photos"   # sets: loose, garlands, festivals, bouquets, wedding, more
npm --prefix backend run import:fruits  -- "/path/to/photos"
npm --prefix backend run import:icons   -- "/path/to/category_icons"
```

The imports are safe to re-run and never overwrite prices or names the owner changed.

## 7. Backups (set up on day one)

```bash
# /etc/cron.d/localphoolwala-backup — every night at 02:30
30 2 * * * postgres pg_dump -Fc flower_marketplace > /var/backups/localphoolwala-$(date +\%F).dump
45 2 * * * root tar czf /var/backups/localphoolwala-uploads-$(date +\%F).tgz -C /srv/localphoolwala/backend uploads
0 3 * * * root find /var/backups -name 'localphoolwala-*' -mtime +14 -delete
```

Copy the backups off the server regularly (e.g. to Google Drive). Restore: `pg_restore -d flower_marketplace --clean <file>.dump`.

## 8. Health checks

| Check | Command |
|---|---|
| API running | `pm2 status` → `localphoolwala-api` online |
| API answers | `curl -s https://localphoolwala.com/api/config` |
| API logs | `pm2 logs localphoolwala-api` |
| Automated API test (development DB only — creates and removes test data) | `npm run test:api` |

## 9. Local development

See the main `README.md` (`npm run install:all`, `npm run dev`, ports 5050 / 5180 / 5190).
