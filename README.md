# LocalPhoolwala — Siddipet Flower & Fruit Marketplace

A mobile-first local shop for flowers (first release) with a separately managed **Fruits** feature (Phase 2, switch on from the admin portal).

| App | Folder | Default port | What it is |
|---|---|---|---|
| API | `backend/` | **5050** | Node.js + Express 5, PostgreSQL |
| Customer shop | `customer-web/` | **5180** | React (Vite), Flowers / Fruits tabs |
| Admin portal | `admin-web/` | **5190** | Separate React app, own login, roles |

The three apps are independent: each has its own `package.json`, `.env`, and `node_modules`, so they can also be moved into separate GitHub repositories later (see below).

---

> **Handover documents:** [Shop owner guide](docs/CLIENT_GUIDE.md) · [Deployment guide](docs/DEPLOYMENT.md) · [Handover checklist](docs/HANDOVER_CHECKLIST.md) · server configs in [deploy/](deploy/)

## 1. Requirements

- Node.js 20 or newer (tested with 24)
- PostgreSQL 14 or newer (tested with 18) with a database and user, e.g. `flower_marketplace` / `flower_app`

## 2. Setup

```bash
# from the project root
npm run install:all          # installs root + backend + customer-web + admin-web

# configure (first time only)
copy backend\.env.example backend\.env          # then fill in DB password and two secrets
copy customer-web\.env.example customer-web\.env
copy admin-web\.env.example admin-web\.env

npm run db:migrate           # creates tables, functions, procedures, triggers, view (safe to re-run)
npm run db:seed              # sample categories/products/areas/slots + first admin (only if catalogue is empty)
npm run dev                  # checks ports are free, then starts all three apps
```

Open:
- Shop: http://localhost:5180
- Admin: http://localhost:5190 → sign in with `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD` from `backend/.env` (**change the password** in Admin → Settings)

Other commands:

| Command | Does |
|---|---|
| `npm run check:ports` | Checks 5050/5180/5190 (or the ports in the `.env` files) are free |
| `npm run dev:api` / `dev:shop` / `dev:admin` | Start one app |
| `npm run test:api` | End-to-end API test (API must be running). Uses phone 9999900001 and deletes its own data |
| `npm run build` | Production builds of both React apps (`dist/`) |
| `npm --prefix backend run import:fruits -- "F:/Images/Fruits" --enable-fruits` | Resizes the fruit photos in that folder to WebP, creates the matching fruit products (sample prices) with the photo as main picture, and switches the Fruits tab on. Safe to re-run; never overwrites admin changes |
| `npm --prefix backend run import:flowers -- loose "C:/path/to/loose_flowers"` | Same as the fruit import, for flower photo sets named as in `docs/flower_image_list.csv` (sets: `loose` = vidi poolu, `garlands` = dandalu + pooja aakulu, `festivals` = Bathukamma / Vinayaka Chavithi / Varalakshmi sets & torans, `bouquets` = poola jada, vehicle / tribute garlands, wreath, pooja packs & bouquets, `wedding` = stage / car / house-warming decoration, pula muggu, bouquets, flower basket). Existing sample products get the photo and the local name. Add new sets in `backend/scripts/import-flower-photos.js` |
| `npm --prefix backend run import:icons -- "C:/path/to/category_icons"` | Category tile pictures (transparent PNGs named as in the icon pack’s `category_icons.csv`) → 192px WebP in `uploads/categories/`, set as each category’s picture unless the admin already set one. Categories without a picture show their emoji |
| `npm --prefix backend run create-admin -- email "Name" manager "Password123"` | Add / reset an admin |

### Ports already used on this machine?
`npm run dev` refuses to start if a port is taken and suggests a free one. To change:
- API: `PORT` in `backend/.env`, then `API_URL` in both frontend `.env` files and `CORS_ORIGINS` in `backend/.env`
- Shop / admin: `PORT` in `customer-web/.env` / `admin-web/.env`

## 3. Environment variables

`backend/.env` (never commit it; it is git-ignored):

| Name | Meaning |
|---|---|
| `PORT` | API port (5050) |
| `NODE_ENV` | `development` / `production` |
| `CORS_ORIGINS` | Comma-separated browser origins allowed to call the API |
| `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` | PostgreSQL connection |
| `CUSTOMER_JWT_SECRET`, `ADMIN_JWT_SECRET` | Two **different** long random strings |
| `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD`, `SEED_ADMIN_NAME` | First owner account created by `db:seed` |

`customer-web/.env`, `admin-web/.env`: `PORT`, `API_URL` (the dev server proxies `/api` and `/uploads` to it).

## 4. Database

`backend/migrations/` is applied in order and recorded in `schema_migrations`; nothing is ever dropped.

**Tables:** departments (flowers/fruits), settings, admin_users, customers, otp_codes, addresses, carts, delivery_areas, delivery_slots, delivery_closed_dates, categories, products, product_categories, product_images, product_options, combo_items, product_substitutes, collections, collection_products, inventory (stock per product per date), enquiries, quotations, orders, order_items, order_gifts, payments, order_status_history, customer_notifications.

**Functions / procedures / triggers / view** (`002_functions_procedures_triggers.sql`), all used by the API:

| Object | Used for |
|---|---|
| `fn_next_order_number()` | Order numbers like `LP261204-1001` (orders before launch kept PP…) |
| `fn_product_remaining(product, date)` | Stock left for a date |
| `fn_reserve_stock(product, date, qty)` | Locks and reserves stock while placing an order |
| `CALL sp_release_order_stock(order)` | Returns stock when an order is cancelled or rejected |
| `fn_slot_booked_count`, `fn_day_order_count` | Slot capacity and daily limits |
| `fn_find_area_by_pincode(pincode)` | Service-area lookup |
| `fn_report_summary(from, to)`, `fn_report_top_products(...)` | Reports (completed vs pending vs cancelled, gross/net, flowers vs fruits) |
| `trg_set_updated_at` | Keeps `updated_at` current |
| `trg_notify_new_order` | `pg_notify('new_order')` → instant admin alert |
| `v_low_stock_today` | Low-stock list |

Money is `NUMERIC(10,2)` and **all price calculations run in PostgreSQL** (migrations `004_pricing_functions.sql`, `005_admin_money_functions.sql`): `fn_qty_is_valid`, `fn_unit_price`, `fn_line_total`, `fn_price_lines`, `fn_delivery_fee`, `fn_cart_totals` (subtotal, fee, total, minimum order), `fn_display_price` / `fn_display_per` (loose flowers shown per 50 g), `fn_weight_choices` (50 g … 5 kg buttons with prices), `fn_quotation_subtotal` / `fn_quotation_amount` and `fn_order_payments` (paid, refunded, refundable). The API never does money arithmetic itself. Loose flowers are stored per kg (= 50 g price × 20) and customers buy 50 g to 5 kg. Timestamps are `TIMESTAMPTZ`, and every DB session runs in `Asia/Kolkata`.

## 5. What is implemented

**Customer shop**
- Flowers and Fruits as two separate top-level tabs. The shop opens on **Flowers**; customers tap **Fruits** to see fruits. The admin can switch the Fruits tab off or on in Settings.
- Home starts with "What do you need flowers for?" purpose tiles, a 3-step indicator, the active festival collection, popular items, reorder of recent orders, and an Event Planner link.
- Category pages filter by date, budget, colour and occasion, with a sort order. A product can sit in several categories.
- Product page: size, colour and wrapping choices with a live total, a quantity stepper that respects units (e.g. 0.25 kg steps), combo contents with the bundle discount, season and lead-time notes, and similar substitutes when an item is sold out.
- The cart works before sign-in and is priced by the server. Unavailable items show one-tap substitutes, and the cart syncs to the account after sign-in.
- **Sign-in is asked for only at booking (checkout)**, and the delivery, time and payment steps stay locked until the customer signs in. Customers sign in with **mobile number + password**. New customers register with name, mobile number, **date of birth** and password. **Forgot password:** mobile number + date of birth, then a new password. 5 wrong tries lock the account for 15 minutes, and changing the password signs out the customer's other devices. Customers can change their password on the Account page.
- Checkout It then covers: for me or **send as a gift** (recipient, message, English/Telugu card, hide price), address with pincode check, **express or a time slot on any open date (only bookable slots can be chosen)**, substitution preference, cash on delivery or UPI with a reference, and a review step.
- Order tracking timeline that **updates live** (about every 10 seconds, and immediately when the app is reopened): Placed → **Order Received** → **Order Preparing** → **Out for Delivery** → Delivered, plus Cancelled and Refund Pending), substitute approval, UPI reference entry, cancelling while still new, call/WhatsApp support, notifications bell and reorder.
- Event Flower Planner (occasion, date, guests, budget, items, reference photo) → quotation → the customer accepts → the admin confirms it into an order.
- **Installable app (PWA):** Android Chrome, Samsung Internet and desktop Chrome/Edge get an **Install app** banner above the bottom bar, plus a button in the footer and on the Account page. iPhone/iPad Safari get step-by-step *Share → Add to Home Screen* instructions. The app opens full-screen with its own icon. A service worker (`customer-web/public/sw.js`) caches the app shell and product photos but never prices, stock or orders. Installing needs **HTTPS** in production; localhost works for testing.
- Clean corporate theme: one set of SVG icons that looks the same on Android, Samsung, iPhone and Windows; inputs are 16px so iPhone Safari doesn't zoom; safe areas for notched phones; light mode is forced so Samsung's dark mode doesn't recolour the shop; hover effects only on mouse devices; reduced motion is respected.
- English UI, ready for Telugu: a language switch, Telugu product and category names, and `src/i18n.js` for more translations.

**Admin portal** (separate app, roles owner / manager / staff, checked on every API call)
- Dashboard with a **live new-order alert** (banner, repeating chime, browser notification, acknowledge), today's numbers, a pipeline view, deliveries per slot, and low stock.
- Orders go **only to the admin portal** (no agents or middlemen). Each order has one-click buttons, **Order received → Order preparing → Out for delivery → Delivered**, and the customer sees each step on their tracking page. Orders: filter and search, reject, status steps, cancel with reason (stock is returned automatically), record payments and refunds, suggest substitutes (the customer must approve unless they allowed similar ones), internal notes, and a printable delivery slip that hides prices for gifts.
- Products (Flowers and Fruits managed separately): add, edit, hide, mark sold out, delete, quick price edit, photo upload (JPG/PNG/WEBP, verified, max 5 MB), options, combos, categories, tags, season months, lead time, and substitutes.
- Stock by date (copy to the next day), categories, festival collections, delivery areas (pincodes, fees, free-above, minimum order, express), slots (capacity and cut-off), and closed dates.
- Event enquiries → quotations → confirm into an order.
- Reports: today, yesterday, 7 days, this month or a custom range. Gross vs net is clearly defined and cancelled orders are excluded. Also flowers vs fruits, best products and categories, busy slots, payment methods, refunds, low stock, and CSV export.
- Settings: store info, hours, limits, payment methods, **Fruits on/off**, admin users, and change password.

**Security:** bcrypt passwords, separate customer and admin JWT secrets and audiences, rate-limited sign-in with account lockout, sessions revoked on password change, parameterised SQL everywhere, zod validation on the server plus checks in the client, transactions with row locks for orders and stock, image type checking by file signature (no SVG uploads), and secrets kept only in `.env`.

**Later (structured for, not built):** SMS order updates, online payment gateway, daily/weekly subscriptions, festival reminders, recommendations.

## 6. Sample data
The seed prices are reasonable Hyderabad examples meant to be edited. The fruit photos come from `import:fruits` (stored in `backend/uploads/products/fruits/`, git-ignored). The other product pictures are generated illustrations in `backend/uploads/samples/`. Replace them with real photos via Admin → Products → Upload photo. Delivery-area pincodes are examples too, so check them in Admin → Delivery.

## 7. Splitting into separate GitHub repositories (optional)
Everything is in one repo now. To publish the admin portal separately while keeping history:
```bash
git subtree split --prefix=admin-web -b admin-web-only
# create an empty GitHub repo, then:
git push https://github.com/<you>/<admin-repo>.git admin-web-only:main
```
Do the same with `backend` and `customer-web` if you want three repos.
