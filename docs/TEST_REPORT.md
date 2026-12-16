# Test report — LocalPhoolwala Platform

## Round ten — 16 December 2026: pooja stores and one delivery from several shops

**What changed** (migrations 017 and 018)

- **Pooja stores, a third kind of shop.** A shop chooses *Pooja store* at sign-up and sees only pooja items: 117 items in 13 groups (daily pooja, coconut & kalasam, lamps, utensils, idols, grains, kits …) with photos and Telugu names. Flower and fruit shops cannot list pooja items, and pooja stores cannot list flowers or fruits.
- **MRP.** Every pooja item has an MRP. No store can price above it, and head office cannot lower an MRP below a price a store already charges.
- **New items need the city team.** A pooja store can ask for an item that is not in the list (name, category, unit, MRP, its price, optional photo). The item reaches customers only after the city admin approves it, either as a new item or as "same as" an item already in the list. The store sees *Waiting / Approved / Not added* with the reason.
- **Customer Pooja tab** (`/pooja`), with three inner tabs:
  - **All items:** each item shows once, with the lowest nearby price and MRP struck through; tap it to compare stores.
  - **Ready kits:** each kit card lists what is inside.
  - **Pooja stores.**
- **One order, several shops, one rider.** The cart can hold up to 3 shops, for example flowers + pooja items + fruits, all within 4 km of each other.
  - The customer pays one delivery charge on the whole basket and gets one OTP.
  - Each shop gets and packs only its own part.
  - One rider gets the whole trip, picks up at each shop, then delivers everything with the one OTP. Rider pay is one trip.
  - If a shop rejects or times out, the rest carries on and the delivery charge is recomputed.
  - The customer can cancel the whole order while no shop has accepted.
  - Reports count it as one delivery.
- **Rider app:** the offer lists every pickup and the total cash. The trip shows one step per shop with its own *Picked up* button, then one delivery.
- **Shop app:** a *Combined delivery · N shops* line on the order. A shop never sees another shop's bill.
- **City admin:** an *Item requests* page with a count in the menu and on the dashboard, a *Pooja stores* filter, and a combined-order panel listing every part.
- **Head office:** a 🪔 Pooja tab and an MRP field in the Catalogue.

**Results**

| Test | Result |
|---|---|
| API end-to-end, with new test 31 (the city manager removes a test shop and rider with no orders; accounts with orders must be suspended; staff cannot remove) | **31 / 31 passed** |
| API end-to-end, with new test 30 (pooja store menu and MRP, item requests, combined order: place, pick up at every shop, one OTP, a shop rejects, customer cancel, timeout) | **30 / 30 passed** |
| Demo reset, then report reconciliation (combined orders counted as one trip) | **555 / 555 checks passed** |
| Screen-by-screen UI test | **47 / 47 passed**, no console errors |
| Smoke test, every screen of all five apps | **145 / 145 passed** |
| Phones, tablets and browsers (now including `/pooja` and the kits tab) | **145 / 145 passed** |
| **Business journeys** through the real screens of all five apps (`npm run test:journeys`, new): the pooja store adds an item (above-MRP price refused on screen and by the server), uploads its photo, changes stock, hides / shows it, asks for a new item; the city admin approves one and rejects another; the customer finds the new item under Pooja Samagri and orders it together with flowers and fruits; each shop sees only its part and accepts; riders are offered the trip only after the last shop accepts; the rider cannot deliver before all 3 pickups, then delivers with one OTP; rider counts 1 delivery and the whole cash; each shop earns only on its part; admin and head office totals match; a second order where the pooja store rejects goes on with the flowers alone at the recomputed delivery charge | **22 / 22 passed**, no console errors |
| Pooja page, combined cart and combined order page: 1440 px, 390 px, and 360 px in Telugu; shop, rider and admin screens for pooja and combined orders | no errors, nothing wider than the screen |

**Fixed while testing**

| # | Found | Fix |
|---|---|---|
| 32 | The demo reset could not give one rider every part of a combined order: the "one active order per rider" rule counted each part | Migration 018: the rule counts trips (the lead order), not parts |
| 33 | An approved requested item survived the demo reset, so the next reset's request said "already in the list" | The reset removes items made from requests |
| 34 | On a 360 px phone in Telugu the third Pooja tab was cut off | The tabs share the width on phones |
| 35 | The UI test found no rider for the new order when run long after a demo reset | Not a defect: dispatch skips riders whose location is older than the allowed minutes, and the demo riders' locations had gone stale. Run `db:demo:reset` before `test:ui` |
| 36 | After a shop rejected its part of a combined order, the top of the customer's order page only said "0 of 1 shops confirmed" | The top now names the shop that could not take its part and says the customer does not pay for it |
| 37 | Pooja tab name and icon | Renamed to **Pooja Samagri / పూజ సామాగ్రి** with a temple icon (customer header, Pooja page, shop and admin apps) |

**Test data cleared (user request).** After testing, `npm run db:clear-test -- --yes` removed all test customers and orders and every rider except *Ramesh Goud (Test)*. All 17 shops stay with their menus, named "… (Test)". Every app was then opened on the cleared data (customer, shop, rider, city admin, head office): no errors, and the report check passed **416 / 416**. The city manager can remove test shops with **Remove test account** (migration 019).

**Product photos:** the pooja item photos are AI-generated pictures (from `F:\Images\pooja_items_telangana_ai_generated`). Replace them with real photos when you have them; each store can also upload its own.

---

## Round nine — 16 December 2026: order alerts, Telugu for riders and shops, cleaner home page

**What changed**

- **Order alerts on the phone (Web Push).** Shops get "New order", riders get "New order offer" (or "Order assigned to you" when the city team assigns them), with sound, vibration and a popup that stays until tapped, even when the app is closed or the phone is locked. Riders and shops turn it on from a strip at the top of the app or from Profile / Shop (on / off / test). Signing out stops alerts on that phone; a phone follows whoever signs in on it. Each offer / order alerts exactly once, even with several API processes (migration 016: `push_subscriptions`, `push_log`). Salaried riders see the cash to collect instead of "earn ₹0".
- **Telugu in the rider and shop apps.** "తెలుగు / English" button in the top bar and on the sign-in screens; every screen, button, message, status and timeline is translated (about 490 texts, in `shared/src/te.js`). The shop menu shows Telugu product and category names. Alerts arrive in the language the phone uses. The city admin and head office consoles stay English.
- **"Download the app"** button on the rider and shop sign-in screens (one tap on Android / computers, Share → Add to Home Screen steps on iPhone).
- **Customer home page, cleaner:** the moving price strip is gone (the slim delivery line stays); shorter banner text with three trust points; the top banner is about 25% shorter (390 px instead of 540 px on a computer), so the categories show on the first screen; one spacing and heading style for every section; a new **"Grow with LocalPhoolwala"** section (Sell with us → shop sign-up, Ride with us → rider sign-up, Open LocalPhoolwala in your town → WhatsApp); a company footer with Shop / Help / Partner with us links; a soft flower mark behind product photos while they load.

**Results**

| Test | Result |
|---|---|
| API end-to-end, now with test 29 (alerts on / off, a phone follows whoever signs in, each alert claimed once) | **29 / 29 passed** |
| Order alerts end to end in real Google Chrome: shop and rider turn alerts on → customer orders → the shop's phone shows "New order · Order PW-SDP-103310 · 1 item · ₹1,415" → the shop accepts → the rider's phone shows "New order offer · Sri Lakshmi Flowers → … · 0.3 km" | **passed** (delivered through Google's push service) |
| Screen-by-screen UI test | **47 / 47 passed**, no console errors |
| Smoke test, every screen of all five apps | **129 / 129 passed** |
| Phones, tablets and browsers, install checks | **145 / 145 passed** (after one fix, below) |
| Rider and shop apps in Telugu on a 360 px phone, every tab and both sign-in screens | no errors, nothing wider than the screen |
| Customer home page on 1880 px, 1366 px and 390 px screens, English and Telugu | no errors, nothing wider than the screen |

**Fixed while testing**

| # | Found | Fix |
|---|---|---|
| 29 | The rider app tried to vibrate for an offer that was already waiting when the app opened, before the rider had touched the screen; Chrome blocks that and logged a warning (iPhone SE screen test) | Vibrate only after the first tap; the phone alert itself still vibrates |
| 30 | The API did not start with the new alert library (it has no default export) | Import it by name |
| 31 | On a 360 px phone the "LocalPhoolwala" name ran under the new language button | The name shortens with "…" on very small phones |

**Not covered:** real iPhone alerts (need an https site and the app on the Home Screen, iOS 16.4+) and Samsung Internet alerts. Check them on the live site (see DEPLOYMENT.md).

---


**Date:** 15 December 2026 (eighth round: **busy-day load test** — 100 new customers and 336 orders in one day, **phones, tablets, browsers and "install as an app"**, home page tidy-up) · **Build:** all five apps + API from this repository · **Database:** local PostgreSQL, schema `phoolwala`, migrations 001–015

## Result

| Test | Result |
|---|---|
| **Busy day** (`npm run test:load`): 100 new customers sign up; **336 orders in one day** (309 Siddipet, 27 Gajwel, 92 fruit orders) across **all 17 categories** (18–20 orders each) and **all delivery slabs** (₹29 / ₹39 / ₹59 / ₹69, Gajwel ₹40). All five apps work at the same time: shops accept / reject / restock from their order screen, riders take or decline offers from their feed, the city admin cancels and assigns riders, customers cancel; 6 auto-cancels, 9 wrong-OTP attempts refused, 6 pooja price talks agreed and delivered, 10 daily-flower plan requests (6 activated), today's morning packs packed and delivered, end-of-day UPI ticks, rider cash hand-over and shop payments. Every number each app shows for the day (head office, 2 city admins, 10 shops, 7 riders, 100 customers) equals what the customers were billed | **51 / 51 checks passed** · 304 delivered, ₹2,75,550 sales · 30,870 API calls, average 14 ms, slowest 1.05 s · **0 server errors, 0 deadlocks** (final run, after the fixes below) |
| Report reconciliation after the busy day (390 orders, 108 customers): every bill, every money split and every report in every app recalculated independently | **833 / 833 checks passed** |
| API end-to-end, now with test 28 (a rider's "no" is not forever; two riders accepting different orders at once, 8 times) | **28 / 28 passed** |
| **Phones, tablets and browsers** (`npm run test:devices`): main screens of all five apps on iPhone SE, iPhone 15 Pro, iPad mini, Pixel 7, Galaxy S23 (Samsung Internet), Galaxy S9+, Galaxy Tab S4, 1366 laptop and 1920 monitor, in **Google Chrome 159** and **Microsoft Edge 159** | **61 / 61 device × app checks passed** — no errors, nothing wider than the screen |
| **Install as an app (PWA)**: manifest, PNG icons 192 / 512 / maskable (Android & Samsung round icons) / 180 (iPhone), service worker, and **Chrome's and Edge's own "can be installed" verdict** for all five apps; iPhone shows "Share → Add to Home Screen" steps | **84 / 84 checks passed** |
| Report reconciliation on the fresh demo world | **510 / 510 checks passed** |
| Browser test: real order through all five apps, pooja bargaining, fruits, subscription (home now shows the customer's own plan card) | **47 / 47 steps passed**, 0 console errors |
| Smoke test: every screen of all five apps | **129 / 129 screens passed** |
| Production build of all five apps | **Passed** |

### Defects found and fixed in round eight

| # | Where | Problem | Fix |
|---|---|---|---|
| 21 | Rider app · accept offer (busy moments) | Two riders accepting **different** orders at the same instant each withdrew the other's open offer, in opposite order → database deadlock → the rider saw "Something went wrong" (2 times in 335 orders) | Offers are withdrawn in one fixed order (migration 013); the API also retries a statement once if the database ever reports a deadlock |
| 22 | Dispatch · small city | A rider who declined an order was **never** offered it again. Gajwel has one rider: one "no" left the order waiting until the city admin noticed | A rider who said no is asked again after **3 minutes** (head-office setting "ask again after a no") — migration 013 |
| 23 | Database · busy moments | Rare deadlocks remained (hidden by the retry): full row locks on orders and riders blocked new offers/events pointing at them, and putting stock back after a cancel locked items in any order | Lighter "no key" row locks; stock always locked in product order — migration 014 |
| 24 | Rider app · decline | Declining locked the offer before the order, accepting did the opposite → rare deadlock | Every order action now locks the order first — migration 015. Final busy-day run: **0 deadlocks** |
| 25 | Shop, rider, city admin and head office apps · phones | **Could not be installed properly**: only an SVG icon, no service worker, no iPhone icon. Android Chrome / Samsung Internet would not offer "Install"; iPhone would show a blank icon | Real PNG icons in each app's own colour with SHOP / RIDER / ADMIN / HQ, maskable icon, iPhone icon, service worker (caches nothing — orders and money always live), and an "Install app" strip (one tap on Android / Samsung / computers, Share → Add to Home Screen steps on iPhone) |
| 26 | City admin · dashboard on phones | The page was **400–480 px wider than the phone**: the live map stretched the whole page, tiles sat two-across and were cut off | Console pages are one column that never grows past the screen (shared fix for city admin and head office) |
| 27 | Rider app · Today card on small phones | 14 px wider than iPhone SE / Galaxy S9+ screens | Card heading wraps; tiles may shrink |
| 28 | City admin / head office · date buttons on small phones | "Today / 7 days / 30 days / 90 days" 19 px wider than iPhone SE / Galaxy S9+ | Tighter buttons under 400 px |

Test-script fixes made on the way (not app defects): the load test now treats "Only 2 left" as a normal last-item race and builds a new cart; pooja dates start tomorrow (the app correctly refuses today); the install check runs in a normal browser profile (browsers never offer "Install" in incognito).

**Not covered by the automatic tests:** real Safari on a real iPhone (Firefox and Safari's WebKit engine are blocked from starting on this Windows computer by its security settings). Phone checks ran with each phone's screen, touch, pixel density and browser identity in Chrome and Edge. **Before launch, spend 5 minutes on one real iPhone** (Safari: open the customer site, add to home screen, place an order) and one real Samsung phone (Samsung Internet: install the rider app).

### Home page tidy-up (round eight)

Flowers first (banner → categories → first flower row), adverts spaced between flower rows, delivery charges folded into one line ("🛵 Delivery ₹29 – ₹69 by order size in Siddipet · See details"), and a customer with a plan sees **their own plan card** (next delivery, renew when ending, pay when a price is waiting) instead of the subscription advert.

### Defects found and fixed in round seven (subscriptions)

| # | Where | Problem | Fix |
|---|---|---|---|
| 17 | Database · renew | Renewing a 3-month plan was refused because the new start (after the old plan's end) was more than 45 days away | Renewals may start up to 200 days ahead |
| 18 | City admin · send price | When the shop's own app price × mornings was more than the price, the "shop gets per pack" box was filled with that price and the Send button stayed disabled | The box suggests a bulk rate that fits (75 % of the price per morning, or the shop's own price if lower) |
| 19 | Customer · plan page (phone) | The plan name wrapped into a narrow column next to the status | Header wraps under the status on small screens |
| 20 | City admin · report | Two-column cards ran past the page edge; the note at the top split into columns | Cards may shrink; the note is one paragraph |

### Defects found and fixed in round five

| # | Where | Problem | Fix |
|---|---|---|---|
| 13 | Customer · price talk page | Refreshing the page sent a signed-in customer to the sign-in screen, because the page did not wait for the sign-in to load | Waits for the sign-in; only a signed-out customer is sent to sign in |
| 14 | Customer · My orders (phone) | A long one-line list of item names (a 13-item pooja order) made the page 442 px wider than the phone | Grid rows may now shrink (all apps); found by the new smoke test |
| 15 | Customer · My orders and category pages | Original-look blocks inside app pages took a full screen of height, leaving a big empty gap | Inline blocks no longer use the whole-page height |
| 16 | Browser test | A test step could pass on a tab label instead of the real result | The step now checks the price's 48-hour validity in the request itself |

Round two found 2 more defects. Both are fixed and re-tested (see section 4). Round four fixed the rider online switch (it was silently locked during a delivery, and precise GPS timed out on computers).

The detailed tables below are from round two (₹50 flat fee and 6% commission); the money rules now in force are in [BUSINESS_RULES.md](BUSINESS_RULES.md).

---

## What changed in round two

| Area | Change |
|---|---|
| **Money** | Each city has a *delivery charge mode*. **City**: the whole delivery charge goes to the city and the commission is split by the city share %. **Shared**: the old model. Siddipet uses City mode with 6% commission and 50% share, so ₹100 of flowers → customer ₹150 · shop ₹94 · city ₹53 · head office ₹3. |
| **Rider app** | At the door: **💵 Cash received** / **📱 UPI received**, then the OTP. UPI shows a QR for the city's own UPI ID with the exact amount. Home screen **Today**: cash (count and ₹), UPI (count and ₹), total, delivery charges, **cash to hand over**. Salaried riders see "Collect ₹X" instead of "You earn ₹0". Earnings page splits cash and UPI. |
| **City admin** | New **Cash & UPI** page: one row per rider and an **All riders** total row for any dates. Columns: deliveries, delivery charges, cash, UPI, total, handed over, still with rider. Click a rider for their orders. *UPI to verify* tab where the manager ticks payments seen in the bank, with a count badge in the menu. CSV export. |
| **Head office** | The same Cash & UPI page for all cities with a city filter. The city editor has a *Delivery charge goes to* setting, city UPI ID and name, and a live ₹100 / ₹500 example for the chosen mode. |
| **Reports** | Cash and UPI shown separately everywhere. Cash in hand now counts **cash only**, since UPI is already in the city account. New on-screen check: *Cash + UPI collected = delivered sales*. |
| **Database** | Migration `005_delivery_to_city_and_collections.sql`: new mode-aware `fn_money_split`, `fn_agent_deliver(…, collected_via)`, `fn_agent_cash_in_hand`, `fn_admin_verify_upi`, `fn_report_collections`, cash/UPI in every report function, and constraints so a delivered order always records how it was paid. Migration `006` fixes the UPI ID check (see defect 11). |

## 1. API end-to-end tests — `npm run test:api`

The tests run against the live API with a throwaway city ("QA Test City") that is deleted afterwards.

| # | Scenario | Result |
|---|---|---|
| 1 | Head office signs in (wrong password refused) and opens two cities with fees; duplicate city code refused | ✅ |
| 2 | Head office creates city admins (manager and staff) | ✅ |
| 3 | Shops sign up. Sign-up outside every city is refused. Pending shops cannot open. Staff cannot approve. Another city's admin cannot see the shop. Reject needs a reason. Approve twice is refused. | ✅ |
| 4 | Shops build menus from the master catalogue (price 0 refused) and open | ✅ |
| 5 | Partners sign up, get approved, go online (location required). A pending partner cannot go online. | ✅ |
| 6 | Customers register (duplicate and bad numbers refused) and save an address with a map pin | ✅ |
| 7 | "Rose Bouquet" lists every nearby approved shop with price, distance and time, nearest first | ✅ |
| 8 | Cart quote: 2 × ₹500 + 4 × ₹35 = ₹1,140 + ₹50 = ₹1,190. Minimum order, stock limit, closed shop and someone else's address refused. | ✅ |
| 9 | Full order (shared mode): split frozen (commission 114, shop 1,026, partner 40, platform 124, city 86.80, HQ 37.20) → offers → accept race → pickup → wrong OTP refused → **delivering without choosing cash/UPI is refused** → "card" refused → **cash** recorded | ✅ |
| 10 | Customer cancels before the shop accepts → stock returns | ✅ |
| 11 | Shop rejects with a reason → stock returns; OTP hidden | ✅ |
| 12 | Offers expire → round 2; staff assigns a partner by hand; delivered with **UPI** | ✅ |
| 13 | Shop does not answer in 10 minutes → cancelled by the system | ✅ |
| 14 | Nobody online → "no partner" alert; admin cancels after the shop accepted | ✅ |
| 15 | **Race:** two customers buy the last bunch at the same moment → exactly one succeeds | ✅ |
| 16 | **Race:** two partners accept the same order at the same moment → exactly one gets it | ✅ |
| 17 | Head office changes the fee to ₹60 → new orders use it, old orders keep ₹50. This also caught defect 12. | ✅ |
| 18 | Reports for every role add up to the rupee; cash + UPI = sales; **rider cash in hand counts cash orders only** | ✅ |
| 19 | Settlements: rider hands over cash (more than held is refused, staff refused); city pays the shop | ✅ |
| 20 | Security: tokens of one app refused by the others; no cross-shop or cross-city reads | ✅ |
| 21 | **Cash & UPI page:** rider rows and the all-riders total match the order rows; the other city sees nothing; head office sees the same totals; **UPI verify** works for the manager only (staff 403, other city 404, a cash order 409), can be undone, and the "not verified" amount moves | ✅ |
| 22 | **City keeps the delivery charge:** head office switches the city to City mode (bad UPI ID refused, unknown mode refused); ₹100 example = shop 94 / partner 0 / city 53 / HQ 3; a new order freezes City mode while old orders keep Shared; the rider gets the city UPI ID; after a UPI delivery, today's UPI count and amount go up while **cash in hand and earnings do not change**; timeline says "UPI received ₹…" | ✅ |
| 23 | **Launch pricing:** delivery charge by order size with exact edges (₹250 → ₹29, ₹250.01 → ₹39, ₹1,000 → ₹59, above → ₹69); bad slab lists refused; 0% commission → shop keeps all the flower money | ✅ |
| 24 | **Shop photos:** fake image refused; item must be on the menu; customers see each shop's own photo; the city team warns (reason required, other city 404, shop 401) → photo hidden; new upload clears the warning | ✅ |
| 25 | **Pooja bargaining:** 3 ready-made lists; bad date / time / someone else's address / empty list refused; request goes to this city's team only; suspended and rejected shops cannot be chosen; price above the full total refused; counter-offers must be below the price and ≥ 70 %; the team cannot go below the customer's offer (use Accept) or above its last price; after 2 counters the next price is FINAL; accept → order for the chosen shop (accepted, COD, discount, pooja day), **no rider offers**, admin assigns, delivered with OTP; team accepts the customer's price; cancelling a pooja order returns no stock; decline, cancel, 48-hour expiry and passed pooja day close the talk | ✅ |
| 26 | **Fruits:** a fruit shop signs up, sees only fruits, the customer buys fruits from it | ✅ |
| 27 | **Daily pooja flowers:** request, call, price, UPI / cash, activate, skip, morning drops, reports, shop payment, stop with refund, renew, decline | ✅ |
| 28 | **Busy moments:** both riders say no → nobody asked at once → asked again after the 3-minute wait; two riders accept different orders at the same instant 8 times → never an error | ✅ |

## 2. Demo world and report reconciliation — `npm run db:demo:reset` then `npm run db:verify`

The demo seed uses the same API calls the apps make:

- **Siddipet:** ₹50 delivery charge → city, 6% commission (3% / 3%), riders salaried (₹0), UPI `siddipet.phoolwala@sbi`
- **Gajwel:** ₹40 fee, ₹40 to the freelance partner, 10% commission, 70% city share, UPI `gajwel.phoolwala@sbi`
- 3 city admins, 7 shops (1 pending), 8 riders (1 pending), 8 customers
- 52 orders over 14 days covering every outcome, including 4 live. Payment at the door: 28 cash and 14 UPI. Most customers pay the way they chose, and a few switch.
- UPI payments older than 2 days are already ticked *verified* by the managers; newer ones are left to verify
- 5 cash hand-overs and 4 payouts (Siddipet shops; the Gajwel freelance partner)

The browser tests then added 4 delivered orders.

`verify-reports.js` reads the raw tables, recalculates everything in plain JavaScript (both money modes), signs in to **every** account, and compares:

| Area | Checks | Result |
|---|---|---|
| Every order: lines, bill, split in its own mode, fee in force when placed, mode and partner pay match the city, cash/UPI recorded on every delivered order, timeline. Per city: "city keeps every delivery charge" and "head office gets 50% of commission only". | 9 (56 orders) | PASS |
| Head office: totals (incl. cash, UPI, UPI not verified), dashboard, day by day, city, shop and partner rows | 32 | PASS |
| Head office **Cash & UPI** page, all cities | 9 | PASS |
| Siddipet: head-office filter, city row, manager, staff, dashboards, settlements, **Cash & UPI page** (every rider row + total) | 105 | PASS |
| Gajwel: the same views | 63 | PASS |
| Shop app × 6: orders, sales, commission at the city's rate (6% / 10%), earnings, paid, still to pay | 60 | PASS |
| Rider app × 7: deliveries, earnings = partner pay × deliveries, cash, UPI, cash + UPI orders = deliveries, cash in hand, and the home-screen **Today** card (deliveries, cash, UPI, delivery charges, cash to hand over) | 84 | PASS |
| Customer app × 8: orders, bill totals, no commission shown | 24 | PASS |
| **Total** | **386** | **ALL PASS** |

### The numbers, so you can check by hand (all delivered orders, after the browser tests)

| | Siddipet (city mode) | Gajwel (shared mode) |
|---|---|---|
| Orders / delivered | 53 / 43 | 3 / 3 |
| Flowers (items) | ₹48,620.00 | ₹1,785.00 |
| Delivery charges | 43 × ₹50 = ₹2,150.00 | 3 × ₹40 = ₹120.00 |
| **Customers paid** | **₹50,770.00** | **₹1,905.00** |
| Commission | 6% = ₹2,917.20 | 10% = ₹178.50 |
| → Shops get | ₹45,702.80 | ₹1,606.50 |
| → Riders get per delivery | ₹0.00 (salaried) | ₹120.00 (₹40 × 3) |
| → **City gets** | **₹3,608.60** = ₹1,458.60 (3%) + ₹2,150.00 delivery | ₹124.95 (70% of ₹178.50) |
| → **Head office gets** | **₹1,458.60** (3%) | ₹53.55 (30%) |
| Check: shops + riders + city + HQ | ₹50,770.00 ✅ | ₹1,905.00 ✅ |
| 💵 Paid in cash | 31 orders · ₹35,260.00 | 1 order · ₹385.00 |
| 📱 Paid by UPI | 12 orders · ₹15,510.00 (all verified) | 2 orders · ₹1,520.00 (₹195 not verified yet) |
| Check: cash + UPI | ₹50,770.00 ✅ | ₹1,905.00 ✅ |

Riders, all time (cash in hand = cash − handed over; UPI never counts):

| Rider | Deliveries | Earned | 💵 Cash | 📱 UPI | Handed over | Cash in hand |
|---|---|---|---|---|---|---|
| SDP-D001 Ramesh Goud | 14 | ₹0 | ₹15,300 | ₹4,900 | ₹15,300 | ₹0 |
| SDP-D002 Srikanth Reddy | 10 | ₹0 | ₹5,405 | ₹1,680 | ₹3,100 | ₹2,305 |
| SDP-D003 Mahesh Yadav | 10 | ₹0 | ₹8,775 | ₹6,260 | ₹8,700 | ₹75 |
| SDP-D004 Naveen Kumar | 2 | ₹0 | ₹2,945 | ₹0 | ₹2,900 | ₹45 |
| SDP-D006 Praveen Rao | 7 | ₹0 | ₹2,835 | ₹2,670 | ₹0 | ₹2,835 |
| GJW-D001 Suresh Naik | 3 | ₹120 (₹80 paid) | ₹385 | ₹1,520 | ₹300 | ₹85 |

Shops, Siddipet (6% commission):

| Shop | Delivered | Flower sales | Commission | Shop earning | Paid |
|---|---|---|---|---|---|
| SDP-S001 Sri Lakshmi Flowers | 13 | ₹12,180.00 | ₹730.80 | ₹11,449.20 | ₹5,600.00 |
| SDP-S002 Rajarajeshwari Pushpalayam | 14 | ₹14,735.00 | ₹884.10 | ₹13,850.90 | ₹8,300.00 |
| SDP-S003 Gulabi Garden Florists | 4 | ₹7,745.00 | ₹464.70 | ₹7,280.30 | ₹0.00 |
| SDP-S004 Venkateshwara Flower Mart | 7 | ₹9,850.00 | ₹591.00 | ₹9,259.00 | ₹5,500.00 |
| SDP-S005 Mallepula Kotha | 5 | ₹4,110.00 | ₹246.60 | ₹3,863.40 | ₹0.00 |

The demo is random, so these figures change after every `db:demo:reset` and when you place orders yourself. `npm run db:verify` re-checks everything at any time.

## 3. Browser test — `npm run test:ui`

Runs in Google Chrome against the built apps: phone size for customer, shop and rider, desktop for the consoles. Screenshots are in `tests/ui/screenshots/`.

| # | Step | Result |
|---|---|---|
| 1 | Customer: "Use my current location" → Siddipet home, "Delivery ₹50" | ✅ |
| 2 | Customer: Rose Bouquet → every nearby shop with price, distance and time | ✅ |
| 3 | Customer: add → sign in → cart shows **Delivery fee ₹50** | ✅ |
| 4 | Customer: place order (cash on delivery) → order page with OTP | ✅ |
| 5–6 | Shop: sees the order → Accept → offers go to the nearest riders | ✅ |
| 7 | Rider: offer shows **"Collect ₹…"** (salaried rider, no "You earn ₹0"), distances, countdown → Accept | ✅ |
| 8 | Shop: "rider is coming" → Packed & ready | ✅ |
| 9 | Rider: Picked up → *Delivered* is **locked** until cash or UPI is chosen → **UPI received** shows the QR for `siddipet.phoolwala@sbi` with the amount → customer pays cash instead → QR disappears | ✅ |
| 10 | Rider: OTP → **"Cash received · Delivered"** → "Delivered! ₹… cash collected" | ✅ |
| 11 | Rider home **Today**: cash tile, UPI tile, total, delivery charges, **cash to hand over** | ✅ |
| 12 | Customer: Delivered + Rate. The order shows paid by cash, rider ₹0, city = 3% + ₹50, HQ = 3%. | ✅ |
| 13 | Rider: Earnings → "Collected from customers" (cash / UPI / total), "salaried rider" | ✅ |
| 14 | Shop: menu and earnings | ✅ |
| 15–18 | City admin: dashboard, order detail with split, pending shop review, partners / settlements / customers | ✅ |
| 19 | City admin **Cash & UPI**: rider rows, **All riders** total, today's order shows 💵 Cash; click a rider → their orders | ✅ |
| 20 | City admin: manager ticks a UPI payment **Verified** → it leaves the *UPI to verify* list | ✅ |
| 21 | City admin: 30-day report, all **7** on-screen reconciliation checks ✅ | ✅ |
| 22 | City admin settings: ₹50.00, "City keeps the whole delivery charge", city UPI ID | ✅ |
| 23 | Head office dashboard | ✅ |
| 24 | Head office city editor: fee 50, mode = City, UPI ID set, live example "₹150 · shop ₹94 · partner ₹0 · city ₹53 · head office ₹3" | ✅ |
| 25 | Head office reports, all on-screen checks ✅ | ✅ |
| 26 | Head office **Cash & UPI**: all cities (Partner pay column shown because Gajwel pays per delivery) → filter Gajwel | ✅ |
| 27 | Head office: admins, catalogue, orders, shops, partners, settings, activity log | ✅ |

## 4. Defects found during testing — all fixed and re-tested

Round two:

| # | Defect | Fix |
|---|---|---|
| 11 | Saving a city with a UPI ID failed with a server error: PostgreSQL regular expressions allow at most 255 repeats, and the check used `{2,256}` | Migration `006_fix_upi_id_check.sql` (2–64 characters before the `@`); same rule in the API |
| 12 | The head office editor sends back the saved city, which includes `upi_id: null` for cities without one, and the API refused it, so **no city without a UPI ID could be edited** | The API accepts an empty or missing UPI ID |

Round one (unchanged): 1 per-city shop/partner codes · 2 form labels linked to inputs · 3 tab buttons `type="button"` · 4 `db:demo:reset` script · 5 compact customer header on phones · 6 shorter product photo on phones · 7 form grid alignment · 8 order detail columns · 9 realistic times for today's demo orders · 10 reconciliation checks every admin.

## 5. Known limitations and next steps

| Area | Now | Recommended next |
|---|---|---|
| UPI | The rider shows a QR for the city UPI ID; the manager verifies against the bank statement by hand | A payment gateway or UPI collect API that confirms each payment automatically, so manual verification is no longer needed |
| Rider salary | Riders get ₹0 per delivery in Siddipet; salaries are paid outside the app | If you add an incentive, set "Partner pay" for the city. It comes out of the city's delivery charge and the app tracks what is due. |
| Gajwel model | ₹40 fee = ₹40 partner pay, so the platform earns only the commission there | Decide whether Gajwel also moves to City mode with its own riders |
| Notifications | In-app ring on shop and rider screens (polling) | SMS / WhatsApp, push notifications |
| Customer sign-up | Mobile + password, number not verified | OTP by SMS |
| Rider GPS | Shared while the rider app is open | Android app wrapper for background location |
| Maps | Public OpenStreetMap tiles | Paid tile provider before launch (see DEPLOYMENT.md) |
| Not tested | Real phones on mobile data, many users at once, scanning the QR with a real UPI app | A pilot week in Siddipet with 2–3 shops and riders. Scan the QR once with PhonePe / GPay / Paytm to confirm the city account name shows correctly. |

## How to re-run

```bash
npm run dev:api                       # terminal 1
npm run db:migrate                    # applies 005 and 006 on an existing database
npm run test:api                      # API tests (cleans up after itself)
npm run db:demo:reset                 # fresh demo world (Siddipet city mode, Gajwel shared mode)
npm run build && npm run preview      # terminal 2: built apps on 6101–6105
npm run test:ui                       # browser test, screenshots in tests/ui/screenshots
npm run db:verify                     # reconcile every report
```
