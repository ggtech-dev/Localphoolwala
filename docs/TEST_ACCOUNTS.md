# Demo accounts (local test data only)

> **Current local data (16 December 2026): test activity cleared.** `npm run db:clear-test -- --yes` removed every test customer and order and every rider except **Ramesh Goud (Test), 9000020001 / Agent@1234**. All shops below are kept with their menus, renamed with **"(Test)"** at the end (for example *Sri Lakshmi Flowers (Test)*). The customer accounts listed further down no longer exist: sign up a new customer in the customer app, or run `npm run db:demo:reset` to bring the full demo world back. When real local shops have joined, the city manager removes each test shop in **City admin → Shops → the shop → Remove test account**; the test rider is removed the same way under Delivery partners. Only an account with no orders or payments can be removed; otherwise suspend it.


These are created by `npm run db:demo` / `npm run db:demo:reset` on the **local** database. They are test data and do not exist anywhere else. Never create them on the live database.

Start everything with `npm run dev`. Then open each app in its own browser, or use a private window per app, because the logins are kept separately per app.

## Head office — http://localhost:6105

| Email | Password |
|---|---|
| super@phoolwala.test | Super@1234 |

(The head-office login comes from `SUPER_ADMIN_EMAIL` / `SUPER_ADMIN_PASSWORD` in `backend/.env`.)

## City admins — http://localhost:6104

| City | Role | Email | Password |
|---|---|---|---|
| Siddipet | Manager (approves, settles, verifies UPI) | siddipet.manager@phoolwala.test | Admin@1234 |
| Siddipet | Staff (orders and Cash & UPI view only) | siddipet.staff@phoolwala.test | Staff@1234 |
| Gajwel | Manager | gajwel.manager@phoolwala.test | Admin@1234 |

## Shops — http://localhost:6102 (sign in with mobile number)

Password for every shop: **Shop@1234**

| Code | Shop | Mobile | Status |
|---|---|---|---|
| SDP-S001 | Sri Lakshmi Flowers, Old Bus Stand Road | 9000010001 | Approved, open |
| SDP-S002 | Rajarajeshwari Pushpalayam, Mustabad Chowrasta | 9000010002 | Approved, open |
| SDP-S003 | Gulabi Garden Florists, Hyderabad Road | 9000010003 | Approved, open |
| SDP-S004 | Venkateshwara Flower Mart, Karimnagar Road | 9000010004 | Approved, open |
| SDP-S005 | Mallepula Kotha (jasmine specialists), Medak Road | 9000010005 | Approved, open |
| SDP-S006 | Sai Ram Flowers, Prashanth Nagar | 9000010006 | **Waiting for review** (approve it in the City Admin app) |
| GJW-S001 | Gajwel Pushpa Vihar, Gajwel | 9000010011 | Approved, open |

**Fruit shops** (they chose *Fruit shop* when registering, so the shop app shows them only fruits to pick from):

| Code | Shop | Mobile | Status |
|---|---|---|---|
| SDP-S007 | Sri Venkateswara Fruits, Old Bus Stand Road | 9000010021 | Approved, open |
| SDP-S008 | Siddipet Fresh Fruits Mandi, Market Yard Road | 9000010022 | Approved, open |
| SDP-S009 | Gayatri Fruit Centre, Karimnagar Road | 9000010023 | Approved, open |
| SDP-S010 | Balaji Fruit Stall, Medak Road | 9000010024 | **Waiting for review** (approve it in the City Admin app → Shops → 🍎 Fruit shops) |
| GJW-S002 | Gajwel Fruit Point, Gajwel | 9000010031 | Approved, open |

**Pooja stores** (they chose *Pooja store* when registering; they see only pooja items, priced within MRP):

| Code | Shop | Mobile | Status |
|---|---|---|---|
| SDP-S011 | Sri Durga Pooja Stores, Old Bus Stand Road | 9000010041 | Approved, open. It has item requests: *Kalasam Cloth (Red)* approved; *Ashtalakshmi Photo Frame* and *Tulasi Kota* waiting (City Admin → Item requests) |
| SDP-S012 | Vasavi Pooja Samagri, Mustabad Chowrasta | 9000010042 | Approved, open |
| SDP-S013 | Sai Ganesh Pooja Bhandar, Karimnagar Road | 9000010043 | Approved, open |
| SDP-S014 | Lakshmi Ganapathi Pooja Stores, Medak Road | 9000010044 | **Waiting for review** |
| GJW-S003 | Gajwel Pooja Stores, Gajwel | 9000010051 | Approved, open |

**Combined orders (one rider, several shops):** customer 9000030001 has a delivered flowers + pooja order. Customer 9000030006 has a live one: flowers + pooja + fruits, on the way with rider 9000020001, who has picked up at the pooja store and still has two shops to go.

Try the fruits: customer app → **Fruits** tab (or the green *Fresh fruits are here* banner) → pick a fruit → compare the fruit shops → order. One fruit order from Sri Venkateswara Fruits is waiting for the shop to accept.

## Delivery partners — http://localhost:6103 (sign in with mobile number)

Password for every partner: **Agent@1234**

Siddipet riders are **salaried**: they get ₹0 per delivery, and the delivery charge (₹29 / ₹39 / ₹59 / ₹69 by order size) goes to the city. The Gajwel partner is **freelance** and gets ₹40 per delivery.

| Code | Name | Mobile | Status |
|---|---|---|---|
| SDP-D001 | Ramesh Goud | 9000020001 | Approved |
| SDP-D002 | Srikanth Reddy | 9000020002 | Approved |
| SDP-D003 | Mahesh Yadav | 9000020003 | Approved |
| SDP-D004 | Naveen Kumar | 9000020004 | Approved |
| SDP-D005 | Anil Chary | 9000020005 | Approved |
| SDP-D006 | Praveen Rao | 9000020006 | Approved |
| SDP-D007 | Kiran Babu | 9000020007 | **Waiting for review** |
| GJW-D001 | Suresh Naik | 9000020011 | Approved (Gajwel) |

## Customers — http://localhost:6101 (sign in with mobile number)

Password for every customer: **User@1234**

| Mobile | Name | Saved address |
|---|---|---|
| 9000030001 | Lakshmi Prasanna | Bharath Nagar, Siddipet |
| 9000030002 | Ravi Teja | Ambedkar Circle, Siddipet |
| 9000030003 | Sravani Reddy | Laxmi Nagar Colony, Siddipet |
| 9000030004 | Venkat Reddy | Indira Nagar, Siddipet |
| 9000030005 | Anusha Goud | Srinivasa Nagar, Siddipet |
| 9000030006 | Harish Kumar | Narsapur Road, Siddipet |
| 9000030007 | Swapna Rani | Vivekananda Colony, Siddipet |
| 9000030008 | Mounika Naidu | Pragathi Nagar, Gajwel |

You can also create new customers, shops and partners from each app's sign-up screen. Any 10-digit mobile number starting with 6–9 works locally; no SMS is sent.

## Daily pooja flower plans in the demo (Siddipet unless noted)

| Customer | Plan | State |
|---|---|---|
| 9000030001 Lakshmi Prasanna | Medium pack, every day, UPI | Active, 12 days in: 1 missed, 1 skipped, a pack to deliver today (shop 9000010001, rider 9000020001) |
| 9000030002 Ravi Teja | Large pack, Mon/Wed/Fri, 3 months, cash | Active, 2 weeks in |
| 9000030006 Harish Kumar | Small pack, every day | Active, **ends in 2 days** (try Renew) |
| 9000030003 Sravani Reddy | Medium pack, Mon–Sat | Paid by UPI — city admin to check the UTR and activate |
| 9000030004 Venkat Reddy | Small pack, 3 months | Price sent — pay with the UPI QR + UTR, or choose cash |
| 9000030005 Anusha Goud | Own flowers, Fri & Sun | New request, asked for a call |
| 9000030008 Mounika Naidu (Gajwel) | Small pack, cash | Active from tomorrow |

## Tips for testing by hand

- **The browser must be "in" Siddipet.** On the customer app, choose **"Choose on the map"** and drop the pin in Siddipet, or sign in and use a saved address. If your computer's real GPS is elsewhere, "Use my current location" will say there is no service there.
- **Partners need a fresh location.** An order is offered only to partners whose location is less than 10 minutes old. Before placing a test order, open the partner app, sign in and go **Online**, and keep the tab open. It shares the browser's location, which you can set to Siddipet in Chrome DevTools → Sensors. If no partner is online, the city admin sees "No partner free" and can **assign a partner by hand** from the order.
- **Live demo orders** (riders are picked at random, so they change after every `db:demo:reset`; the city admin dashboard shows the current ones):
  - One order is *on the way* (right now with Ramesh Goud). Sign in as that rider to try the **Cash received / UPI received** buttons and the city UPI QR. The customer's OTP is on the customer's order page (Ravi Teja, 9000030002).
  - One is *preparing* (right now with Naveen Kumar).
  - One is *finding a partner*: sign in as a free rider and go online to accept it.
  - One is *waiting for shop* at Rajarajeshwari. It is cancelled automatically 10 minutes after the seed runs, which shows the shop-timeout rule working.
- **Cash and UPI at the door:** after *Picked up*, the rider must choose **💵 Cash received** or **📱 UPI received** before the OTP, and the Delivered button stays locked until then. UPI shows a QR for `siddipet.phoolwala@sbi` with the exact amount. This is a demo UPI ID, so **do not pay real money to it**; set the real city UPI ID in Head office → Cities & fees first.
- **Where to see collections:**
  - Rider app → *Deliver* tab: the **Today** card (cash, UPI, delivery charges, cash to hand over); *Earnings* tab for any dates.
  - City admin → **Cash & UPI**: rider-wise rows and an *All riders* total. Click a rider for their orders. The manager ticks **UPI to verify** after checking the bank statement.
  - City admin → **Settlements**: record cash a rider hands over (cash only; UPI is never "in hand").
  - Head office → **Cash & UPI**: every city, with a city filter.
- **Money check by hand (Siddipet, launch pricing, 0% commission):** ₹100 of flowers → customer pays ₹129 → shop ₹100, rider ₹0, city ₹29, head office ₹0. ₹1,200 of flowers → customer ₹1,269, city ₹69. Head office → Cities & fees → Siddipet shows the same examples live.
- **Lowest price on the home page:** each flower card shows the cheapest nearby shop; open it to see every shop's price.
- **Shop photos:** sign in as a shop (e.g. 9000010001) → Menu → Edit an item → *Take / upload photo*. Open that flower in the customer app: the shop's row shows its photo. Then city admin → Shops → that shop → *Flower photos* → *Warn shop*: the photo disappears for customers and the shop sees the warning.
- **Rider online / offline:** the switch on the rider home screen. On a computer, allow location for localhost when the browser asks (or set it in Chrome DevTools → Sensors). A rider on a delivery is told to finish it before going offline.
- **Pooja bargaining ("Get your price"):** the demo has 3 price talks in Siddipet: one new (Ayyappa Padi Pooja from Lakshmi Prasanna, 9000030001), one where the customer bargained (Satyanarayana Vratham, Ravi Teja 9000030002), and one agreed that is waiting for a rider (Gruhapravesam, Sravani Reddy 9000030003).
  - To try it yourself, sign in as a customer and tap the **Lord Ayyappa** banner → *Ayyappa Padi Pooja* → choose a day and time → *Send my list*.
  - City admin → **Price requests** → open it → choose the shop (call it) → *Send price*, or tick **🔒 Make this the FINAL price**.
  - Back on the customer, open My orders → the request → *Offer my price* (twice at most, at least 70 %) or *Accept*.
  - City admin → *Ordered* → **Assign rider**. Pooja orders are never offered to riders on their own.
- **Finding the OTP for a delivery:** the customer sees it on the order page. The city admin and head office never need it.

## Busy-day test customers

`npm run test:load` adds 100 customers, **9100000001 – 9100000100** (90 in Siddipet, 10 in Gajwel), password `User@1234`, with 300+ orders placed today. They exist only after that test has run. `npm run db:demo:reset` removes them.
