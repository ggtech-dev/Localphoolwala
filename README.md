# LocalPhoolwala Platform

Flower delivery marketplace for Telangana towns, run as a franchise network. Customers compare prices across nearby flower shops, the shop packs the order, and the nearest free delivery partner brings it.

| App | Who uses it | Folder | Dev URL |
|---|---|---|---|
| Customer | People ordering flowers (mobile web / PWA) | `apps/customer` | http://localhost:6101 |
| Shop Partner | Flower shop owners: orders, menu and prices, earnings | `apps/shop` | http://localhost:6102 |
| Delivery Partner | Riders: go online, accept offers, deliver with OTP, earnings | `apps/agent` | http://localhost:6103 |
| City Admin | Franchise team for one city: approvals, live orders, settlements, reports | `apps/admin` | http://localhost:6104 |
| Head Office | Super admin: cities and fees, city admins, catalogue, all reports | `apps/superadmin` | http://localhost:6105 |
| API | One Node.js API for all five apps | `backend` | http://localhost:6060 |

All money rules, the order lifecycle, dispatch to delivery partners and every report are **PostgreSQL functions** (`backend/migrations/*.sql`). The API checks who is calling and passes the request to the database. The apps only display what they get back.

- How it works: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- Business rules (fees, money split, dispatch, cancellations): [docs/BUSINESS_RULES.md](docs/BUSINESS_RULES.md)
- Test results: [docs/TEST_REPORT.md](docs/TEST_REPORT.md)
- Demo logins: [docs/TEST_ACCOUNTS.md](docs/TEST_ACCOUNTS.md)
- Going live: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)

---

## Set up on a new machine

You need **Node.js 20 or newer** (built and tested on Node 24) and **PostgreSQL 14 or newer**.

### 1. Get the code and install

```bash
git clone <repo-url> Phoolwala_Platform
cd Phoolwala_Platform
npm install            # installs every app and the API in one go (npm workspaces)
```

### 2. Create the database

Run this in `psql` as a PostgreSQL superuser:

```sql
CREATE USER phoolwala_app WITH PASSWORD 'choose-a-strong-password';
CREATE DATABASE phoolwala OWNER phoolwala_app;
```

### 3. Configure the API

```bash
cp backend/.env.example backend/.env
```

Edit `backend/.env`:

- `DB_USER`, `DB_PASSWORD`, `DB_NAME`: the values from step 2.
- `DB_SCHEMA=public` (or any schema name if the database is shared with another project).
- `JWT_SECRET`: a long random string. Generate one with `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`.
- `SUPER_ADMIN_EMAIL` / `SUPER_ADMIN_PASSWORD`: the first head-office login.

### 4. Build the database and load the flower catalogue

```bash
npm run db:migrate      # creates the tables and business-logic functions (safe to run again)
npm run db:catalog      # 12 categories, 71 flowers, with photos (safe to run again)
npm --workspace backend run create-super-admin   # head-office login from backend/.env
```

### 5. Run everything

```bash
npm run dev             # API + all five apps, with live reload
```

Open the head-office app (http://localhost:6105), sign in, create your first city with its delivery fee, and create the city admin. Shops and partners then register in their own apps, and the city admin approves them.

### Optional: demo data for testing by hand

```bash
npm run db:demo         # needs the API running (npm run dev or npm run dev:api)
npm run db:demo:reset   # wipe cities, people and orders and seed again (keeps catalogue + head-office login)
```

This creates two cities (Siddipet: delivery charge by order size ₹29 / ₹39 / ₹59 / ₹69 kept by the city, 0% commission at launch, salaried riders; Gajwel: ₹40 fee paid to a freelance partner), city admins, 7 shops, 8 delivery partners, 8 customers and about 50 orders over the last two weeks. Logins are in [docs/TEST_ACCOUNTS.md](docs/TEST_ACCOUNTS.md).

---

## One app per server

Every app has its own folder. A server clones the repository once and builds only the app it serves; the `shared/` folder (buttons, maps, Telugu texts) is used by all five apps, so keep the whole repository on each server.

| App | Folder | Who uses it | Build on its server | Serve |
|---|---|---|---|---|
| API (backend) | `backend/` | all apps | `npm ci && npm run db:migrate` | `npm --workspace backend start` (port 6060), keep `backend/uploads/` |
| Customer (user) site | `apps/customer/` | customers | `npm ci && npm run build -w apps/customer` | static files in `apps/customer/dist/` |
| Shop app | `apps/shop/` | shop owners | `npm ci && npm run build -w apps/shop` | `apps/shop/dist/` |
| Delivery partner (agent) app | `apps/agent/` | riders | `npm ci && npm run build -w apps/agent` | `apps/agent/dist/` |
| City admin | `apps/admin/` | city managers and staff | `npm ci && npm run build -w apps/admin` | `apps/admin/dist/` |
| Head office (super admin) | `apps/superadmin/` | head office | `npm ci && npm run build -w apps/superadmin` | `apps/superadmin/dist/` |

```bash
git clone https://github.com/ggtech-dev/Localphoolwala.git
cd Localphoolwala
npm ci
npm run build -w apps/shop        # only the app this server serves
```

Each app's web server sends `/api` and `/uploads` to the API and every other unknown path to `index.html`. Full steps, https and phone-alert keys: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md). The old single-shop website is kept on the `old-website` branch.

## Tests

| Command | What it checks | Needs |
|---|---|---|
| `npm run test:api` | 31 end-to-end tests through the real API: every order path, races, fee changes, reports, settlements, security, shop photos, pooja bargaining, fruit shops, daily-flower subscriptions, busy-moment rider offers, phone-alert sign-up, pooja stores with combined orders, and removing test accounts. It creates a throwaway test city and deletes it afterwards. | API running |
| `npm run db:verify` | Recalculates every bill, money split and report from the raw orders, then checks that each app (head office, city admins, shops, partners, customers) shows exactly those numbers | API running, any data |
| `npm run test:ui` | Places a real order through all five apps in Chrome (customer → shop → partner → delivered) and opens every console page; screenshots go to `tests/ui/screenshots/` | Demo data, `npm run build` + `npm run preview`, API running, Google Chrome |
| `npm run db:clear-test -- --yes` | Before launch: removes every customer, order and rider except one (kept as "(Test)") and adds "(Test)" to every shop name; the city manager removes test shops later from the admin panel | Local database (add `--production` only on purpose) |
| `npm run test:journeys` | Business journeys through the real screens: a pooja store adds items within MRP, uploads its photo, hides / shows items and asks for a new item; the city admin approves one and rejects another; a customer orders flowers + pooja items + fruits in one checkout; each shop accepts and packs its own part; the rider picks up at all three shops and delivers with one OTP; everyone's money is checked; then a shop rejects its part of a second order and the rest carries on. Screenshots go to `tests/ui/screenshots-journeys/`. | Fresh demo data (`npm run db:demo:reset`), apps and API running, Google Chrome |
| `npm run test:smoke` | Opens every screen of all five apps (145 screens: every category, flower, shop, pooja list, price talk, order and console page) and fails on any browser error, server error, blank page or page wider than a phone | Demo data, `npm run build` + `npm run preview`, API running, Google Chrome |
| `npm run test:load` | **A busy day:** 100 new customers and 300+ orders today, every category and delivery slab, with all five apps working at the same time (shops accept / reject / restock, riders take and decline offers, admins cancel and assign, pooja talks, daily-flower plans, end-of-day cash and payments). Then compares every app's numbers for the day with what customers were billed. Follow with `npm run db:verify`. | Run `npm run db:demo:reset` first, API running |
| `npm run test:devices` | All five apps on iPhone, iPad, Pixel, Galaxy (Samsung Internet), Galaxy Tab, laptop and monitor in Chrome and Edge, plus the "install as an app" check (icons, service worker, the browser's own install verdict, iPhone add-to-home-screen steps). Screenshots go to `tests/devices/screenshots/`. | Demo data, apps and API running, Chrome and Edge |
| `npm run icons:apps` | Redraws the phone icons of the shop, rider, city admin and head office apps from `logo.svg` | Google Chrome |

## Project layout

```
backend/            API (Express 5) — one process serves all five apps
  migrations/       SQL: tables (001), business logic (002), reports (003), per-city codes (004)
  src/routes/       one file per app: customer, shop, agent, admin, super (+ auth, public, files)
  scripts/          migrate, seed-catalog, seed-demo, verify-reports, create-super-admin
  seed/             flower catalogue + photos
  tests/            API end-to-end tests
apps/<app>/         one Vite + React app each; deploy each to its own domain
shared/             design system, API client, maps, charts and console views used by all apps
tests/ui/           browser test of all five apps
docs/               architecture, business rules, test report, demo logins, deployment
```

Each app builds on its own (`npm --workspace apps/shop run build` → `apps/shop/dist/`), so each can be hosted on its own subdomain, for example `shop.localphoolwala.com`.
