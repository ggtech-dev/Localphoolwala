// A busy day in one go: 100 new customers and 300+ orders TODAY, with every app working at the same time.
//
//   npm run db:demo:reset      (start from the demo world)
//   npm run test:load          (API must be running)  →  then  npm run db:verify
//
// How it runs (everything through the real HTTP API, exactly like the apps):
//   • 100 customers sign up and save an address (90 in Siddipet, 10 in Gajwel).
//   • Customers browse like the app does: catalogue → a category → a product → a shop that has it → add more from
//     that shop's menu → price the cart (/quote) → place the order. Categories are visited in turn so every
//     category (flowers AND fruits) is ordered many times, and carts are sized so all four delivery slabs are hit.
//   • Every shop runs its own loop on its "Orders" screen: accepts new orders (or rejects a few), marks them ready,
//     and restocks items that run low.
//   • Every rider runs their own loop on the rider app feed: takes offers (declines a few), picks up, delivers with
//     the customer's OTP and records cash or UPI.
//   • The city admins cancel a few orders, assign riders by hand, handle "Big pooja? Get your price" talks,
//     daily-flower plan requests, today's morning packs, and at the end of the day: UPI ticks, rider cash, shop pay.
//   • Customers cancel a few orders themselves, and a few orders are left unaccepted so the 10-minute auto-cancel runs.
//     (For those the order's placed time is moved 11 minutes back — the only direct database write in this test.)
//
// At the end every number the test itself saw (each bill as the customer got it) is compared with what the head
// office, city admin, shop, rider and customer apps report. Then run "npm run db:verify" for the full independent check.
import { config } from '../src/config.js';
import { pool, query, one } from '../src/db.js';
import { PASSWORDS } from './demo-accounts.js';

const API = process.env.API_URL || `http://localhost:${config.port}`;
const N_CUSTOMERS = Number(process.env.LOAD_CUSTOMERS || 100);
const N_ORDERS = Number(process.env.LOAD_ORDERS || 330);
const PHONE0 = 9100000000;                       // customers 9100000001 … 9100000100

// deterministic random numbers
let seed = 20261215;
const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const pick = (a) => a[Math.floor(rnd() * a.length)];
const between = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const chance = (p) => rnd() < p;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const r2 = (v) => Math.round(Number(v || 0) * 100) / 100;
const inr = (v) => `₹${r2(v).toLocaleString('en-IN')}`;

// ---------------------------------------------------------------------------
// HTTP
// ---------------------------------------------------------------------------
const stats = { calls: 0, errors: 0, ms: 0, slowest: 0, byStatus: {} };
class ApiError extends Error { constructor(msg, status, data) { super(msg); this.status = status; this.data = data; } }
async function call(method, p, { token, body } = {}) {
  const t0 = Date.now();
  let res;
  for (let attempt = 0; ; attempt++) {
    try {
      res = await fetch(API + p, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
      break;
    } catch (e) {                                  // API restarting (node --watch) → wait and retry
      if (attempt >= 20) throw e;
      await sleep(500);
    }
  }
  const data = await res.json().catch(() => ({}));
  const ms = Date.now() - t0;
  stats.calls++; stats.ms += ms; stats.slowest = Math.max(stats.slowest, ms);
  stats.byStatus[res.status] = (stats.byStatus[res.status] || 0) + 1;
  if (!res.ok) { stats.errors++; throw new ApiError(`${method} ${p} → ${res.status} ${data.error || ''}`, res.status, data); }
  return data;
}
const get = (p, token) => call('GET', p, { token });
const post = (p, body, token) => call('POST', p, { body, token });
const put = (p, body, token) => call('PUT', p, { body, token });

// problems found while the day runs (anything unexpected; expected refusals such as "rider already busy" are not problems)
const problems = [];
const problem = (where, msg) => { problems.push({ where, msg: String(msg).slice(0, 300) }); console.log(`  ! ${where}: ${String(msg).slice(0, 200)}`); };
const expectedRace = (e) => e instanceof ApiError && [409].includes(e.status);

// ---------------------------------------------------------------------------
// People
// ---------------------------------------------------------------------------
const FIRST = ['Sai', 'Ravi', 'Anil', 'Suresh', 'Ramya', 'Divya', 'Kavya', 'Srinivas', 'Lakshmi', 'Padma', 'Naresh', 'Mahesh', 'Swathi', 'Bhavani', 'Prasad', 'Rajesh', 'Sunitha', 'Harika', 'Vamshi', 'Shiva', 'Keerthi', 'Manasa', 'Praveen', 'Sandeep', 'Sravya', 'Nikhil', 'Pooja', 'Ganesh', 'Aruna', 'Teja'];
const LAST = ['Reddy', 'Goud', 'Rao', 'Yadav', 'Chary', 'Naidu', 'Kumar', 'Sharma', 'Varma', 'Naik', 'Patel', 'Gupta'];
const AREAS = ['Bharath Nagar', 'Laxmi Nagar Colony', 'Indira Nagar', 'Vivekananda Colony', 'Srinivasa Nagar', 'Prashanth Nagar', 'Hanuman Nagar', 'Ambedkar Nagar', 'Shivaji Nagar', 'Venkateshwara Colony', 'Mustabad Road', 'Narsapur Road'];
const CITY_POINT = { SDP: { lat: 18.1018, lng: 78.852, km: 3.0, pincode: '502103', city: 'Siddipet' }, GJW: { lat: 17.8517, lng: 78.6828, km: 2.0, pincode: '502278', city: 'Gajwel' } };
const near = (c) => { const p = CITY_POINT[c]; const d = (p.km / 111) * Math.sqrt(rnd()); const a = rnd() * 2 * Math.PI; return { lat: +(p.lat + d * Math.cos(a)).toFixed(6), lng: +(p.lng + d * Math.sin(a)).toFixed(6) }; };

// ---------------------------------------------------------------------------
// Plans for orders: what should happen to each one
// ---------------------------------------------------------------------------
/** order id → { id, order_no, city, shop, customer, outcome, otp, total, items_total, delivery_fee, payment_method, via, agent_id, status, done } */
const plans = new Map();
const OUTCOMES = [
  ['delivered', 0.83], ['cancel_customer', 0.04], ['reject', 0.04], ['timeout', 0.02], ['cancel_admin', 0.02], ['assign_manual', 0.03], ['delivered_decline_first', 0.02],
];
function chooseOutcome() { let x = rnd(); for (const [o, p] of OUTCOMES) { if ((x -= p) < 0) return o; } return 'delivered'; }
const TERMINAL = ['delivered', 'cancelled', 'rejected'];
let stopLoops = false;

// ---------------------------------------------------------------------------
async function main() {
  if (config.isProd) throw new Error('Refusing to run the load test against a production database');
  await get('/api/health').catch(() => { throw new Error(`The API is not running at ${API}`); });
  const exists = await one('SELECT count(*)::int AS n FROM customers WHERE phone LIKE $1', ['91000%']);
  if (exists.n) throw new Error('Load-test customers already exist. Run "npm run db:demo:reset" first.');
  const tStart = Date.now();
  const today = (await one(`SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date AS d`)).d;
  const T = typeof today === 'string' ? today : `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const range = `from=${T}&to=${T}`;

  // --- sign in everyone who works today -----------------------------------------------------------
  const superT = (await post('/api/auth/super/login', { email: process.env.SUPER_ADMIN_EMAIL, password: process.env.SUPER_ADMIN_PASSWORD })).token;
  const admin = {
    SDP: (await post('/api/auth/admin/login', { email: 'siddipet.manager@phoolwala.test', password: PASSWORDS.admin })).token,
    GJW: (await post('/api/auth/admin/login', { email: 'gajwel.manager@phoolwala.test', password: PASSWORDS.admin })).token,
  };
  const { rows: shopRows } = await query(`SELECT s.id, s.code, s.phone, s.shop_name, s.shop_type, s.prep_minutes, f.code AS city FROM shops s JOIN franchises f ON f.id = s.franchise_id WHERE s.status = 'approved' ORDER BY s.id`);
  const shops = [];
  for (const s of shopRows) shops.push({ ...s, token: (await post('/api/auth/shop/login', { phone: s.phone, password: PASSWORDS.shop })).token });
  const { rows: agentRows } = await query(`SELECT a.id, a.code, a.phone, a.name, a.lat, a.lng, f.code AS city FROM agents a JOIN franchises f ON f.id = a.franchise_id WHERE a.status = 'approved' ORDER BY a.id`);
  const riders = [];
  for (const a of agentRows) riders.push({ ...a, lat: Number(a.lat), lng: Number(a.lng), token: (await post('/api/auth/agent/login', { phone: a.phone, password: PASSWORDS.agent })).token });
  for (const r of riders) await post('/api/agent/status', { online: true, lat: r.lat, lng: r.lng }, r.token);
  const shopById = new Map(shops.map((s) => [s.id, s]));
  const riderById = new Map(riders.map((r) => [r.id, r]));
  console.log(`• today ${T}: ${shops.length} shops open, ${riders.length} riders online`);

  // --- "before" numbers so the test can compare what today ADDS -------------------------------------
  const snap = async () => {
    const s = { hq: (await get(`/api/super/reports?${range}`, superT)).summary, city: {}, shop: {}, rider: {} };
    for (const c of ['SDP', 'GJW']) s.city[c] = (await get(`/api/admin/reports?${range}`, admin[c])).summary;
    for (const sh of shops) s.shop[sh.id] = (await get(`/api/shop/reports?${range}`, sh.token)).summary;
    for (const r of riders) s.rider[r.id] = (await get(`/api/agent/reports?${range}`, r.token)).summary;
    return s;
  };
  const before = await snap();

  // --- 100 customers sign up ----------------------------------------------------------------------
  const customers = [];
  for (let i = 1; i <= N_CUSTOMERS; i++) {
    const city = i <= Math.round(N_CUSTOMERS * 0.9) ? 'SDP' : 'GJW';
    const name = `${pick(FIRST)} ${pick(LAST)}`; const phone = String(PHONE0 + i); const pt = near(city);
    const reg = await post('/api/auth/customer/register', { name, phone, password: PASSWORDS.customer });
    const address = await post('/api/customer/addresses', {
      label: chance(0.8) ? 'Home' : 'Office', contact_name: name, contact_phone: phone, line1: `H.No ${between(1, 20)}-${between(1, 9)}-${between(1, 200)}, ${pick(AREAS)}`,
      city: CITY_POINT[city].city, pincode: CITY_POINT[city].pincode, lat: pt.lat, lng: pt.lng,
    }, reg.token);
    customers.push({ id: reg.user.id, name, phone, city, token: reg.token, address, ...pt, orders: [] });
  }
  console.log(`• ${customers.length} customers signed up with addresses (${customers.filter((c) => c.city === 'SDP').length} Siddipet, ${customers.filter((c) => c.city === 'GJW').length} Gajwel)`);

  // --- what is on sale, as each city's home page shows it ---------------------------------------
  const catalog = {};
  for (const c of ['SDP', 'GJW']) catalog[c] = await get(`/api/public/catalog?lat=${CITY_POINT[c].lat}&lng=${CITY_POINT[c].lng}`);
  const categoriesFor = (c) => catalog[c].categories.filter((cat) => (cat.product_ids || []).some((id) => catalog[c].products.find((p) => p.id === id && Number(p.shop_count) > 0)));
  const catTurn = { SDP: 0, GJW: 0 };
  const catUsed = {};                     // category name → orders that started from it
  const slabUsed = {};                    // delivery fee → orders

  // ============================================================================================
  // SHOP LOOPS: each shop watches its "Active" orders
  // ============================================================================================
  const readyAt = new Map();
  async function shopLoop(s) {
    let lastRestock = 0;
    while (!stopLoops) {
      try {
        const list = await get('/api/shop/orders?tab=active', s.token);
        for (const o of list) {
          const plan = plans.get(o.id);
          if (!plan) continue;                                   // demo orders from before the test: leave them alone
          if (o.status === 'placed') {
            if (['cancel_customer', 'timeout'].includes(plan.outcome)) continue;
            if (plan.outcome === 'reject') {
              await post(`/api/shop/orders/${o.id}/reject`, { reason: pick(['Item out of stock', 'Flowers not fresh today', 'Shop closing early today']) }, s.token).catch((e) => { if (!expectedRace(e)) problem(`shop ${s.code} reject ${o.order_no}`, e.message); });
              continue;
            }
            await post(`/api/shop/orders/${o.id}/accept`, {}, s.token).catch((e) => { if (!expectedRace(e)) problem(`shop ${s.code} accept ${o.order_no}`, e.message); });
            readyAt.set(o.id, Date.now() + between(400, 2500));
          } else if (o.status === 'accepted' && plan.outcome !== 'cancel_admin') {
            if (!readyAt.has(o.id)) readyAt.set(o.id, Date.now() + between(400, 2500));
            if (Date.now() >= readyAt.get(o.id)) {
              await post(`/api/shop/orders/${o.id}/ready`, {}, s.token).catch((e) => { if (!expectedRace(e)) problem(`shop ${s.code} ready ${o.order_no}`, e.message); });
            }
          }
        }
        if (Date.now() - lastRestock > 15000) {                  // restock anything running low (like the shop owner would)
          lastRestock = Date.now();
          const { products } = await get('/api/shop/catalog', s.token);
          for (const p of products.filter((x) => x.listed && x.is_available && Number(x.stock_qty) < 6)) {
            await put(`/api/shop/catalog/${p.id}`, { price: Number(p.price), stock_qty: Number(p.stock_qty) + between(20, 40), is_available: true }, s.token);
            s.restocks = (s.restocks || 0) + 1;
          }
        }
      } catch (e) { problem(`shop ${s.code} loop`, e.message); }
      await sleep(250);
    }
  }

  // ============================================================================================
  // RIDER LOOPS: each rider watches the rider app feed
  // ============================================================================================
  async function riderLoop(r) {
    let lastLoc = Date.now();
    while (!stopLoops) {
      try {
        const feed = await get('/api/agent/feed', r.token);
        const cur = feed.current;
        if (cur) {
          const plan = plans.get(cur.id);
          if (cur.status === 'ready') {
            await post(`/api/agent/orders/${cur.id}/pickup`, {}, r.token).catch((e) => problem(`rider ${r.code} pickup ${cur.order_no}`, e.message));
          } else if (cur.status === 'picked_up' && plan) {
            const otp = plan.otp || (await get(`/api/customer/orders/${cur.id}`, plan.customer.token)).delivery_otp;
            if (chance(0.03) && !plan.wrongOtpTried) {               // a typo first: must be refused
              plan.wrongOtpTried = true;
              const bad = String((Number(otp) + 1) % 10000).padStart(4, '0');
              try { await post(`/api/agent/orders/${cur.id}/deliver`, { otp: bad, collected_via: 'cash' }, r.token); problem(`rider ${r.code}`, `wrong OTP accepted on ${cur.order_no}`); } catch (e) { if (!(e instanceof ApiError) || e.status >= 500) problem(`rider ${r.code} wrong-otp`, e.message); }
            }
            const via = plan.payment_method === 'upi_on_delivery' ? (chance(0.88) ? 'upi' : 'cash') : (chance(0.9) ? 'cash' : 'upi');
            await post(`/api/agent/orders/${cur.id}/deliver`, { otp, collected_via: via }, r.token)
              .then(() => { plan.via = via; plan.agent_id = r.id; })
              .catch((e) => problem(`rider ${r.code} deliver ${cur.order_no}`, e.message));
          }
        } else {
          for (const off of feed.offers) {
            const plan = plans.get(off.order_id);
            if (!plan || ['cancel_admin', 'assign_manual'].includes(plan.outcome)) continue;   // the admin handles these
            if (!plan.declined && (plan.outcome === 'delivered_decline_first' || chance(0.03))) {   // a rider says no to an order at most once
              plan.declined = true;
              await post(`/api/agent/offers/${off.order_id}/decline`, {}, r.token).catch((e) => { if (!expectedRace(e)) problem(`rider ${r.code} decline`, e.message); });
              continue;
            }
            try { await post(`/api/agent/offers/${off.order_id}/accept`, {}, r.token); break; } catch (e) { if (!expectedRace(e)) problem(`rider ${r.code} accept ${off.order_no}`, e.message); }
          }
        }
        if (Date.now() - lastLoc > 60000) {                       // the app sends the location every minute
          lastLoc = Date.now();
          await post('/api/agent/location', { lat: +(r.lat + (rnd() - 0.5) * 0.004).toFixed(6), lng: +(r.lng + (rnd() - 0.5) * 0.004).toFixed(6) }, r.token);
        }
      } catch (e) { problem(`rider ${r.code} loop`, e.message); }
      await sleep(250);
    }
  }

  // ============================================================================================
  // CITY ADMIN LOOPS: cancel a few, assign riders by hand (incl. agreed pooja orders)
  // ============================================================================================
  async function adminLoop(c) {
    while (!stopLoops) {
      try {
        for (const plan of [...plans.values()].filter((p) => p.city === c && !p.done && !p.adminDone)) {
          if (!['cancel_admin', 'assign_manual', 'pooja'].includes(plan.outcome)) continue;
          const o = await get(`/api/admin/orders/${plan.id}`, admin[c]);
          if (o.status === 'placed' || TERMINAL.includes(o.status)) continue;
          if (plan.outcome === 'cancel_admin') {
            await post(`/api/admin/orders/${plan.id}/cancel`, { reason: 'Customer asked on the phone to cancel — address not reachable today' }, admin[c]);
            plan.adminDone = true;
          } else if (!o.agent_id) {
            const free = o.free_partners.filter((x) => x.is_online);
            if (!free.length) continue;
            try { await post(`/api/admin/orders/${plan.id}/assign`, { agent_id: free[0].id }, admin[c]); plan.adminDone = true; } catch (e) { if (!expectedRace(e)) throw e; }
          } else plan.adminDone = true;
        }
      } catch (e) { problem(`admin ${c} loop`, e.message); }
      await sleep(700);
    }
  }

  const loops = [...shops.map(shopLoop), ...riders.map(riderLoop), adminLoop('SDP'), adminLoop('GJW')];

  // ============================================================================================
  // CUSTOMERS ORDER
  // ============================================================================================
  const SLAB_TARGETS = [[120, 250], [260, 500], [520, 1000], [1050, 2200]];
  async function buildCart(cust) {
    const cat = catalog[cust.city];
    const cats = categoriesFor(cust.city);
    for (let tries = 0; tries < 12; tries++) {
      const category = cats[catTurn[cust.city]++ % cats.length];
      const choices = cat.products.filter((p) => (category.product_ids || []).includes(p.id) && Number(p.shop_count) > 0);
      if (!choices.length) continue;
      const product = pick(choices);
      const pd = await get(`/api/public/products/${product.id}?lat=${cust.lat}&lng=${cust.lng}`);
      const sellers = pd.shops.filter((s) => s.accepting && s.in_stock && Number(s.stock_qty) > 0);
      if (!sellers.length) continue;
      const seller = chance(0.6) ? sellers[0] : pick(sellers);           // cheapest/nearest first, like most people
      const { shop, menu } = await get(`/api/public/shops/${seller.id}?lat=${cust.lat}&lng=${cust.lng}`);
      if (shop.delivers_here === false) continue;
      const inStock = menu.filter((m) => m.in_stock && Number(m.stock_qty) > 0);
      const [lo, hi] = pick(SLAB_TARGETS);
      const target = between(lo, hi);
      const items = new Map(); let total = 0;
      const add = (m, wantQty) => {
        const q = Math.max(1, Math.min(wantQty, Number(m.stock_qty) - (items.get(m.id) || 0), m.max_qty || 20));
        if (q <= 0) return;
        items.set(m.id, (items.get(m.id) || 0) + q); total += q * Number(m.price);
      };
      const first = inStock.find((m) => m.id === product.id);
      if (!first) continue;
      add(first, Math.max(1, Math.min(4, Math.floor(target / Number(first.price)) || 1)));
      let guard = 0;
      while (total < target && guard++ < 12) {
        const m = pick(inStock);
        const room = target - total;
        if (Number(m.price) > room * 1.6 && items.size >= 1) continue;
        add(m, Math.max(1, Math.min(3, Math.floor(room / Number(m.price)) || 1)));
        if (items.size >= 6) break;
      }
      if (total < 99) continue;                                         // minimum order
      return { category, shop: shopById.get(shop.id), items: [...items].map(([product_id, quantity]) => ({ product_id, quantity })) };
    }
    return null;
  }

  async function oneOrder(cust) {
    const cart = await buildCart(cust);
    if (!cart) { problem(`customer ${cust.phone}`, 'could not build a cart (nothing in stock?)'); return; }
    let quote;
    try {
      quote = await post('/api/customer/quote', { shop_id: cart.shop.id, items: cart.items, address_id: cust.address.id }, cust.token);
    } catch (e) {   // another customer bought the last ones between reading the menu and pricing the cart: the app says "Only N left"
      if (e instanceof ApiError && e.status === 400 && /left|stock|available/i.test(e.message)) { stats.stockRaces = (stats.stockRaces || 0) + 1; return oneOrder(cust); }
      throw e;
    }
    const payment_method = chance(0.65) ? 'cod' : 'upi_on_delivery';
    const outcome = chooseOutcome();
    let o;
    try {
      o = await post('/api/customer/orders', { shop_id: cart.shop.id, address_id: cust.address.id, payment_method, items: cart.items,
        note: chance(0.2) ? pick(['Please call before coming', 'Need it before evening aarti', 'Leave with the watchman']) : undefined }, cust.token);
    } catch (e) {
      if (e instanceof ApiError && e.status === 400 && /left|stock|available/i.test(e.message)) { stats.stockRaces = (stats.stockRaces || 0) + 1; return oneOrder(cust); }  // someone bought the last one first
      throw e;
    }
    const plan = { id: o.id, order_no: o.order_no, city: cust.city, shop: cart.shop, customer: cust, outcome, otp: o.delivery_otp, payment_method,
      total: r2(o.total), items_total: r2(o.items_total), delivery_fee: r2(o.delivery_fee), category: cart.category.name, done: false };
    plans.set(o.id, plan);
    cust.orders.push(plan);
    catUsed[cart.category.name] = (catUsed[cart.category.name] || 0) + 1;
    slabUsed[plan.delivery_fee] = (slabUsed[plan.delivery_fee] || 0) + 1;
    if (r2(quote.total) !== plan.total || r2(quote.delivery_fee) !== plan.delivery_fee) problem(`order ${o.order_no}`, `cart said ${quote.total} (fee ${quote.delivery_fee}) but the order is ${o.total} (fee ${o.delivery_fee})`);
    if (outcome === 'cancel_customer') {
      await post(`/api/customer/orders/${o.id}/cancel`, { reason: pick(['Ordered by mistake', 'Plans changed']) }, cust.token)
        .catch((e) => { if (expectedRace(e)) plan.outcome = 'delivered'; else problem(`customer cancel ${o.order_no}`, e.message); });   // shop was faster
    }
    if (outcome === 'timeout') {
      await query(`UPDATE orders SET placed_at = now() - interval '11 minutes' WHERE id = $1 AND status = 'placed'`, [o.id]);
    }
    // the customer keeps the order screen open until it is finished
    const t0 = Date.now();
    while (true) {
      await sleep(1000);
      const now = await get(`/api/customer/orders/${o.id}`, cust.token);
      if (TERMINAL.includes(now.status)) { plan.status = now.status; plan.done = true; break; }
      if (Date.now() - t0 > 10 * 60000) { problem(`order ${o.order_no}`, `still "${now.status}" (${now.dispatch_status}) after 10 minutes`); plan.status = now.status; plan.done = true; break; }
    }
    if (plan.status === 'delivered' && chance(0.6)) {
      await post(`/api/customer/orders/${o.id}/rate`, { shop_rating: chance(0.75) ? 5 : pick([4, 3]), agent_rating: chance(0.7) ? 5 : pick([4, 3]),
        comment: chance(0.4) ? pick(['Fresh flowers', 'On time', 'Good packing', 'Nice fruits']) : undefined }, cust.token).catch((e) => problem(`rate ${o.order_no}`, e.message));
      plan.rated = true;
    }
  }

  // --- pooja price talks (Big pooja? Get your price) during the day -----------------------------
  async function poojaTalks() {
    const { lists, slots } = await get('/api/public/pooja-lists');
    const istDay = (d) => new Date(Date.now() + 5.5 * 3600e3 + d * 86400e3).toISOString().slice(0, 10);
    const sdp = customers.filter((c) => c.city === 'SDP');
    const talks = [];
    for (let i = 0; i < 8; i++) {
      const cust = sdp[(i * 11) % sdp.length]; const list = lists[i % lists.length];
      const pr = await post('/api/customer/price-requests', { template_id: list.id, title: list.name, pooja_date: istDay(between(1, 5)), time_slot: pick(slots), address_id: cust.address.id,
        items: list.items.map((x) => ({ product_id: x.product_id, quantity: x.quantity })), extras: i % 3 === 0 ? [{ name: 'Coconuts', quantity: '5' }] : [], note: 'Load test pooja' }, cust.token);
      talks.push({ pr, cust });
    }
    let placed = 0; let declined = 0; let cancelled = 0;
    for (const [i, { pr, cust }] of talks.entries()) {
      if (i === 6) { await post(`/api/admin/price-requests/${pr.id}/decline`, { reason: 'No shop has lotus in this quantity on that day' }, admin.SDP); declined++; continue; }
      const d = await get(`/api/admin/price-requests/${pr.id}`, admin.SDP);
      const shop = d.shops[0];
      const lines = d.items.map((x) => ({ product_id: x.product_id, name: x.name, quantity: x.quantity, unit_label: x.unit_label, unit_price: Number(shop.prices[x.product_id] || d.suggested_prices[x.product_id] || 10) }));
      for (const x of d.extras) lines.push({ product_id: null, name: x.name, quantity: Number.parseInt(x.quantity, 10) || 1, unit_label: 'piece', unit_price: 35 });
      const flowers = lines.reduce((s, l) => s + l.quantity * l.unit_price, 0);
      const { delivery_fee } = await get(`/api/admin/delivery-fee?items_total=${flowers}`, admin.SDP);
      const q = await post(`/api/admin/price-requests/${pr.id}/quote`, { shop_id: shop.id, lines, delivery_fee, amount: Math.round((flowers + delivery_fee) * 0.95 / 10) * 10, message: 'Fresh on the morning of the pooja' }, admin.SDP);
      if (i === 7) { await post(`/api/customer/price-requests/${pr.id}/cancel`, { reason: 'Pooja postponed' }, cust.token); cancelled++; continue; }
      let r;
      if (i % 3 === 1) {                                     // customer bargains, team agrees to the counter
        await post(`/api/customer/price-requests/${pr.id}/counter`, { amount: Math.ceil(Number(q.current_amount) * 0.9), message: 'A little less please' }, cust.token);
        r = await post(`/api/admin/price-requests/${pr.id}/accept-counter`, {}, admin.SDP);
      } else {
        r = await post(`/api/customer/price-requests/${pr.id}/accept`, {}, cust.token);
      }
      const o = await get(`/api/customer/orders/${r.order_id}`, cust.token);
      const plan = { id: o.id, order_no: o.order_no, city: 'SDP', shop: shopById.get(o.shop_id), customer: cust, outcome: 'pooja', otp: o.delivery_otp, payment_method: o.payment_method,
        total: r2(o.total), items_total: r2(o.items_total), delivery_fee: r2(o.delivery_fee), category: 'Big pooja price talk', done: false };
      plans.set(o.id, plan); cust.orders.push(plan); placed++;
      if (r2(o.total) !== r2(r.current_amount)) problem(`pooja ${o.order_no}`, `agreed ${r.current_amount} but order total ${o.total}`);
      (async () => {                                          // the customer watches it arrive
        const t0 = Date.now();
        while (true) {
          await sleep(1000);
          const now = await get(`/api/customer/orders/${o.id}`, cust.token);
          if (TERMINAL.includes(now.status)) { plan.status = now.status; plan.done = true; break; }
          if (Date.now() - t0 > 8 * 60000) { problem(`pooja ${o.order_no}`, `still ${now.status}`); plan.status = now.status; plan.done = true; break; }
        }
      })();
    }
    return { requests: talks.length, placed, declined, cancelled };
  }

  // --- daily-flower plans: new requests from new customers, and today's morning packs -------------
  async function subscriptionsDay() {
    const sdp = customers.filter((c) => c.city === 'SDP');
    const packs = await get(`/api/public/subscription-packs?lat=${CITY_POINT.SDP.lat}&lng=${CITY_POINT.SDP.lng}`);
    const istDay = (d) => new Date(Date.now() + 5.5 * 3600e3 + d * 86400e3).toISOString().slice(0, 10);
    const res = { requested: 0, activated: 0, quoted_waiting: 0, called: 0, declined: 0, cancelled: 0, packed: 0, delivered: 0 };
    for (let i = 0; i < 10; i++) {
      const cust = sdp[(i * 7 + 3) % sdp.length];
      const pack = i === 9 ? null : packs.packs[i % packs.packs.length];
      const own = packs.products.slice(0, 3);
      const s = await post('/api/customer/subscriptions', { pack_id: pack?.id ?? null, title: pack?.name ?? null,
        items: pack ? pack.items.map((x) => ({ product_id: x.product_id, quantity: x.quantity })) : own.map((p) => ({ product_id: p.id, quantity: 1 })),
        days_of_week: i % 2 ? [1, 2, 3, 4, 5, 6] : [1, 2, 3, 4, 5, 6, 7], time_slot: packs.slots[i % packs.slots.length], months: i % 4 === 0 ? 3 : 1,
        start_date: istDay(between(1, 4)), address_id: cust.address.id, call_me: i >= 8, note: null }, cust.token);
      res.requested++;
      if (i === 8) { await post(`/api/admin/subscriptions/${s.id}/called`, {}, admin.SDP); res.called++; continue; }
      if (i === 9) { await post(`/api/admin/subscriptions/${s.id}/decline`, { reason: 'Lotus not possible every day this month' }, admin.SDP); res.declined++; continue; }
      if (i === 7) { await post(`/api/customer/subscriptions/${s.id}/cancel`, { reason: 'Changed my mind' }, cust.token); res.cancelled++; continue; }
      const d = await get(`/api/admin/subscriptions/${s.id}`, admin.SDP);
      const shop = [...d.shops].sort((a, b) => b.has_items - a.has_items || Number(a.distance_km) - Number(b.distance_km))[0];
      const price = Math.round(Number(d.estimate) / 10) * 10;
      const per = price / d.deliveries_planned;
      await post(`/api/admin/subscriptions/${s.id}/quote`, { price, shop_id: shop.id, shop_pack_price: Math.max(10, Math.floor(per * 0.75)), agent_id: d.agents[i % d.agents.length].id, message: 'Fresh every morning' }, admin.SDP);
      if (i === 6) { res.quoted_waiting++; continue; }
      if (i % 2) await post(`/api/customer/subscriptions/${s.id}/pay`, { method: 'upi', reference: `LOAD${String(100000 + i)}` }, cust.token);
      await post(`/api/admin/subscriptions/${s.id}/activate`, i % 2 ? {} : { cash_received: true }, admin.SDP);
      res.activated++;
    }
    // today's morning packs: shops pack them, riders deliver them
    for (const s of shops.filter((x) => x.city === 'SDP' && x.shop_type === 'flowers')) {
      const { drops } = await get('/api/shop/subscription-packs', s.token);
      for (const d of drops.filter((x) => x.status === 'planned')) { await post(`/api/shop/subscription-packs/${d.id}/packed`, {}, s.token); res.packed++; }
    }
    for (const r of riders) {
      const { drops } = await get('/api/agent/subscription-drops', r.token);
      for (const d of drops.filter((x) => x.status === 'packed')) { await post(`/api/agent/subscription-drops/${d.id}/delivered`, {}, r.token); res.delivered++; }
    }
    return res;
  }

  // --- run the day ---------------------------------------------------------------------------------
  const MAX_OPEN = { SDP: 10, GJW: 2 };
  const open = { SDP: 0, GJW: 0 };
  let started = 0; let sideResults = {};
  const side = (async () => {
    await sleep(15000);
    sideResults.pooja = await poojaTalks().catch((e) => { problem('pooja talks', e.message); return null; });
    sideResults.subs = await subscriptionsDay().catch((e) => { problem('daily-flower plans', e.message); return null; });
  })();
  const workers = [];
  const progress = setInterval(() => {
    const p = [...plans.values()];
    console.log(`  … ${p.length} orders placed, ${p.filter((x) => x.status === 'delivered').length} delivered, ${p.filter((x) => !x.done).length} open · ${stats.calls} API calls`);
  }, 30000);
  while (started < N_ORDERS) {
    const city = started % 12 === 11 ? 'GJW' : 'SDP';         // about 1 in 12 orders in Gajwel
    if (open[city] >= MAX_OPEN[city]) { await sleep(150); continue; }
    const pool_ = customers.filter((c) => c.city === city);
    const cust = pool_[started % pool_.length];
    started++; open[city]++;
    workers.push(oneOrder(cust).catch((e) => problem(`order by ${cust.phone}`, e.message)).finally(() => { open[city]--; }));
    await sleep(between(30, 120));
  }
  await Promise.all(workers);
  await side;
  // wait for the agreed pooja orders to be delivered
  for (let i = 0; i < 480 && [...plans.values()].some((p) => !p.done); i++) await sleep(1000);
  clearInterval(progress);
  stopLoops = true;
  await Promise.all(loops);
  const runMin = ((Date.now() - tStart) / 60000).toFixed(1);

  // --- end of the day: managers tick UPI, take rider cash, pay shops --------------------------------
  const eod = { upiTicked: 0, deposits: 0, depositAmount: 0, shopPayouts: 0, subPayouts: 0 };
  for (const c of ['SDP', 'GJW']) {
    const ups = [...plans.values()].filter((p) => p.city === c && p.status === 'delivered' && p.via === 'upi');
    for (const p of ups.filter((_, i) => i % 3 !== 2)) { await post(`/api/admin/orders/${p.id}/upi-verify`, { verified: true }, admin[c]); eod.upiTicked++; }
    const sett = await get('/api/admin/settlements', admin[c]);
    for (const a of sett.agents) {
      const cash = Math.floor(Number(a.cash_in_hand) / 10) * 10;
      if (cash > 0) { await post('/api/admin/cash-deposits', { agent_id: a.agent_id, amount: cash, note: 'End of day cash' }, admin[c]); eod.deposits++; eod.depositAmount += cash; }
    }
    for (const s of sett.shops.filter((x) => Number(x.balance_due) >= 500)) {
      const amt = Math.floor(Number(s.balance_due) * 0.5 / 100) * 100;
      await post('/api/admin/payouts', { party_type: 'shop', party_id: s.shop_id, amount: amt, method: 'bank', reference: `EOD${s.shop_id}${T.replace(/-/g, '')}` }, admin[c]); eod.shopPayouts++;
    }
  }
  const subRep = await get(`/api/admin/subscriptions-report?${range}`, admin.SDP);
  for (const s of subRep.shops.filter((x) => Number(x.due) >= 50)) { await post('/api/admin/subscription-payouts', { shop_id: s.shop_id, amount: Math.floor(Number(s.due)), method: 'upi', reference: `SUBEOD${s.shop_id}` }, admin.SDP); eod.subPayouts++; }

  // ============================================================================================
  // CHECKS: what the test saw vs what every app reports (today's numbers, after − before)
  // ============================================================================================
  const after = await snap();
  const results = [];
  const check = (area, name, expected, actual) => { const ok = typeof expected === 'number' ? r2(expected) === r2(actual) : expected === actual; results.push({ area, name, expected, actual, ok }); return ok; };
  const P = [...plans.values()];
  const sum = (rows, k) => r2(rows.reduce((s, x) => s + Number(x[k] || 0), 0));
  const del = (rows) => rows.filter((p) => p.status === 'delivered');
  const delta = (a, b, k) => r2(Number(a?.[k] || 0) - Number(b?.[k] || 0));

  // every order ended the way it was meant to
  const want = { delivered: 'delivered', delivered_decline_first: 'delivered', assign_manual: 'delivered', pooja: 'delivered', cancel_customer: 'cancelled', cancel_admin: 'cancelled', timeout: 'cancelled', reject: 'rejected' };
  const wrongEnd = P.filter((p) => p.status !== want[p.outcome]);
  for (const p of wrongEnd) console.log(`  order ${p.order_no}: meant ${p.outcome}, ended ${p.status}`);
  check('Orders', `${P.length} orders ended as planned (delivered / cancelled / rejected)`, 0, wrongEnd.length);
  check('Orders', 'every delivered order has cash or UPI recorded', 0, del(P).filter((p) => !p.via).length);
  const { rows: dbo } = await query('SELECT id, status, total, collected_via, agent_id, delivery_fee, items_total FROM orders WHERE id = ANY($1)', [P.map((p) => p.id)]);
  const dbMap = new Map(dbo.map((x) => [x.id, x]));
  check('Orders', 'stored bill = bill the customer saw (every order)', 0, P.filter((p) => r2(dbMap.get(p.id)?.total) !== p.total).length);
  check('Orders', 'stored cash/UPI = what the rider recorded', 0, del(P).filter((p) => dbMap.get(p.id)?.collected_via !== p.via).length);
  const { rows: neg } = await query('SELECT count(*)::int AS n FROM shop_products WHERE stock_qty < 0');
  check('Stock', 'no item went below zero stock', 0, neg[0].n);

  for (const [area, scope, b, a] of [
    ['Head office (all cities, today)', P, before.hq, after.hq],
    ...['SDP', 'GJW'].map((c) => [`City admin ${c} (today)`, P.filter((p) => p.city === c), before.city[c], after.city[c]]),
  ]) {
    check(area, 'new orders', scope.length, delta(a, b, 'orders'));
    check(area, 'delivered', del(scope).length, delta(a, b, 'delivered'));
    check(area, 'cancelled', scope.filter((p) => p.status === 'cancelled').length, delta(a, b, 'cancelled'));
    check(area, 'rejected', scope.filter((p) => p.status === 'rejected').length, delta(a, b, 'rejected'));
    check(area, 'sales (delivered bills)', sum(del(scope), 'total'), delta(a, b, 'gross_sales'));
    check(area, 'delivery charges', sum(del(scope), 'delivery_fee'), delta(a, b, 'delivery_fees'));
    check(area, 'cash collected', sum(del(scope).filter((p) => p.via === 'cash'), 'total'), delta(a, b, 'cash_collected'));
    check(area, 'UPI collected', sum(del(scope).filter((p) => p.via === 'upi'), 'total'), delta(a, b, 'upi_collected'));
  }
  let shopBad = 0;
  for (const s of shops) {
    const mine = P.filter((p) => p.shop.id === s.id);
    const ok = check(`Shop app ${s.code}`, 'orders / delivered / item sales today', `${mine.length} / ${del(mine).length} / ${sum(del(mine), 'items_total')}`,
      `${delta(after.shop[s.id], before.shop[s.id], 'orders')} / ${delta(after.shop[s.id], before.shop[s.id], 'delivered')} / ${delta(after.shop[s.id], before.shop[s.id], 'items_total')}`);
    if (!ok) shopBad++;
  }
  for (const r of riders) {
    const mine = del(P).filter((p) => p.agent_id === r.id);
    check(`Rider app ${r.code}`, 'deliveries / cash / UPI today', `${mine.length} / ${sum(mine.filter((p) => p.via === 'cash'), 'total')} / ${sum(mine.filter((p) => p.via === 'upi'), 'total')}`,
      `${delta(after.rider[r.id], before.rider[r.id], 'deliveries')} / ${delta(after.rider[r.id], before.rider[r.id], 'cash_collected')} / ${delta(after.rider[r.id], before.rider[r.id], 'upi_collected')}`);
  }
  let custBad = 0;
  for (const c of customers) {
    const list = await get('/api/customer/orders', c.token);
    if (list.length !== c.orders.length || r2(list.reduce((s, o) => s + Number(o.total), 0)) !== sum(c.orders, 'total')) custBad++;
  }
  check('Customer app', `${customers.length} customers: order list and bill totals match what they ordered`, 0, custBad);
  const cats = categoriesFor('SDP').map((c) => c.name);
  const missingCats = cats.filter((c) => !catUsed[c]);
  check('Coverage', `every Siddipet category ordered (${cats.length})`, 'none missing', missingCats.length ? missingCats.join(', ') : 'none missing');
  check('Coverage', 'all 4 Siddipet delivery slabs used (₹29 / ₹39 / ₹59 / ₹69)', 'yes', [29, 39, 59, 69].every((f) => slabUsed[f]) ? 'yes' : 'no');
  check('Coverage', 'fruit orders placed', 'yes', P.some((p) => p.shop.shop_type === 'fruits' && p.status === 'delivered') ? 'yes' : 'no');
  check('Problems', 'unexpected errors while the day ran', 0, problems.length);

  // --- report ---------------------------------------------------------------------------------------
  const tally = (k) => P.filter((p) => p.outcome === k).length;
  console.log(`\n=== Busy day ${T} — finished in ${runMin} min ===`);
  console.log(`customers: ${customers.length} new · orders: ${P.length} (${P.filter((p) => p.city === 'SDP').length} Siddipet, ${P.filter((p) => p.city === 'GJW').length} Gajwel) · ${P.filter((p) => p.shop.shop_type === 'fruits').length} fruit orders`);
  console.log(`ended: ${del(P).length} delivered, ${P.filter((p) => p.status === 'cancelled').length} cancelled (customer ${tally('cancel_customer')}, admin ${tally('cancel_admin')}, not accepted in 10 min ${tally('timeout')}), ${P.filter((p) => p.status === 'rejected').length} rejected by shop`);
  console.log(`riders: ${tally('assign_manual')} assigned by the city admin, ${P.filter((p) => p.declined).length} offers declined first, ${P.filter((p) => p.wrongOtpTried).length} wrong-OTP attempts refused · ratings ${P.filter((p) => p.rated).length}`);
  console.log(`money (delivered): sales ${inr(sum(del(P), 'total'))} · cash ${inr(sum(del(P).filter((p) => p.via === 'cash'), 'total'))} · UPI ${inr(sum(del(P).filter((p) => p.via === 'upi'), 'total'))} · delivery charges ${inr(sum(del(P), 'delivery_fee'))}`);
  console.log(`delivery slabs used: ${Object.entries(slabUsed).sort((a, b) => a[0] - b[0]).map(([f, n]) => `₹${f}×${n}`).join(', ')}`);
  console.log(`categories: ${Object.entries(catUsed).sort((a, b) => b[1] - a[1]).map(([c, n]) => `${c} ${n}`).join(' · ')}`);
  if (sideResults.pooja) console.log(`pooja price talks: ${JSON.stringify(sideResults.pooja)}`);
  if (sideResults.subs) console.log(`daily-flower plans: ${JSON.stringify(sideResults.subs)}`);
  console.log(`end of day: ${eod.upiTicked} UPI ticked, ${eod.deposits} rider cash hand-overs (${inr(eod.depositAmount)}), ${eod.shopPayouts} shop payouts, ${eod.subPayouts} pack payouts · shop restocks ${shops.reduce((s, x) => s + (x.restocks || 0), 0)} · last-item races ${stats.stockRaces || 0}`);
  console.log(`API: ${stats.calls} calls, avg ${Math.round(stats.ms / stats.calls)} ms, slowest ${stats.slowest} ms, statuses ${JSON.stringify(stats.byStatus)}`);
  const areas = [...new Set(results.map((r) => r.area))];
  console.table(areas.map((a) => { const rs = results.filter((r) => r.area === a); return { area: a, checks: rs.length, passed: rs.filter((r) => r.ok).length, result: rs.every((r) => r.ok) ? 'PASS' : 'FAIL' }; }));
  const failed = results.filter((r) => !r.ok);
  if (failed.length) { console.log('Failed checks:'); console.table(failed); }
  if (problems.length) { console.log('Problems:'); console.table(problems.slice(0, 40)); }
  console.log(`${results.length - failed.length} / ${results.length} checks passed`);
  if (failed.length) process.exitCode = 1;
}

main()
  .catch((e) => { console.error(`\n✗ ${e.message}`); if (process.env.DEBUG) console.error(e.stack); process.exitCode = 1; })
  .finally(() => pool.end());
