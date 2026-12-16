# Business rules

Every rule below runs inside PostgreSQL (`backend/migrations/002_business_logic.sql` to `009_shop_photo_warnings.sql`), so all five apps follow exactly the same logic.

## Cities (franchises)

- Each city has a centre point and a **service radius** (default 15 km). A customer, shop or partner belongs to the city whose circle they are in.
- Head office sets each city's money rules in the Head Office app under **Cities & fees**:

| Setting | Siddipet now | Gajwel (demo) |
|---|---|---|
| Delivery fee (customer pays per order) | **By order size:** ₹1–₹250 → **₹29** · ₹251–₹500 → **₹39** · ₹501–₹1,000 → **₹59** · above ₹1,000 → **₹69** | ₹40 flat |
| Delivery charge goes to | **City** (own salaried riders) | Shared (freelance partners) |
| Partner pay per delivery | ₹0 (riders are on salary) | ₹40 |
| Commission on flowers | **0% for launch** (shops keep 100%) | 10% |
| City share | 50% of the commission (used once head office turns commission on) | 70% of platform income |
| City UPI ID (shown as a QR by riders) | siddipet.phoolwala@sbi | gajwel.phoolwala@sbi |
| Minimum order (flowers only) | ₹99 | ₹99 |
| Shops shown to a customer within | 8 km | 8 km |
| Partners offered an order within (of the shop) | 6 km | 6 km |

- **Delivery charge by order size (slabs).** The charge is chosen by the *flowers total* (before delivery) and frozen on the order. Head office edits the slabs in **Cities & fees → Delivery charge by order size**: up to 10 slabs, limits must go up, the last slab has no upper limit ("above"). A city with no slabs uses its one flat fee. Customers see the slabs on the home page (top strip and the *Delivery charges in Siddipet* card), on every product page, and in the cart (their slab is highlighted).
- **Commission at launch is 0%.** Head office can raise it later in the same screen (for example 6% with a 50% city share = 3% city + 3% head office); new orders use the new rate, old orders keep theirs.
- Every change to a fee is recorded with who changed it and when (fee history), and it applies only to **new** orders. Each order keeps the numbers it was placed with.
- A city can be **paused**, which stops new orders and new sign-ups there.
- City admins come in two roles. A **manager** approves shops and partners and records cash deposits and payouts. **Staff** can watch and manage orders (including assigning a partner by hand) but cannot approve anyone or move money.

## Money on every order

Each city has a **delivery charge mode**, chosen by head office:

- **City** (`franchise`): the city runs its own salaried riders, so the whole delivery charge goes to the city. The commission is split between the city and head office.
- **Shared** (`shared`): freelance partners get a fixed pay per delivery. The rest (commission + delivery charge − partner pay) is split between the city and head office.

These numbers are frozen on the order when it is placed, including the mode:

```
items total           = Σ (shop's price × quantity)
total (customer pays) = items total + delivery fee
commission            = items total × commission %                 (rounded to the paisa)
shop earning          = items total − commission
partner earning       = partner pay
platform income       = commission + delivery fee − partner pay

City mode:
  city earning        = commission × city share % + delivery fee − partner pay
  head office earning = commission − commission × city share %
Shared mode:
  city earning        = platform income × city share %
  head office earning = platform income − city earning
```

A database check makes sure **shop + partner + city + head office = total** on every order, in both modes.

**Worked example: Siddipet now (city mode, 0% commission, delivery by order size, ₹0 partner pay)**

| Flowers | Customer pays | Shop gets | Rider | City gets | Head office gets |
|---|---|---|---|---|---|
| ₹100 | **₹129** | ₹100 | ₹0 | **₹29** (delivery) | ₹0 |
| ₹500 | **₹539** | ₹500 | ₹0 | **₹39** | ₹0 |
| ₹1,200 | **₹1,269** | ₹1,200 | ₹0 | **₹69** | ₹0 |

If head office later sets 6% commission with a 50% share: ₹500 of flowers → customer ₹539 · shop ₹470 · city ₹54 (₹15 + ₹39) · head office ₹15.

**Worked example: Gajwel (shared mode, 10% commission, 70% share, ₹40 delivery, ₹40 partner pay)**

| Flowers | Customer pays | Shop gets | Partner | Platform income | City (70%) | Head office (30%) |
|---|---|---|---|---|---|---|
| ₹500 | **₹540** | ₹450 | ₹40 | ₹50 | ₹35 | ₹15 |

If a city in city mode ever gives riders a per-delivery incentive, set "Partner pay". It is paid out of the city's delivery charge, and head office's share does not change.

## Payment at the door: cash or UPI

- The customer picks *Cash on delivery* or *UPI on delivery* when ordering. The rider records **what actually happened** at the door, because people sometimes switch.
- Rider app, step 1: tap **💵 Cash received** or **📱 UPI received**. Step 2: enter the customer's 4-digit OTP. The *Delivered* button stays locked until both are done.
- **UPI received** shows a QR for the **city's own UPI ID** with the exact order amount and the order number as the note. The money goes straight to the city's bank account and never to the rider's personal UPI.
- **Cash** stays with the rider until it is handed over at the city office. **UPI never counts as cash in hand.**
- The rider's home screen shows **Today**: cash (orders and ₹), UPI (orders and ₹), total collected, delivery charges included in it, and **cash to hand over**.
- City admin, **Cash & UPI** page: one row per rider plus an **All riders** total row for any date range (by delivery date). Columns: deliveries, delivery charges, cash, UPI, total collected, cash handed over, and cash still with the rider. Click a rider to see each order with how it was paid and when. CSV export is available.
- The city **manager** ticks each UPI payment **Verified** after seeing it in the city bank statement. A *UPI to verify* tab and a count in the menu show what is left. Staff can see verification status but cannot change it.
- Head office sees the same Cash & UPI page for every city, with a city filter.

Reports count money from **delivered** orders only. Orders are counted on the day they were placed (Indian time).

## Order lifecycle

```
placed ──shop accepts──▶ accepted ──shop packs──▶ ready ──partner picks up──▶ picked_up ──OTP──▶ delivered
   │                        │                       │
   ├─ customer cancels      ├─ admin cancels        └─ admin cancels
   ├─ shop rejects (reason) │
   └─ no answer in 10 min → cancelled automatically
```

- **Placing an order:** all items come from one shop. The shop must be approved, switched to Open and within its hours, and the customer's address must be inside the shop distance. Stock is checked and taken off at once with row locks, so two customers can never both buy the last bunch.
- **Cancelling:** the customer can cancel only while the order is waiting for the shop. After that only the city admin or head office can cancel, and must give a reason. Cancelling or rejecting puts the stock back.
- **Delivery OTP:** each order has a 4-digit code that only the customer sees. The partner must type it to finish the delivery, so a delivery cannot be marked done without the customer. Shops never see the OTP or the customer's phone number.
- **Payment:** cash or UPI on delivery. Marking an order delivered also records the money as collected by the partner.
- **Rating:** the customer can rate the shop and the partner once, after delivery.

## Dispatch to delivery partners

1. When the shop accepts, the order is offered to the **nearest 3** partners who are approved, online, not on another delivery, within 6 km of the shop and whose location is fresh (shared in the last 10 minutes).
2. Each offer lasts **60 seconds**. The first partner to accept gets the order; the others' offers are withdrawn. Simultaneous accepts are safe (row lock), so only one partner can win.
3. If everyone declines or the time runs out, the next round goes to the next-nearest partners. If no one is free, the order shows **"No partner free"** to the city admin, and the system keeps retrying.
   A partner who said **no** is asked again after **3 minutes** if nobody else has taken the order. In a small city with one or two riders, a single "no" must not leave the order waiting until someone notices.
4. The city admin can **assign a partner by hand** at any time before pickup.
5. A partner can carry one order at a time and cannot go offline during a delivery.

These timings are set by head office under **Settings**: shop accept limit 10 min, offer length 60 s, batch size 3, location freshness 10 min, ask again after a "no" 3 min, riding speed 20 km/h for time estimates.

## Settlements

- **Cash in hand** (per rider) = **cash** collected on delivered orders − cash handed over at the city office. UPI payments are not included, because they are already in the city account.
- **To pay a shop** = shop earnings on delivered orders − payouts made.
- **To pay a partner** = partner earnings − payouts made.
- Only the city manager can record deposits and payouts, and never more than is held or owed.

## Removing a shop or delivery partner

- The **city manager** can remove a shop or rider that has **no orders, price requests, subscriptions, payouts or cash hand-overs**. Its menu, item requests and phone alerts go with it, and the activity log keeps who removed it and why. An account with any money history cannot be removed, because the books must keep it: suspend it instead.
- The "(Test)" shops and rider kept for trying the apps before launch are removed this way once real local shops and riders have joined. The button reads *Remove test account* when the name ends in "(Test)".

## Codes

- Shops get codes like `SDP-S001` and partners like `SDP-D001`, numbered per city.
- Orders are numbered `PW-<city code>-<running number>`, for example `PW-SDP-100144`.

## Prices and photos customers see

- **Home page = the original LocalPhoolwala front page** (header with search, తెలుగు button, Track order, Cart; Flowers / Fruits / Shops / Events tabs; toran; turning pooja-plate hero; All Flower Categories; season banner such as *Lord Ayyappa Season Flowers*; one row per main category; call and WhatsApp buttons; "Get the app" banner).
- Every flower on the home page, category and search lists shows the **lowest price among the shops near the customer** that are open and have stock (shop A ₹10, shop B ₹20, shop C ₹30 → **₹10**). Tapping it opens the compare page with every shop's price, distance, time and photo.
- Lists use the general catalogue photo. On the compare page each shop row shows **that shop's own photo** of the flower (Shop app → Menu → Edit → *Take / upload photo*, JPG/PNG/WebP up to 5 MB, checked to be a real image). If no shop has a photo yet, the catalogue photo is shown and marked *Sample photo*.
- **City team checks the photos.** City admin → Shops → a shop → *Flower photos* shows every photo the shop uploaded. *Warn shop* (damaged or wilted flowers, blurry, wrong flower, internet picture) hides that photo from customers at once and shows the warning to the shop in its menu. A new upload by the shop clears the warning; the team can also clear it by hand. Every warning is in the shop's review history.
- Season banners (Karthika Masam for Lord Shiva, Lord Ayyappa season) show only between their dates (`apps/customer/src/site/banners.js`).

## Fruits and the kinds of shop

- Like the live LocalPhoolwala site, the customer app has a **Fruits** tab next to Flowers (and a green *Fresh fruits are here* banner on the home page). 37 fruits from the live site, with their photos and Telugu names, in 5 groups: Daily, Seasonal, Pooja, Exotic, Gift baskets & trays.
- Every shop is **a flower shop, a fruit shop or a pooja store**. The owner chooses this when registering in the shop app; the city admin sees it when approving (Shops → *🌸 Flower shops / 🍎 Fruit shops* filter).
- After sign-up, a fruit shop's *Add items* list shows **all the fruits** and nothing else; the owner picks the fruits they sell and sets their own price and stock. A flower shop sees only flowers. The database refuses any other mix, and the type cannot change while the menu has items.
- Fruit cards show the lowest price among nearby **fruit** shops, the same as flowers. Fruits sold by weight are priced per ½ kg (2 = 1 kg).
- Flowers, fruits and pooja items can now be bought in one checkout with one delivery (see *One delivery from several shops* below). Delivery charge, commission, riders, cash / UPI and reports work the same for every kind of shop.
- Head office → *Catalogue* has a 🌸 Flowers / 🍎 Fruits switch to add and edit fruits and fruit categories (new units: dozen, tray).

## Pooja stores

- A third kind of shop: **pooja store**. It sees only pooja items; flower and fruit shops cannot list them. The database enforces this.
- Every pooja item has an **MRP**. A store sets its own price, but never above the MRP. Head office cannot lower an MRP below a price a store already charges.
- Picking an item from the company list puts it live straight away, at the store's price within the MRP.
- **A new item** that is not in the list is a request to the city admin, with name, category, unit, MRP, the store's price and an optional photo.
  - It reaches customers only after approval.
  - On approval it becomes a new list item, or "same as" an item already in the list.
  - On rejection the store sees the reason.
  - A store can have at most 20 open requests, and cannot ask for an item that is already in the list.
- Customers find pooja items under **Pooja**:
  - all items, each shown once with the lowest nearby price;
  - ready kits, with what is inside each;
  - pooja stores.

## One delivery from several shops (combined order)

- One cart can hold items from **up to 3 shops** (flowers, pooja items and fruits). The shops must be within **4 km** of each other. Both limits are head-office settings: `group_max_shops` and `group_max_spread_km`.
- Checkout makes **one order per shop**, joined in one group, with one address, one payment choice and **one OTP**.
- **Delivery charge:** one charge, using the normal size slab on the whole basket. It sits on the **lead** order, which also carries the rider's pay. The other parts have no delivery charge.
- **Commission** is per shop, on that shop's own items. Each shop sees and packs only its own part.
- **Rider dispatch:**
  - Riders are offered the trip once every shop has accepted.
  - The rider who accepts (or is assigned) gets every part.
  - The rider picks up at each shop, and can deliver only after every part is picked up. All parts are delivered together with the one OTP.
  - A rider has one trip at a time.
- **If one shop rejects, times out or is cancelled by the city team:**
  - the rest of the order goes on;
  - the lead moves if needed;
  - the delivery charge is recomputed on what is left.
- The **customer** can cancel the whole order only while no shop has accepted it.
- UPI for a combined order is one payment: verifying one part verifies all.
- Reports count a combined order as **one delivery** for the rider.

## "Big pooja? Get your price" (bargaining)

For big poojas and functions the price is agreed by talking, not taken from a shop's menu.

1. **The customer sends a list.** It starts from the *Lord Ayyappa* banner → **God's Seasonal Flowers** → *🪔 Big pooja? Get your price*. There are ready-made lists (**Ayyappa Padi Pooja** 13 items, **Satyanarayana Vratham** 9, **Gruhapravesam** 8), and *Wedding, function or other pooja* for the customer's own list; the same cards are on Functions and Weddings. The customer changes amounts, adds flowers, writes items in their own words (for example coconuts), adds a note, and picks a saved address, a day (**tomorrow up to 60 days ahead, never today**) and a time. Nothing is paid at this point.
2. **Only the city team sees it** (City admin → *Price requests*, with a count in the menu and on the dashboard). Shops never receive it directly. The team sees the customer's phone and the city's approved shops nearest to the customer, with call buttons and each shop's app prices for those items.
3. **The team calls a shop and sends one price.** The price covers the chosen shop, every line with its quantity and unit price (handwritten lines are allowed), and the delivery charge, which defaults to the city's slab. The price sent can be below the full total; the difference is a *bargain discount*. It can never be above the full total, or above the team's last price. A price is open for **48 hours**.
4. **The customer can bargain 2 times.** A counter-offer must be below the team's price and at least **70 %** of it, rounded up (₹10,000 → at least ₹7,000).
5. **The team answers.** It can accept the customer's price, send a new price, or send a **🔒 FINAL** price. After a final price the customer can only accept or cancel. After the customer's **2nd** counter-offer, the team's next price is always final.
6. **Accept → order.** When the customer accepts (or the team accepts the customer's price), a normal order is created:
   - It goes to the chosen shop, already *Preparing* (agreed by phone), cash on delivery, for the pooja day and time.
   - Items total = Σ lines − bargain discount. The usual commission rules apply; the city keeps the delivery charge.
   - No stock is taken from the shop's app menu, and none is given back if the order is cancelled.
7. **The city admin chooses the rider.** Pooja orders are **never offered to riders automatically**; the admin picks a free rider (*Assign rider*). The rest is the usual flow: shop packs → rider picks up → customer's OTP → delivered.
8. **Closing:** the customer can cancel any time before accepting; the team can decline with a reason. A talk expires if a price is not answered in 48 hours, or if the pooja day passes.

Request numbers look like `PR-SDP-120`. Pooja orders show 🪔 and the pooja day in every app.

## Daily pooja flowers — monthly subscription

Customers get fresh pooja flowers at the door every chosen morning, paid in advance for the period.

**What the customer chooses** (customer app → home advert "Daily pooja flowers", the Daily Pooja category, or Account):
- **Pack:** Small (marigold + roses), Medium (marigold, roses, jasmine buds, tulasi) or Large (more flowers, jasmine string, chamanthi, tulasi). Or **"choose my own flowers"** from the everyday pooja flowers, leaves and garlands.
- **Days:** every day, Mon–Sat, Fri & Sun, or any weekdays.
- **Morning time:** 6–7 am, 7–8 am or 8–9 am.
- **Period:** 1 month (the chosen weekdays in the next 30 days), or 3 months (90 days) at **5 % off**.
- **Start:** from tomorrow, up to 45 days ahead.
- **Address:** one of their own saved addresses in an active city.
- **Call me:** tick "Please call me", and add a note if they like.

**Estimated price:** each flower at the average price of the city's approved flower shops (the catalogue price if no shop sells it) × the number of mornings, less 5 % for 3 months, rounded to ₹10. It is only an estimate. The customer pays nothing when sending the request.

**Steps:**
1. **Request.** The customer sends it. A customer can have at most 3 requests waiting at once.
2. **Call.** The city team calls the customer if they asked, then taps "I called". A customer can also ask for a call later, from the plan page.
3. **Price.** The team sends:
   - the price for the whole period;
   - the **shop** that makes the packs (approved flower shop of the city);
   - what the **shop gets per pack**;
   - the morning **rider**, which can be chosen later.

   The shop's money × mornings can never be more than the price. The price can be changed until the customer pays.
4. **Payment.** The customer sees the city's UPI QR. They either:
   - pay by UPI and type the UTR (transaction number), or
   - choose "I will give cash".

   If the team takes cash in person first, it can activate straight from "price sent".
5. **Activation.** The team checks the money (UTR in the city account, or the cash) and activates. One delivery is planned for every chosen morning, from the start day, or from tomorrow if the start day has passed.
6. **Every morning:**
   - the shop sees its packs and a "keep ready" list in **Daily packs**, and taps **Packed**;
   - the rider sees **Morning subscription drops** (already paid, nothing to collect) and taps **Delivered**;
   - the team can correct any day to delivered or missed;
   - drops not marked by the next day become **missed** automatically.
7. **Skip a day.** The customer can skip any coming morning **until 8 pm the evening before**. Every skipped morning is **added at the end**, so nothing is lost. A skip can be undone the same way.
8. **End.**
   - **Finished:** after the last morning the plan becomes "finished". The customer can **renew** for 1 or 3 months, and the renewal starts the day after the plan ends.
   - **Stopped:** only the city **manager** can stop an active plan, with a reason and money back. The page shows a fair amount: mornings left × price per morning.
   - **Cancelled or declined:** the customer can cancel before paying; the team can decline any time before activation.

**Money:**
- The customer pays the **city**.
- The shop earns its pack money only for **delivered** packs. The manager pays shops from Daily flower plans → Report & shop dues → "Pay shop", and cannot pay more than is due.
- The city keeps: price − shop money − money back.
- Subscription money is separate from order commission and settlements.

**Who sees what:**
- **Customer:** never sees the shop's pack money. Sees the shop and rider names once the plan is active.
- **Shop:** never sees the customer's phone number.
- **City admin:** Daily flower plans (tabs: New, Price sent / paid, Active, Ending in 5 days, Closed), Morning drops (today / tomorrow), Report & shop dues, a dashboard tile, and a section on **Reports**.
- **Head office:** Daily flower plans for every city, with a city dropdown, and the subscription report with a by-city table, also on **Reports**.
