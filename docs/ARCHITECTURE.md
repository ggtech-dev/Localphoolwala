# Architecture

```
 Customer app ─┐
 Shop app ─────┤                    ┌──────────────────────────────────────────┐
 Partner app ──┼── HTTPS /api ──▶   │ API (Node 24, Express 5)                 │ ──▶ PostgreSQL
 City Admin ───┤                    │  • sign-in, role check, input check (zod)│     • tables (001)
 Head Office ──┘                    │  • calls fn_* functions                  │     • business logic (002)
                                    │  • dispatch timer every 10 s             │     • reports (003, 004)
                                    └──────────────────────────────────────────┘
```

## Why the logic lives in PostgreSQL

Pricing (`fn_quote`), placing an order (`fn_place_order`), the money split (`fn_money_split`), every status change (`fn_shop_accept`, `fn_agent_accept_offer`, `fn_agent_deliver` with cash or UPI …), cash and UPI collections (`fn_agent_cash_in_hand`, `fn_admin_verify_upi`, `fn_report_collections`), dispatch (`fn_dispatch`, `fn_dispatch_tick`) and all reports (`fn_report_*`) are database functions. They run inside one transaction, with row locks, so:

- the same rule applies no matter which app or script calls it;
- races are settled by the database: the last bunch in stock, or two riders tapping Accept at once;
- reports and settlements read the same frozen numbers that were written on each order, which is why they reconcile to the paisa.

Business errors use custom SQL error codes (`PW400` bad request, `PW403` not allowed, `PW404` not found, `PW409` wrong state), which the API turns into HTTP status codes with a plain-language message.

## Security model

- **One token type per app.** The JWT "audience" is the role (`customer`, `shop`, `agent`, `admin`, `super`), so a shop token is rejected by the admin API, and so on.
- **City admins see only their city.** Every admin query is filtered by the admin's `franchise_id`. Asking for another city's order or shop returns 404.
- **Each app sees only what it needs:**
  - The shop sees the customer's first name only, with no phone and no OTP.
  - The partner never sees the OTP.
  - The customer never sees commission or the money split.
- **Pending, rejected or suspended** shops and partners can sign in and see their status, but cannot take orders.
- **Uploads are checked.** File type is checked by content, not by name. Shop photos are public. Licences, ID proofs and RC are private and opened only by the owner or that city's admin (`/api/files/<id>`).
- **Other protections:**
  - Passwords are hashed with bcrypt.
  - Sign-in is rate-limited.
  - Helmet security headers are on.
  - CORS allows only the configured app origins.
  - Every approval, cancellation, payout, fee change and password reset goes into the activity log.

## Apps

All five are React 19 + Vite single-page apps sharing `shared/`:

- `ui.css` / `ui.jsx`: design system (buttons, forms, tables, modals, toasts, status badges).
- `api.js`: API client with each app's own token store.
- `map.jsx`: Leaflet + OpenStreetMap; live map, location picker, directions link.
- `charts.jsx`: daily sales column chart and money-split bar (colour-blind-checked palette).
- `console.jsx`: order drawer, orders browser, report view with reconciliation checks, and activity log, shared by the two admin consoles.

The customer, shop and partner apps are mobile-first and installable (web manifest). The two consoles are desktop-first and also work on tablets.

In development each app's Vite server forwards `/api` and `/uploads` to the API (port 6060), so there is no CORS set-up locally.

## Location

- Distances are straight-line (haversine, `fn_distance_km`). PostGIS is not needed.
- Delivery-time estimate = shop preparation time + distance ÷ riding speed.
- The partner app shares GPS every 15 seconds while the partner is online and the app is open. Customers see the partner on a map while the order is on its way.
