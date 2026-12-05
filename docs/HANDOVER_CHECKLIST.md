# LocalPhoolwala — Handover Checklist

## Delivered

- [x] Customer shop (mobile-first, Telugu + English, installable as an app on Android / iPhone / Samsung / computer)
- [x] Admin portal (orders with live alerts, products, prices, photos, stock by date, categories, festival collections, delivery areas & slots, pooja price requests, reports, customers, settings, staff logins)
- [x] API + PostgreSQL database; all price calculations as PostgreSQL functions
- [x] Catalogue: **75 flower products** and **37 fruit products**, every one with a real photo and Telugu name; **13 flower categories** with picture icons
- [x] Loose flowers sold by weight: 50 g … 5 kg, shown per 50 g
- [x] Sign-in with mobile number + date of birth + password; forgot password with mobile + date of birth
- [x] Order flow: Order placed → Order received → Order preparing → Out for delivery → Delivered, shown live to the customer
- [x] Floating WhatsApp and call buttons (+91 86886 87412)
- [x] Customer can share exact GPS location at checkout; admin order page has **Navigate** (Google Maps directions), **Open map** and **Send to delivery person** (WhatsApp)
- [x] **Delivery queue** for the owner who also delivers: all open orders soonest-first on the phone, one-tap next step, Call / Navigate / WhatsApp, multi-stop route, "Delivered + cash received" in one tap
- [x] **Home banners** (scrolling advertisements, English + Telugu, own photos, dates) — first one: Lord Ayyappa Season Flowers; new category **God's Seasonal Flowers** (15 products, Lotus Garland and Mixed Flower Garland added)
- [x] **Pooja price requests with bargaining** (God's Seasonal Flowers + Events): ready-made lists (Ayyappa Padi Pooja, Satyanarayana Vratham, Gruhapravesam), customer's own written list, shop price → up to 2 counter-offers (min 70 %) → FINAL price → accept places the order; pooja delivery from tomorrow onwards
- [x] Admin installable on the owner's phone (Android / iPhone), always live
- [x] Siddipet delivery areas: Siddipet Town, Gajwel, Dubbak, Husnabad
- [x] Payment: Cash on delivery (UPI ready, switched off)
- [x] Automated checks: 32 API checks; full browser test customer → admin → live tracking
- [x] **Pre-launch test (5 Dec 2026):** 20 test customers, 50 orders covering all 98 orderable products in all 13 categories + fruits, every price recalculated independently, full day handled in the admin (cancel, reject, refund, substitutes, delivery with cash), end-of-day report checked to the rupee; tap-through orders on iPhone, Android, Samsung and Mac; every page on 7 devices; installable app checks. All test data removed before handover.
- [x] Documents: `docs/CLIENT_GUIDE.md` (owner), `docs/DEPLOYMENT.md` (hosting), this checklist

## The client needs to provide / decide

| # | Item | Where it goes |
|---|---|---|
| 1 | Hosting (VPS: 2 GB RAM, Ubuntu 24.04 is enough). Domain **localphoolwala.com is bought** — point it at the server (Deployment §3, DNS) | Deployment guide §3 |
| 2 | Owner's email and a strong password for the admin portal | `create-admin` (Deployment §4) |
| 3 | Support email shown in Settings (optional) | Admin → Settings → Store |
| 4 | UPI ID and payee name, if UPI payments are wanted | Admin → Settings → Payment methods |
| 5 | Check every price (sample prices were entered) | Admin → Products |
| 6 | Check delivery areas, fees, minimum order and time slots | Admin → Delivery & slots |
| 7 | Opening hours and orders per day | Admin → Settings |
| 8 | Name and dates of the next festival collection (now *Sankranti Specials*, 4 Dec – 2 Feb) | Admin → Festival collections |

## Go-live steps

1. Server ready, database restored, photos copied, site on HTTPS (Deployment guide).
2. Owner admin account created with `create-admin` (Deployment §4) — the database has no admin logins until then.
3. Owner checks prices, delivery areas, hours (items 5–7 above).
4. Place one real test order from a phone → accept it in the admin portal → mark Delivered → cancel/clean up as needed.
5. Install the shop app on the owner's phone and the admin portal on the shop computer.
6. Turn on nightly backups (Deployment guide §7).
7. Share the shop link and WhatsApp number with customers.
