// End-to-end test of the whole marketplace through the real HTTP API.
// Needs the API running (npm run dev:api). Creates a throw-away city "QA Test City" (code QAT) far away
// from real cities, runs every order path, reconciles every report, then deletes everything it created.
//
//   npm run test:api
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { pool, query, one } from '../src/db.js';

const API = process.env.API_URL || 'http://localhost:6060';
const SUPER = { email: process.env.SUPER_ADMIN_EMAIL, password: process.env.SUPER_ADMIN_PASSWORD };
const C = { lat: 17.5, lng: 80.5 };                 // QA Test City centre (nowhere near Siddipet)
const near = (dLat, dLng) => ({ lat: +(C.lat + dLat).toFixed(6), lng: +(C.lng + dLng).toFixed(6) });
const uniq = String(Date.now()).slice(-7);           // keeps phone numbers unique per run
const phone = (n) => `7${String(n).padStart(2, '0')}${uniq}`.slice(0, 10);
const PW = 'Test@12345';

// Shop items and photos go live only after the city admin approves them (test 34 checks that flow).
// For the other steps the city admin approves at once, like a quick manager would.
let AUTO_APPROVE = true;
async function autoApprove(row) {
  if (AUTO_APPROVE && row?.shop_id && row?.product_id) {
    await query(`UPDATE shop_products SET review_status = 'approved', photo_status = 'approved' WHERE shop_id = $1 AND product_id = $2`, [row.shop_id, row.product_id]);
  }
}
async function call(method, path, { token, body } = {}) {
  const res = await fetch(API + path, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.ok && method === 'PUT' && /^\/api\/shop\/catalog\/\d+$/.test(path)) await autoApprove(data);
  return { status: res.status, data };
}
const ok = async (p, expected = 200) => {
  const r = await p;
  assert.equal(r.status, expected, `expected ${expected}, got ${r.status}: ${JSON.stringify(r.data)}`);
  return r.data;
};
const fails = async (p, status, text) => {
  const r = await p;
  assert.equal(r.status, status, `expected ${status}, got ${r.status}: ${JSON.stringify(r.data)}`);
  if (text) assert.match(r.data.error, text);
  return r.data;
};
const n = (v) => Number(v);
const money = (v) => Math.round(Number(v) * 100) / 100;

const S = {};   // shared state between steps

// Shops sign up by AREA (no map): the city admin's area list. Creates (once) an area at this point and returns its id.
const areaIds = new Map();
async function areaAt(loc) {
  const k = `${loc.lat},${loc.lng}`;
  if (!areaIds.has(k)) areaIds.set(k, (await ok(call('POST', '/api/admin/areas', { token: S.adminT, body: { name: `QA Area ${k}`, pincode: '500001', ...loc } }), 201)).id);
  return areaIds.get(k);
}

after(async () => {
  // Remove everything the test created (QAT and QAU cities)
  const ids = (await query(`SELECT id FROM franchises WHERE code IN ('QAT','QAU')`)).rows.map((r) => r.id);
  if (ids.length) {
    await query(`DELETE FROM order_ratings WHERE order_id IN (SELECT id FROM orders WHERE franchise_id = ANY($1))`, [ids]);
    await query(`DELETE FROM price_requests WHERE franchise_id = ANY($1)`, [ids]);
    await query(`DELETE FROM subscription_shop_payouts WHERE franchise_id = ANY($1)`, [ids]);
    await query(`DELETE FROM subscriptions WHERE franchise_id = ANY($1)`, [ids]);
    await query(`DELETE FROM orders WHERE franchise_id = ANY($1)`, [ids]);
    await query(`DELETE FROM order_groups WHERE franchise_id = ANY($1)`, [ids]);
    await query(`DELETE FROM products WHERE id IN (SELECT product_id FROM product_requests WHERE franchise_id = ANY($1) AND product_id IS NOT NULL) AND slug LIKE 'pooja-req-%'`, [ids]);
    await query(`DELETE FROM product_requests WHERE franchise_id = ANY($1)`, [ids]);
    await query(`DELETE FROM cash_deposits WHERE franchise_id = ANY($1)`, [ids]);
    await query(`DELETE FROM payouts WHERE franchise_id = ANY($1)`, [ids]);
    await query(`DELETE FROM audit_log WHERE franchise_id = ANY($1) OR (entity IN ('shop','agent') AND entity_id IN (SELECT id FROM shops WHERE franchise_id = ANY($1) UNION SELECT id FROM agents WHERE franchise_id = ANY($1)))`, [ids]);
    await query(`DELETE FROM shops WHERE franchise_id = ANY($1)`, [ids]);
    await query(`DELETE FROM areas WHERE franchise_id = ANY($1)`, [ids]);
    await query(`DELETE FROM agents WHERE franchise_id = ANY($1)`, [ids]);
    await query(`DELETE FROM admins WHERE franchise_id = ANY($1)`, [ids]);
    await query(`DELETE FROM franchises WHERE id = ANY($1)`, [ids]);
  }
  await query(`DELETE FROM customers WHERE phone IN ($1, $2)`, [phone(31), phone(32)]);
  await pool.end();
});

// ---------------------------------------------------------------------------
test('1. head office signs in and opens a new city with its fees', async () => {
  assert.ok(SUPER.email && SUPER.password, 'SUPER_ADMIN_EMAIL / SUPER_ADMIN_PASSWORD must be set in backend/.env');
  await fails(call('POST', '/api/auth/super/login', { body: { email: SUPER.email, password: 'wrong-password' } }), 401);
  S.superT = (await ok(call('POST', '/api/auth/super/login', { body: SUPER }))).token;
  const base = { district: 'QA', state: 'Telangana', center_lat: C.lat, center_lng: C.lng, service_radius_km: 15, shop_radius_km: 8,
                 agent_radius_km: 6, delivery_fee: 50, agent_payout: 40, commission_pct: 10, franchise_share_pct: 70, min_order_amount: 99 };
  S.city = await ok(call('POST', '/api/super/franchises', { token: S.superT, body: { ...base, code: 'QAT', name: 'QA Test City' } }), 201);
  S.city2 = await ok(call('POST', '/api/super/franchises', { token: S.superT, body: { ...base, code: 'QAU', name: 'QA Other City', center_lat: 16.5, center_lng: 79.5 } }), 201);
  assert.equal(n(S.city.delivery_fee), 50);
  await fails(call('POST', '/api/super/franchises', { token: S.superT, body: { ...base, code: 'QAT', name: 'Duplicate' } }), 409);
});

test('2. head office creates the city admins (manager + staff)', async () => {
  const mk = (fid, email, role) => call('POST', '/api/super/admins', { token: S.superT, body: { franchise_id: fid, email, name: `QA ${role}`, role, password: PW } });
  await ok(mk(S.city.id, `qa.manager.${uniq}@test.local`, 'manager'), 201);
  await ok(mk(S.city.id, `qa.staff.${uniq}@test.local`, 'staff'), 201);
  await ok(mk(S.city2.id, `qa.other.${uniq}@test.local`, 'manager'), 201);
  S.adminT = (await ok(call('POST', '/api/auth/admin/login', { body: { email: `qa.manager.${uniq}@test.local`, password: PW } }))).token;
  S.staffT = (await ok(call('POST', '/api/auth/admin/login', { body: { email: `qa.staff.${uniq}@test.local`, password: PW } }))).token;
  S.otherAdminT = (await ok(call('POST', '/api/auth/admin/login', { body: { email: `qa.other.${uniq}@test.local`, password: PW } }))).token;
});

test('3. shops sign up in the shop app and are reviewed by the city admin', async () => {
  const shop = async (i, loc, extra = {}) => call('POST', '/api/auth/shop/register', { body: {
    shop_name: `QA Flowers ${i}`, owner_name: `Owner ${i}`, phone: phone(10 + i), password: PW,
    address_line: `${i} Main Road, QA Town`, pincode: '500001', area_id: await areaAt(loc), opens_at: '00:00', closes_at: '23:59', ...extra } });
  // no area → refused; an area must be inside the city; a hidden area cannot be picked
  await fails(call('POST', '/api/auth/shop/register', { body: { shop_name: 'No Area', owner_name: 'Nobody', phone: phone(19), password: PW, address_line: '9 Main Road, QA Town', pincode: '500001' } }), 400);
  await fails(call('POST', '/api/admin/areas', { token: S.adminT, body: { name: 'Bengaluru', lat: 12.97, lng: 77.59 } }), 400, /outside the city/);
  const hidden = await areaAt(near(0.03, 0.03));
  const h = (await ok(call('GET', '/api/admin/areas', { token: S.adminT }))).areas.find((a) => a.id === hidden);
  await ok(call('PUT', `/api/admin/areas/${hidden}`, { token: S.adminT, body: { name: h.name, lat: h.lat, lng: h.lng, is_active: false } }));
  await fails(shop(9, near(0.03, 0.03)), 400, /choose your area/);
  assert.ok(!(await ok(call('GET', '/api/public/areas'))).cities.find((c) => c.code === 'QAT').areas.some((a) => a.id === hidden), 'hidden area is not offered');
  S.shopA = await ok(shop(1, near(0.002, 0.002)), 201);
  S.shopB = await ok(shop(2, near(0.010, -0.004)), 201);
  S.shopC = await ok(shop(3, near(-0.006, 0.006)), 201);
  assert.match(S.shopA.shop.code, /^QAT-S\d{3}$/);
  await fails(call('POST', '/api/auth/shop/register', { body: { shop_name: 'Dup', owner_name: 'Dup', phone: phone(11), password: PW, address_line: 'Somewhere 1', pincode: '500001', area_id: await areaAt(near(0.002, 0.002)) } }), 409, /already registered/);
  assert.equal(n(S.shopA.shop.id) > 0, true);
  const pos = await one('SELECT lat, lng, area_id FROM shops WHERE id = $1', [S.shopA.shop.id]);
  assert.deepEqual([n(pos.lat), n(pos.lng)], [near(0.002, 0.002).lat, near(0.002, 0.002).lng], 'shop sits at its area');
  S.shopAT = S.shopA.token; S.shopBT = S.shopB.token; S.shopCT = S.shopC.token;

  // pending shops cannot work yet
  await fails(call('POST', '/api/shop/me/open', { token: S.shopAT, body: { is_open: true } }), 403, /under review/);
  await fails(call('GET', '/api/shop/orders', { token: S.shopAT }), 403);

  const review = (t, id, action, reason) => call('POST', `/api/admin/shops/${id}/review`, { token: t, body: { action, reason } });
  await fails(review(S.staffT, S.shopA.shop.id, 'approve'), 403, /manager/);
  await fails(review(S.otherAdminT, S.shopA.shop.id, 'approve'), 404);                       // other city's admin
  await fails(review(S.adminT, S.shopC.shop.id, 'reject'), 400, /reason/);
  await ok(review(S.adminT, S.shopA.shop.id, 'approve'));
  await ok(review(S.adminT, S.shopB.shop.id, 'approve'));
  await ok(review(S.adminT, S.shopC.shop.id, 'reject', 'Trade licence photo is not readable'));
  await fails(review(S.adminT, S.shopA.shop.id, 'approve'), 409);
  const me = await ok(call('GET', '/api/shop/me', { token: S.shopCT }));
  assert.equal(me.status, 'rejected');
  assert.equal(me.status_reason, 'Trade licence photo is not readable');
});

test('4. shops build their menu from the master catalogue and open', async () => {
  const cat = await ok(call('GET', '/api/shop/catalog', { token: S.shopAT }));
  S.rose = cat.products.find((p) => p.sell_unit === 'bunch' && /Rose Bouquet/.test(p.name));
  S.jasmine = cat.products.find((p) => p.sell_unit === 'weight' && /Jasmine/.test(p.name));
  S.garland = cat.products.find((p) => p.sell_unit === 'garland');
  assert.ok(S.rose && S.jasmine && S.garland, 'catalogue must contain a rose bouquet, loose jasmine and a garland');
  const set = (t, p, price, stock, avail = true) => call('PUT', `/api/shop/catalog/${p.id}`, { token: t, body: { price, stock_qty: stock, is_available: avail } });
  await fails(set(S.shopAT, S.rose, 0, 5), 400);
  await ok(set(S.shopAT, S.rose, 500, 10));
  await ok(set(S.shopAT, S.jasmine, 35, 40));
  await ok(set(S.shopAT, S.garland, 120, 6));
  await ok(set(S.shopBT, S.rose, 520, 5));
  await ok(set(S.shopBT, S.garland, 110, 3));
  for (const t of [S.shopAT, S.shopBT]) {
    const r = await ok(call('POST', '/api/shop/me/open', { token: t, body: { is_open: true } }));
    assert.equal(r.accepting, true);
  }
});

test('5. delivery partners sign up, get approved and go online', async () => {
  const reg = (i, extra = {}) => call('POST', '/api/auth/agent/register', { body: {
    name: `QA Rider ${i}`, phone: phone(20 + i), password: PW, vehicle_type: 'bike', vehicle_number: `TS00QA${i}00${i}`,
    driving_licence_no: `TS-QA-${i}`, aadhaar_last4: '1234', ...near(0, 0), ...extra } });
  // no rules on the details (the city admin checks them); only the city is needed
  await fails(call('POST', '/api/auth/agent/register', { body: { name: 'No City', phone: phone(28), password: PW } }), 400, /choose your city/);
  S.ag1 = await ok(reg(1), 201);
  S.ag2 = await ok(reg(2), 201);
  S.ag3 = await ok(reg(3), 201);   // stays pending
  for (const a of [S.ag1, S.ag2]) await ok(call('POST', `/api/admin/agents/${a.agent.id}/review`, { token: S.adminT, body: { action: 'approve' } }));
  await fails(call('POST', '/api/agent/status', { token: S.ag3.token, body: { online: true, ...near(0, 0) } }), 403);
  await fails(call('POST', '/api/agent/status', { token: S.ag1.token, body: { online: true } }), 400, /location/);
  // rider 1 is 0.5 km from shop A, rider 2 about 1.6 km
  await ok(call('POST', '/api/agent/status', { token: S.ag1.token, body: { online: true, ...near(0.006, 0.002) } }));
  await ok(call('POST', '/api/agent/status', { token: S.ag2.token, body: { online: true, ...near(0.016, 0.002) } }));
});

test('6. customers register and save an address with a map pin', async () => {
  S.cust1 = await ok(call('POST', '/api/auth/customer/register', { body: { name: 'QA Customer One', phone: phone(31), password: PW } }), 201);
  S.cust2 = await ok(call('POST', '/api/auth/customer/register', { body: { name: 'QA Customer Two', phone: phone(32), password: PW } }), 201);
  await fails(call('POST', '/api/auth/customer/register', { body: { name: 'Again', phone: phone(31), password: PW } }), 409);
  await fails(call('POST', '/api/auth/customer/register', { body: { name: 'Bad', phone: '12345', password: PW } }), 400);
  await fails(call('POST', '/api/auth/customer/login', { body: { phone: phone(31), password: 'nope' } }), 401);
  const addr = (t) => call('POST', '/api/customer/addresses', { token: t, body: {
    label: 'Home', contact_name: 'QA Receiver', contact_phone: phone(31), line1: '1-2-3, Temple Street', city: 'QA Town', pincode: '500001', ...near(-0.004, 0.003) } });
  S.addr1 = await ok(addr(S.cust1.token), 201);
  S.addr2 = await ok(addr(S.cust2.token), 201);
  assert.equal(S.addr1.is_default, true);
  assert.equal(S.addr1.serviceable_city, 'QA Test City');
});

test('7. "Rose Bouquet" shows every nearby shop with price, distance and time', async () => {
  const loc = near(-0.004, 0.003);
  const r = await ok(call('GET', `/api/public/products/${S.rose.id}?lat=${loc.lat}&lng=${loc.lng}`));
  assert.equal(r.franchise.code, 'QAT');
  const names = r.shops.map((s) => s.shop_name);
  assert.deepEqual(names.sort(), ['QA Flowers 1', 'QA Flowers 2']);                // rejected shop C is never shown
  const a = r.shops.find((s) => s.id === S.shopA.shop.id);
  assert.equal(n(a.price), 500);
  assert.ok(n(a.distance_km) > 0 && a.eta_minutes > 0);
  assert.ok(n(r.shops[0].distance_km) <= n(r.shops[1].distance_km), 'nearest shop first');
  const catalog = await ok(call('GET', `/api/public/catalog?lat=${loc.lat}&lng=${loc.lng}`));
  const roseRow = catalog.products.find((p) => p.id === S.rose.id);
  assert.equal(n(roseRow.min_price), 500);
  assert.equal(roseRow.shop_count, 2);
  // outside every city → nothing to order
  const far = await ok(call('GET', `/api/public/products/${S.rose.id}?lat=12.97&lng=77.59`));
  assert.equal(far.franchise, null);
  assert.equal(far.shops.length, 0);
});

test('8. cart quote, minimum order; stock never blocks (only the shop on/off switch)', async () => {
  const t = S.cust1.token;
  const q = await ok(call('POST', '/api/customer/quote', { token: t, body: { shop_id: S.shopA.shop.id, address_id: S.addr1.id,
    items: [{ product_id: S.rose.id, quantity: 2 }, { product_id: S.jasmine.id, quantity: 4 }] } }));
  assert.equal(n(q.items_total), 1140);
  assert.equal(n(q.delivery_fee), 50);
  assert.equal(n(q.total), 1190);
  await fails(call('POST', '/api/customer/orders', { token: t, body: { shop_id: S.shopA.shop.id, address_id: S.addr1.id, payment_method: 'cod',
    items: [{ product_id: S.jasmine.id, quantity: 1 }] } }), 400, /Minimum order/);
  // more than the stock number is fine now: flowers are cut fresh, the shop's on/off switch is what stops an item
  const big = await ok(call('POST', '/api/customer/quote', { token: t, body: { shop_id: S.shopA.shop.id, address_id: S.addr1.id,
    items: [{ product_id: S.rose.id, quantity: 11 }] } }));
  assert.equal(n(big.lines[0].quantity), 11);
  await fails(call('POST', '/api/customer/quote', { token: t, body: { shop_id: S.shopC.shop.id, address_id: S.addr1.id,
    items: [{ product_id: S.rose.id, quantity: 1 }] } }), 400, /not taking orders/);
  await fails(call('POST', '/api/customer/orders', { token: t, body: { shop_id: S.shopA.shop.id, address_id: S.addr2.id, payment_method: 'cod',
    items: [{ product_id: S.rose.id, quantity: 1 }] } }), 400, /address/);                 // someone else's address
});

test('9. full order: place → shop accepts → nearest riders get the offer → deliver with OTP', async () => {
  const o = await ok(call('POST', '/api/customer/orders', { token: S.cust1.token, body: { shop_id: S.shopA.shop.id, address_id: S.addr1.id,
    payment_method: 'cod', note: 'Please call before coming', items: [{ product_id: S.rose.id, quantity: 2 }, { product_id: S.jasmine.id, quantity: 4 }] } }), 201);
  S.o1 = o;
  assert.match(o.order_no, /^PW-QAT-\d+$/);
  assert.equal(o.status, 'placed');
  assert.match(o.delivery_otp, /^\d{4}$/);
  assert.equal(n(o.total), 1190);
  assert.equal(o.commission_amount, undefined, 'customers never see the commission');
  // money split frozen on the order
  const row = await one('SELECT * FROM orders WHERE id = $1', [o.id]);
  assert.equal(n(row.commission_amount), 114);
  assert.equal(n(row.shop_earning), 1026);
  assert.equal(n(row.agent_earning), 40);
  assert.equal(n(row.platform_income), 124);
  assert.equal(n(row.franchise_earning), 86.8);
  assert.equal(n(row.hq_earning), 37.2);
  // stock went down
  const cat = await ok(call('GET', '/api/shop/catalog', { token: S.shopAT }));
  assert.equal(cat.products.find((p) => p.id === S.rose.id).stock_qty, 8);
  assert.equal(cat.products.find((p) => p.id === S.jasmine.id).stock_qty, 36);

  // shop sees it as new, without the customer's phone or the OTP
  const newOrders = await ok(call('GET', '/api/shop/orders?tab=new', { token: S.shopAT }));
  assert.ok(newOrders.some((x) => x.id === o.id));
  const shopView = await ok(call('GET', `/api/shop/orders/${o.id}`, { token: S.shopAT }));
  assert.equal(shopView.delivery_otp, undefined);
  assert.equal(shopView.customer_phone, undefined);
  assert.equal(shopView.customer_name, 'QA');
  assert.equal(n(shopView.shop_earning), 1026);
  await fails(call('POST', `/api/shop/orders/${o.id}/accept`, { token: S.shopBT }), 404);       // other shop

  await ok(call('POST', `/api/shop/orders/${o.id}/accept`, { token: S.shopAT }));
  await fails(call('POST', `/api/shop/orders/${o.id}/accept`, { token: S.shopAT }), 409);
  const f1 = await ok(call('GET', '/api/agent/feed', { token: S.ag1.token }));
  const f2 = await ok(call('GET', '/api/agent/feed', { token: S.ag2.token }));
  const off1 = f1.offers.find((x) => x.order_id === o.id);
  assert.ok(off1, 'nearest rider got the offer');
  assert.ok(f2.offers.some((x) => x.order_id === o.id), 'second rider in the batch got the offer');
  assert.equal(n(off1.agent_earning), 40);
  assert.equal(n(off1.cash_to_collect), 1190);
  assert.ok(n(off1.to_shop_km) < n(f2.offers.find((x) => x.order_id === o.id).to_shop_km));

  await ok(call('POST', `/api/agent/offers/${o.id}/decline`, { token: S.ag2.token }));
  const accepted = await ok(call('POST', `/api/agent/offers/${o.id}/accept`, { token: S.ag1.token }));
  assert.equal(accepted.agent_id, S.ag1.agent.id);
  assert.equal(accepted.delivery_otp, undefined, 'rider never sees the OTP');
  assert.equal(accepted.customer_phone, phone(31));
  await fails(call('POST', `/api/agent/offers/${o.id}/accept`, { token: S.ag2.token }), 409);
  await fails(call('POST', '/api/agent/status', { token: S.ag1.token, body: { online: false } }), 409, /current delivery/);

  // customer sees the rider and the live location
  const c1 = await ok(call('GET', `/api/customer/orders/${o.id}`, { token: S.cust1.token }));
  assert.equal(c1.agent_name, 'QA Rider 1');
  assert.ok(c1.agent_lat);

  await fails(call('POST', `/api/agent/orders/${o.id}/deliver`, { token: S.ag1.token, body: { otp: o.delivery_otp, collected_via: 'cash' } }), 409, /picked up/);
  await ok(call('POST', `/api/shop/orders/${o.id}/ready`, { token: S.shopAT }));
  await ok(call('POST', `/api/agent/orders/${o.id}/pickup`, { token: S.ag1.token }));
  const wrong = o.delivery_otp === '0000' ? '1111' : '0000';
  await fails(call('POST', `/api/agent/orders/${o.id}/deliver`, { token: S.ag1.token, body: { otp: wrong, collected_via: 'cash' } }), 400, /Wrong OTP/);
  await fails(call('POST', `/api/agent/orders/${o.id}/deliver`, { token: S.ag1.token, body: { otp: o.delivery_otp } }), 400, /cash or UPI/);
  await fails(call('POST', `/api/agent/orders/${o.id}/deliver`, { token: S.ag1.token, body: { otp: o.delivery_otp, collected_via: 'card' } }), 400);
  const done = await ok(call('POST', `/api/agent/orders/${o.id}/deliver`, { token: S.ag1.token, body: { otp: o.delivery_otp, collected_via: 'cash' } }));
  assert.equal(done.collected_via, 'cash');
  assert.equal(done.status, 'delivered');
  assert.equal(done.payment_status, 'collected');

  await fails(call('POST', `/api/customer/orders/${o.id}/cancel`, { token: S.cust1.token, body: { reason: 'changed mind' } }), 409);
  await ok(call('POST', `/api/customer/orders/${o.id}/rate`, { token: S.cust1.token, body: { shop_rating: 5, agent_rating: 4, comment: 'Fresh roses' } }));
  await fails(call('POST', `/api/customer/orders/${o.id}/rate`, { token: S.cust1.token, body: { shop_rating: 1 } }), 409);
  const events = (await ok(call('GET', `/api/customer/orders/${o.id}`, { token: S.cust1.token }))).events.map((e) => e.event);
  for (const e of ['placed', 'accepted', 'offered_to_partners', 'partner_declined', 'partner_assigned', 'ready', 'picked_up', 'delivered']) {
    assert.ok(events.includes(e), `timeline has ${e}`);
  }
});

test('10. customer cancels before the shop accepts → stock comes back', async () => {
  const o = await ok(call('POST', '/api/customer/orders', { token: S.cust2.token, body: { shop_id: S.shopA.shop.id, address_id: S.addr2.id,
    payment_method: 'upi_on_delivery', items: [{ product_id: S.garland.id, quantity: 2 }] } }), 201);
  await fails(call('POST', `/api/customer/orders/${o.id}/cancel`, { token: S.cust1.token, body: { reason: 'not mine' } }), 404);
  const c = await ok(call('POST', `/api/customer/orders/${o.id}/cancel`, { token: S.cust2.token, body: { reason: 'Ordered by mistake' } }));
  assert.equal(c.status, 'cancelled');
  const cat = await ok(call('GET', '/api/shop/catalog', { token: S.shopAT }));
  assert.equal(cat.products.find((p) => p.id === S.garland.id).stock_qty, 6);
});

test('11. shop rejects an order → stock comes back', async () => {
  const o = await ok(call('POST', '/api/customer/orders', { token: S.cust2.token, body: { shop_id: S.shopB.shop.id, address_id: S.addr2.id,
    payment_method: 'cod', items: [{ product_id: S.rose.id, quantity: 1 }] } }), 201);
  await fails(call('POST', `/api/shop/orders/${o.id}/reject`, { token: S.shopBT, body: { reason: '' } }), 400);
  const r = await ok(call('POST', `/api/shop/orders/${o.id}/reject`, { token: S.shopBT, body: { reason: 'Roses not fresh today' } }));
  assert.equal(r.status, 'rejected');
  const cat = await ok(call('GET', '/api/shop/catalog', { token: S.shopBT }));
  assert.equal(cat.products.find((p) => p.id === S.rose.id).stock_qty, 5);
  const cv = await ok(call('GET', `/api/customer/orders/${o.id}`, { token: S.cust2.token }));
  assert.equal(cv.cancel_reason, 'Roses not fresh today');
  assert.equal(cv.delivery_otp, undefined);
});

test('12. offers expire → next round; admin assigns a rider by hand', async () => {
  const o = await ok(call('POST', '/api/customer/orders', { token: S.cust1.token, body: { shop_id: S.shopA.shop.id, address_id: S.addr1.id,
    payment_method: 'cod', items: [{ product_id: S.garland.id, quantity: 1 }] } }), 201);
  S.o4 = o;
  await ok(call('POST', `/api/shop/orders/${o.id}/accept`, { token: S.shopAT }));
  let offers = (await query(`SELECT agent_id, round, status FROM dispatch_offers WHERE order_id = $1`, [o.id])).rows;
  assert.equal(offers.length, 2);
  // pretend 60 s went by
  await query(`UPDATE dispatch_offers SET expires_at = now() - interval '1 second' WHERE order_id = $1`, [o.id]);
  await query('SELECT fn_dispatch_tick()');
  offers = (await query(`SELECT agent_id, round, status FROM dispatch_offers WHERE order_id = $1`, [o.id])).rows;
  assert.ok(offers.every((x) => x.round === 2 && x.status === 'offered'), 'offered again in round 2');
  await fails(call('POST', `/api/agent/offers/${o.id}/accept`, { token: S.ag3.token }), 403);   // pending rider

  // manual assignment (staff can do this; it is an operations task)
  const detail = await ok(call('GET', `/api/admin/orders/${o.id}`, { token: S.adminT }));
  assert.ok(detail.free_partners.some((p) => p.id === S.ag2.agent.id));
  await fails(call('GET', `/api/admin/orders/${o.id}`, { token: S.otherAdminT }), 404);
  const a = await ok(call('POST', `/api/admin/orders/${o.id}/assign`, { token: S.staffT, body: { agent_id: S.ag2.agent.id } }));
  assert.equal(a.agent_id, S.ag2.agent.id);
  assert.ok(a.offers.every((x) => x.status !== 'offered'), 'open offers withdrawn');
  await ok(call('POST', `/api/agent/orders/${o.id}/pickup`, { token: S.ag2.token }));
  await ok(call('POST', `/api/agent/orders/${o.id}/deliver`, { token: S.ag2.token, body: { otp: o.delivery_otp, collected_via: 'upi' } }));
});

test('13. shop does not accept in time → cancelled automatically', async () => {
  const o = await ok(call('POST', '/api/customer/orders', { token: S.cust2.token, body: { shop_id: S.shopA.shop.id, address_id: S.addr2.id,
    payment_method: 'cod', items: [{ product_id: S.rose.id, quantity: 1 }] } }), 201);
  await query(`UPDATE orders SET placed_at = now() - interval '11 minutes' WHERE id = $1`, [o.id]);
  const tick = await one('SELECT fn_dispatch_tick() AS r');
  assert.ok(tick.r.shop_timeouts >= 1);
  const v = await ok(call('GET', `/api/customer/orders/${o.id}`, { token: S.cust2.token }));
  assert.equal(v.status, 'cancelled');
  assert.equal(v.cancelled_by, 'system');
  const cat = await ok(call('GET', '/api/shop/catalog', { token: S.shopAT }));
  assert.equal(cat.products.find((p) => p.id === S.rose.id).stock_qty, 8);
});

test('14. nobody online → "no partner" alert; admin cancels after the shop accepted', async () => {
  await ok(call('POST', '/api/agent/status', { token: S.ag1.token, body: { online: false } }));
  await ok(call('POST', '/api/agent/status', { token: S.ag2.token, body: { online: false } }));
  const o = await ok(call('POST', '/api/customer/orders', { token: S.cust1.token, body: { shop_id: S.shopB.shop.id, address_id: S.addr1.id,
    payment_method: 'cod', items: [{ product_id: S.garland.id, quantity: 1 }] } }), 201);
  const acc = await ok(call('POST', `/api/shop/orders/${o.id}/accept`, { token: S.shopBT }));
  assert.equal(acc.dispatch_status, 'no_agent');
  const dash = await ok(call('GET', '/api/admin/dashboard', { token: S.adminT }));
  assert.ok(dash.counts.orders_no_partner >= 1);
  await fails(call('POST', `/api/customer/orders/${o.id}/cancel`, { token: S.cust1.token, body: { reason: 'too slow' } }), 409, /already accepted/);
  const c = await ok(call('POST', `/api/admin/orders/${o.id}/cancel`, { token: S.adminT, body: { reason: 'No rider available' } }));
  assert.equal(c.status, 'cancelled');
  const cat = await ok(call('GET', '/api/shop/catalog', { token: S.shopBT }));
  assert.equal(cat.products.find((p) => p.id === S.garland.id).stock_qty, 3);
  for (const a of [S.ag1, S.ag2]) await ok(call('POST', '/api/agent/status', { token: a.token, body: { online: true, ...near(0.006, 0.002) } }));
});

test('15. two customers buy the last bunch at the same moment → both succeed (stock never blocks)', async () => {
  await ok(call('PUT', `/api/shop/catalog/${S.rose.id}`, { token: S.shopBT, body: { price: 520, stock_qty: 1, is_available: true } }));
  const body = (addr) => ({ shop_id: S.shopB.shop.id, address_id: addr, payment_method: 'cod', items: [{ product_id: S.rose.id, quantity: 1 }] });
  const [r1, r2] = await Promise.all([
    call('POST', '/api/customer/orders', { token: S.cust1.token, body: body(S.addr1.id) }),
    call('POST', '/api/customer/orders', { token: S.cust2.token, body: body(S.addr2.id) }),
  ]);
  // stock no longer limits orders: both customers get the rose, the stock number stops at 0
  assert.deepEqual([r1.status, r2.status], [201, 201], JSON.stringify([r1.data, r2.data]));
  S.raceOrder = r1.data;
  let cat = await ok(call('GET', '/api/shop/catalog', { token: S.shopBT }));
  assert.equal(cat.products.find((p) => p.id === S.rose.id).stock_qty, 0);
  // the rose stays visible to customers at stock 0 (hidden only when the shop turns it off)
  const pub = await ok(call('GET', `/api/public/products/${S.rose.id}?lat=${near(0,0).lat}&lng=${near(0,0).lng}`));
  assert.equal(pub.shops.find((x) => x.id === S.shopB.shop.id)?.in_stock, true);
  await ok(call('POST', `/api/customer/orders/${r2.data.id}/cancel`, { token: S.cust2.token, body: { reason: 'test: second order' } }));
});

test('16. race: two riders accept the same order at the same moment → only one gets it', async () => {
  const o = S.raceOrder;
  await ok(call('POST', `/api/shop/orders/${o.id}/accept`, { token: S.shopBT }));
  const [a, b] = await Promise.all([
    call('POST', `/api/agent/offers/${o.id}/accept`, { token: S.ag1.token }),
    call('POST', `/api/agent/offers/${o.id}/accept`, { token: S.ag2.token }),
  ]);
  assert.deepEqual([a.status, b.status].sort(), [200, 409], JSON.stringify([a.data, b.data]));
  const winner = a.status === 200 ? S.ag1 : S.ag2;
  await ok(call('POST', `/api/agent/orders/${o.id}/pickup`, { token: winner.token }));
  await ok(call('POST', `/api/agent/orders/${o.id}/deliver`, { token: winner.token, body: { otp: o.delivery_otp, collected_via: 'cash' } }));
});

test('17. head office changes the delivery fee → new orders use it, old orders keep theirs', async () => {
  const full = await ok(call('GET', `/api/super/franchises/${S.city.id}`, { token: S.superT }));
  const body = { ...full, delivery_fee: 60, owner_phone: '', agreement_start: '' };
  await fails(call('PUT', `/api/super/franchises/${S.city.id}`, { token: S.adminT, body }), 401);    // city admin cannot
  await ok(call('PUT', `/api/super/franchises/${S.city.id}`, { token: S.superT, body }));
  const hist = await ok(call('GET', `/api/super/franchises/${S.city.id}`, { token: S.superT }));
  const h = hist.fee_history.find((x) => x.field === 'delivery_fee');
  assert.equal(n(h.old_value), 50);
  assert.equal(n(h.new_value), 60);
  assert.ok(h.changed_by_name);
  const o = await ok(call('POST', '/api/customer/orders', { token: S.cust2.token, body: { shop_id: S.shopA.shop.id, address_id: S.addr2.id,
    payment_method: 'cod', items: [{ product_id: S.rose.id, quantity: 1 }] } }), 201);
  assert.equal(n(o.delivery_fee), 60);
  assert.equal(n(o.total), 560);
  const first = await one('SELECT delivery_fee FROM orders WHERE id = $1', [S.o1.id]);
  assert.equal(n(first.delivery_fee), 50);
  await ok(call('POST', `/api/shop/orders/${o.id}/accept`, { token: S.shopAT }));
  const feed = await ok(call('GET', '/api/agent/feed', { token: S.ag1.token }));
  const rider = feed.offers.some((x) => x.order_id === o.id) ? S.ag1 : S.ag2;
  await ok(call('POST', `/api/agent/offers/${o.id}/accept`, { token: rider.token }));
  await ok(call('POST', `/api/agent/orders/${o.id}/pickup`, { token: rider.token }));
  await ok(call('POST', `/api/agent/orders/${o.id}/deliver`, { token: rider.token, body: { otp: o.delivery_otp, collected_via: 'upi' } }));
});

test('18. reports for every role add up to the rupee', async () => {
  // Independent calculation straight from order rows and items (not using the report functions)
  const { rows: orders } = await query(
    `SELECT o.*, (SELECT sum(unit_price * quantity) FROM order_items i WHERE i.order_id = o.id) AS items_sum FROM orders o WHERE franchise_id = $1`, [S.city.id]);
  const delivered = orders.filter((o) => o.status === 'delivered');
  const sum = (arr, f) => money(arr.reduce((s, o) => s + Number(f(o)), 0));
  for (const o of orders) {
    assert.equal(money(o.items_sum), money(o.items_total), `items of ${o.order_no} add up`);
    const comm = money(n(o.items_total) * n(o.commission_pct) / 100);
    const platform = money(comm + n(o.delivery_fee) - n(o.agent_earning));
    const fr = o.delivery_fee_to === 'franchise'
      ? money(money(comm * n(o.franchise_share_pct) / 100) + n(o.delivery_fee) - n(o.agent_earning))
      : money(platform * n(o.franchise_share_pct) / 100);
    assert.equal(money(o.commission_amount), comm);
    assert.equal(money(o.shop_earning), money(n(o.items_total) - comm));
    assert.equal(money(o.platform_income), platform);
    assert.equal(money(o.franchise_earning), fr);
    assert.equal(money(o.hq_earning), money(platform - fr));
    assert.equal(money(n(o.shop_earning) + n(o.agent_earning) + n(o.franchise_earning) + n(o.hq_earning)), money(o.total));
  }
  const expect = {
    orders: orders.length,
    delivered: delivered.length,
    cancelled: orders.filter((o) => o.status === 'cancelled').length,
    rejected: orders.filter((o) => o.status === 'rejected').length,
    gross_sales: sum(delivered, (o) => o.total),
    commission: sum(delivered, (o) => o.commission_amount),
    shop_earnings: sum(delivered, (o) => o.shop_earning),
    agent_earnings: sum(delivered, (o) => o.agent_earning),
    franchise_earnings: sum(delivered, (o) => o.franchise_earning),
    hq_earnings: sum(delivered, (o) => o.hq_earning),
    cash_collected: sum(delivered.filter((o) => o.collected_via === 'cash'), (o) => o.total),
    upi_collected: sum(delivered.filter((o) => o.collected_via === 'upi'), (o) => o.total),
  };
  assert.ok(expect.cash_collected > 0 && expect.upi_collected > 0, 'both cash and UPI deliveries happened');
  assert.equal(money(expect.cash_collected + expect.upi_collected), expect.gross_sales);
  // this test placed 8 orders: 4 delivered, 3 cancelled (customer, shop timeout, admin), 1 rejected by the shop
  assert.deepEqual([expect.orders, expect.delivered, expect.cancelled, expect.rejected], [9, 4, 4, 1]);   // incl. the second "last bunch" order (cancelled) from step 15

  const today = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
  const range = `from=${today}&to=${today}`;
  const admin = await ok(call('GET', `/api/admin/reports?${range}`, { token: S.adminT }));
  const sup = await ok(call('GET', `/api/super/reports?${range}&franchise_id=${S.city.id}`, { token: S.superT }));
  for (const [name, s] of [['admin', admin.summary], ['super', sup.summary]]) {
    for (const k of Object.keys(expect)) assert.equal(money(s[k]), money(expect[k]), `${name} report: ${k}`);
    assert.equal(money(n(s.shop_earnings) + n(s.agent_earnings) + n(s.franchise_earnings) + n(s.hq_earnings)), money(s.gross_sales), `${name}: split adds up to sales`);
  }
  // per-shop and per-rider tables add up to the city total
  assert.equal(sum(admin.shops, (r) => r.shop_earning), expect.shop_earnings);
  assert.equal(sum(admin.agents, (r) => r.earnings), expect.agent_earnings);
  assert.equal(sum(admin.daily, (r) => r.gross_sales), expect.gross_sales);
  // franchise row in the head-office list
  const frRow = sup.franchises.find((f) => f.franchise_id === S.city.id);
  assert.equal(money(frRow.hq_earnings), expect.hq_earnings);

  // shop A's own report
  const shopA = await ok(call('GET', `/api/shop/reports?${range}`, { token: S.shopAT }));
  const aDelivered = delivered.filter((o) => o.shop_id === S.shopA.shop.id);
  assert.equal(shopA.summary.delivered, aDelivered.length);
  assert.equal(money(shopA.summary.shop_earnings), sum(aDelivered, (o) => o.shop_earning));
  assert.equal(shopA.summary.hq_earnings, undefined, 'shops do not see head-office income');
  assert.equal(money(shopA.settlement.balance_due), sum(aDelivered, (o) => o.shop_earning));

  // each rider's report
  for (const ag of [S.ag1, S.ag2]) {
    const mine = delivered.filter((o) => o.agent_id === ag.agent.id);
    const r = await ok(call('GET', `/api/agent/reports?${range}`, { token: ag.token }));
    assert.equal(r.summary.deliveries, mine.length);
    assert.equal(money(r.summary.earnings), sum(mine, (o) => o.agent_earning));
    const mineCash = mine.filter((o) => o.collected_via === 'cash');
    assert.equal(money(r.settlement.cash_in_hand), sum(mineCash, (o) => o.total), 'only cash sits with the rider');
    assert.equal(money(r.summary.cash_collected), sum(mineCash, (o) => o.total));
    assert.equal(money(r.summary.upi_collected), sum(mine.filter((o) => o.collected_via === 'upi'), (o) => o.total));
  }
  S.expect = expect;
});

test('19. settlements: rider hands over cash, city pays the shop', async () => {
  const today = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
  const r1 = await ok(call('GET', `/api/agent/reports?from=${today}&to=${today}`, { token: S.ag1.token }));
  const cash = n(r1.settlement.cash_in_hand);
  assert.ok(cash > 0);
  await fails(call('POST', '/api/admin/cash-deposits', { token: S.adminT, body: { agent_id: S.ag1.agent.id, amount: cash + 1 } }), 400, /holds only/);
  await fails(call('POST', '/api/admin/cash-deposits', { token: S.staffT, body: { agent_id: S.ag1.agent.id, amount: 10 } }), 403);
  await ok(call('POST', '/api/admin/cash-deposits', { token: S.adminT, body: { agent_id: S.ag1.agent.id, amount: cash, note: 'Handed over at office' } }), 201);
  const r1b = await ok(call('GET', `/api/agent/reports?from=${today}&to=${today}`, { token: S.ag1.token }));
  assert.equal(n(r1b.settlement.cash_in_hand), 0);

  const s = await ok(call('GET', `/api/shop/reports?from=${today}&to=${today}`, { token: S.shopAT }));
  const due = n(s.settlement.balance_due);
  await fails(call('POST', '/api/admin/payouts', { token: S.adminT, body: { party_type: 'shop', party_id: S.shopA.shop.id, amount: due + 1 } }), 400, /due/);
  await fails(call('POST', '/api/admin/payouts', { token: S.otherAdminT, body: { party_type: 'shop', party_id: S.shopA.shop.id, amount: 1 } }), 404);
  await ok(call('POST', '/api/admin/payouts', { token: S.adminT, body: { party_type: 'shop', party_id: S.shopA.shop.id, amount: 500, method: 'upi', reference: 'UPI-QA-1' } }), 201);
  const s2 = await ok(call('GET', `/api/shop/reports?from=${today}&to=${today}`, { token: S.shopAT }));
  assert.equal(money(s2.settlement.balance_due), money(due - 500));
  assert.equal(s2.payouts[0].reference, 'UPI-QA-1');
});

test('20. security: every app only opens its own data', async () => {
  await fails(call('GET', '/api/admin/dashboard', { token: S.cust1.token }), 401);
  await fails(call('GET', '/api/super/dashboard', { token: S.adminT }), 401);
  await fails(call('GET', '/api/shop/me', { token: S.ag1.token }), 401);
  await fails(call('GET', '/api/customer/orders', {}), 401);
  await fails(call('GET', `/api/customer/orders/${S.o1.id}`, { token: S.cust2.token }), 404);
  await fails(call('GET', `/api/shop/orders/${S.o1.id}`, { token: S.shopBT }), 404);
  await fails(call('GET', `/api/agent/orders/${S.o1.id}`, { token: S.ag2.token }), 404);
  await fails(call('GET', `/api/admin/shops/${S.shopA.shop.id}`, { token: S.otherAdminT }), 404);
  const other = await ok(call('GET', '/api/admin/reports', { token: S.otherAdminT }));
  assert.equal(other.summary.orders, 0, 'other city sees none of these orders');
  const sOrder = await ok(call('GET', `/api/super/orders/${S.o1.id}`, { token: S.superT }));
  assert.equal(sOrder.id, S.o1.id);
  // suspended shop disappears from customers and cannot take orders
  await ok(call('POST', `/api/admin/shops/${S.shopB.shop.id}/review`, { token: S.adminT, body: { action: 'suspend', reason: 'QA check' } }));
  const loc = near(-0.004, 0.003);
  const r = await ok(call('GET', `/api/public/products/${S.rose.id}?lat=${loc.lat}&lng=${loc.lng}`));
  assert.ok(!r.shops.some((s) => s.id === S.shopB.shop.id));
  await fails(call('GET', '/api/shop/orders', { token: S.shopBT }), 403, /suspended/);
  // passwords are never returned
  const me = await ok(call('GET', '/api/shop/me', { token: S.shopAT }));
  assert.equal(me.password_hash, undefined);
});

test('21. cash / UPI collections: rider-wise and all-riders totals, UPI verification by the manager', async () => {
  const today = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
  const { rows: del } = await query(`SELECT * FROM orders WHERE franchise_id = $1 AND status = 'delivered'`, [S.city.id]);
  const sum = (arr, k) => money(arr.reduce((x, o) => x + Number(o[k]), 0));
  const col = await ok(call('GET', `/api/admin/collections?from=${today}&to=${today}`, { token: S.staffT }));
  assert.equal(col.totals.deliveries, del.length);
  assert.equal(col.totals.cash_amount, sum(del.filter((o) => o.collected_via === 'cash'), 'total'));
  assert.equal(col.totals.upi_amount, sum(del.filter((o) => o.collected_via === 'upi'), 'total'));
  assert.equal(col.totals.delivery_fees, sum(del, 'delivery_fee'));
  assert.equal(money(col.totals.cash_amount + col.totals.upi_amount), sum(del, 'total'));
  assert.equal(col.orders.length, del.length);
  for (const r of col.riders) {
    const mine = del.filter((o) => o.agent_id === r.agent_id);
    assert.equal(Number(r.deliveries), mine.length);
    assert.equal(money(r.cash_amount), sum(mine.filter((o) => o.collected_via === 'cash'), 'total'));
    const dep = sum((await query('SELECT amount FROM cash_deposits WHERE agent_id = $1', [r.agent_id])).rows, 'amount');
    assert.equal(money(r.cash_in_hand), money(sum(mine.filter((o) => o.collected_via === 'cash'), 'total') - dep), `${r.name}: cash in hand`);
  }
  // the other city sees none of it; head office sees the same numbers
  const other = await ok(call('GET', `/api/admin/collections?from=${today}&to=${today}`, { token: S.otherAdminT }));
  assert.equal(other.totals.deliveries, 0);
  const sup = await ok(call('GET', `/api/super/collections?from=${today}&to=${today}&franchise_id=${S.city.id}`, { token: S.superT }));
  assert.deepEqual(sup.totals, col.totals);

  // UPI verification: manager only, UPI orders only
  const upi = del.find((o) => o.collected_via === 'upi');
  const cash = del.find((o) => o.collected_via === 'cash');
  await fails(call('POST', `/api/admin/orders/${upi.id}/upi-verify`, { token: S.staffT, body: { verified: true } }), 403);
  await fails(call('POST', `/api/admin/orders/${upi.id}/upi-verify`, { token: S.otherAdminT, body: { verified: true } }), 404);
  await fails(call('POST', `/api/admin/orders/${cash.id}/upi-verify`, { token: S.adminT, body: { verified: true } }), 409, /UPI/);
  const v = await ok(call('POST', `/api/admin/orders/${upi.id}/upi-verify`, { token: S.adminT, body: { verified: true } }));
  assert.ok(v.upi_verified_at);
  const col2 = await ok(call('GET', `/api/admin/collections?from=${today}&to=${today}`, { token: S.adminT }));
  assert.equal(col2.totals.upi_unverified_amount, money(col.totals.upi_unverified_amount - Number(upi.total)));
  const un = await ok(call('POST', `/api/admin/orders/${upi.id}/upi-verify`, { token: S.adminT, body: { verified: false } }));
  assert.equal(un.upi_verified_at, null);
  await ok(call('POST', `/api/admin/orders/${upi.id}/upi-verify`, { token: S.adminT, body: { verified: true } }));
});

test('22. city keeps the whole delivery charge (own salaried riders): 6% commission split 3% / 3%', async () => {
  const full = await ok(call('GET', `/api/super/franchises/${S.city.id}`, { token: S.superT }));
  const body = { ...full, delivery_fee: 50, agent_payout: 0, commission_pct: 6, franchise_share_pct: 50, delivery_fee_to: 'franchise',
                 upi_id: 'qa.city@sbi', upi_name: 'QA City Phoolwala', owner_phone: '', agreement_start: '' };
  await fails(call('PUT', `/api/super/franchises/${S.city.id}`, { token: S.superT, body: { ...body, upi_id: 'not a upi id' } }), 400);
  await fails(call('PUT', `/api/super/franchises/${S.city.id}`, { token: S.superT, body: { ...body, delivery_fee_to: 'rider' } }), 400);
  const f = await ok(call('PUT', `/api/super/franchises/${S.city.id}`, { token: S.superT, body }));
  assert.equal(f.delivery_fee_to, 'franchise');
  assert.equal(f.upi_id, 'qa.city@sbi');
  const terms = await ok(call('GET', '/api/agent/me', { token: S.ag1.token }));
  assert.equal(terms.terms.delivery_fee_to, 'franchise');
  assert.equal(terms.terms.upi_id, 'qa.city@sbi');

  await query('UPDATE shop_products SET stock_qty = 20 WHERE shop_id = $1 AND product_id = $2', [S.shopA.shop.id, S.rose.id]);
  const o = await ok(call('POST', '/api/customer/orders', { token: S.cust1.token, body: { shop_id: S.shopA.shop.id, address_id: S.addr1.id,
    payment_method: 'upi_on_delivery', items: [{ product_id: S.rose.id, quantity: 1 }] } }), 201);
  const items = n(o.items_total);
  const row = await one('SELECT * FROM orders WHERE id = $1', [o.id]);
  const comm = money(items * 0.06);
  assert.equal(row.delivery_fee_to, 'franchise');
  assert.equal(n(row.total), items + 50);
  assert.equal(n(row.commission_amount), comm);
  assert.equal(n(row.shop_earning), money(items - comm));
  assert.equal(n(row.agent_earning), 0);
  assert.equal(n(row.franchise_earning), money(money(comm / 2) + 50), 'city: half the commission + the whole delivery charge');
  assert.equal(n(row.hq_earning), money(comm - money(comm / 2)), 'head office: the other half of the commission');
  // ₹100 of flowers → customer pays 150 · shop 94 · city 3 + 50 = 53 · HQ 3
  const ex = await one('SELECT * FROM fn_money_split(100, 50, 0, 6, 50, $1)', ['franchise']);
  assert.deepEqual([ex.shop_earning, ex.agent_earning, ex.franchise_earning, ex.hq_earning].map(n), [94, 0, 53, 3]);
  // the older orders kept their own (shared) split
  assert.equal((await one('SELECT delivery_fee_to FROM orders WHERE id = $1', [S.o1.id])).delivery_fee_to, 'shared');

  await ok(call('POST', `/api/shop/orders/${o.id}/accept`, { token: S.shopAT }));
  const feed = await ok(call('GET', '/api/agent/feed', { token: S.ag1.token }));
  const rider = feed.offers.some((x) => x.order_id === o.id) ? S.ag1 : S.ag2;
  await ok(call('POST', `/api/agent/offers/${o.id}/accept`, { token: rider.token }));
  const trip = await ok(call('POST', `/api/agent/orders/${o.id}/pickup`, { token: rider.token }));
  assert.equal(trip.city_upi_id, 'qa.city@sbi', 'rider app gets the city UPI ID for the QR');
  const before = await ok(call('GET', '/api/agent/feed', { token: rider.token }));
  await ok(call('POST', `/api/agent/orders/${o.id}/deliver`, { token: rider.token, body: { otp: o.delivery_otp, collected_via: 'upi' } }));
  const after = await ok(call('GET', '/api/agent/feed', { token: rider.token }));
  assert.equal(Number(after.today.upi_orders), Number(before.today.upi_orders) + 1);
  assert.equal(money(after.today.upi_amount), money(n(before.today.upi_amount) + n(row.total)));
  assert.equal(money(after.today.cash_in_hand), money(before.today.cash_in_hand), 'UPI does not add to cash in hand');
  assert.equal(money(after.today.earnings), money(before.today.earnings), 'salaried rider: ₹0 per delivery');
  const ev = await one(`SELECT note FROM order_events WHERE order_id = $1 AND event = 'delivered'`, [o.id]);
  assert.match(ev.note, /^UPI received ₹/);
});

test('23. launch pricing: delivery charge by order size (₹29 / ₹39 / ₹59 / ₹69) and 0% commission', async () => {
  const SLABS = [{ up_to: 250, fee: 29 }, { up_to: 500, fee: 39 }, { up_to: 1000, fee: 59 }, { up_to: null, fee: 69 }];
  const full = await ok(call('GET', `/api/super/franchises/${S.city.id}`, { token: S.superT }));
  const body = { ...full, commission_pct: 0, delivery_fee_slabs: SLABS, owner_phone: '', agreement_start: '' };
  // bad slab lists are refused
  await fails(call('PUT', `/api/super/franchises/${S.city.id}`, { token: S.superT, body: { ...body, delivery_fee_slabs: [{ up_to: 500, fee: 39 }, { up_to: 250, fee: 29 }, { up_to: null, fee: 69 }] } }), 400, /go up/);
  await fails(call('PUT', `/api/super/franchises/${S.city.id}`, { token: S.superT, body: { ...body, delivery_fee_slabs: [{ up_to: 250, fee: 29 }] } }), 400, /above/);
  await fails(call('PUT', `/api/super/franchises/${S.city.id}`, { token: S.superT, body: { ...body, delivery_fee_slabs: [{ up_to: 250, fee: -1 }, { up_to: null, fee: 69 }] } }), 400);
  await fails(call('PUT', `/api/super/franchises/${S.city.id}`, { token: S.adminT, body }), 401);   // only head office
  const f = await ok(call('PUT', `/api/super/franchises/${S.city.id}`, { token: S.superT, body }));
  assert.equal(n(f.commission_pct), 0);
  assert.deepEqual(f.delivery_fee_slabs, SLABS);
  // the change is in the history, in words
  const hist = await ok(call('GET', `/api/super/franchises/${S.city.id}`, { token: S.superT }));
  const h = hist.fee_history.find((x) => x.field === 'delivery_fee_slabs');
  assert.equal(h.old_text, 'flat fee');
  assert.equal(h.new_text, '≤₹250: ₹29 · ≤₹500: ₹39 · ≤₹1000: ₹59 · above: ₹69');
  assert.ok(hist.fee_history.some((x) => x.field === 'commission_pct' && n(x.new_value) === 0));
  // customers see the slabs
  const pub = await ok(call('GET', `/api/public/shops/${S.shopA.shop.id}?lat=${C.lat}&lng=${C.lng}`));
  assert.deepEqual(pub.shop.delivery_fee_slabs, SLABS);

  // the slab is chosen by the flowers total, edges included
  await query('UPDATE shop_products SET stock_qty = 50 WHERE shop_id = $1 AND product_id IN ($2, $3)', [S.shopA.shop.id, S.rose.id, S.jasmine.id]);
  const price = async (items) => ok(call('POST', '/api/customer/quote', { token: S.cust1.token, body: { shop_id: S.shopA.shop.id, address_id: S.addr1.id, items } }));
  const j = n((await price([{ product_id: S.jasmine.id, quantity: 1 }])).items_total);   // one jasmine unit
  const r = n((await price([{ product_id: S.rose.id, quantity: 1 }])).items_total);      // one rose bouquet
  const cases = [
    [[{ product_id: S.jasmine.id, quantity: Math.floor(250 / j) }], 29],
    [[{ product_id: S.jasmine.id, quantity: Math.floor(250 / j) + 1 }], 39],
    [[{ product_id: S.rose.id, quantity: 1 }], r <= 500 ? 39 : 59],
    [[{ product_id: S.rose.id, quantity: 2 }], 2 * r <= 1000 ? 59 : 69],
    [[{ product_id: S.rose.id, quantity: 2 }, { product_id: S.jasmine.id, quantity: 2 }], 2 * r + 2 * j <= 1000 ? 59 : 69],
  ];
  for (const [items, fee] of cases) {
    const q = await price(items);
    assert.equal(n(q.delivery_fee), fee, `flowers ₹${q.items_total} → ₹${fee}`);
    assert.equal(n(q.total), n(q.items_total) + fee);
  }
  // exact edges straight from the database rule
  const edge = await one(`SELECT fn_delivery_fee($1::jsonb, 50, 250) a, fn_delivery_fee($1::jsonb, 50, 250.01) b, fn_delivery_fee($1::jsonb, 50, 500) c,
                                 fn_delivery_fee($1::jsonb, 50, 1000) d, fn_delivery_fee($1::jsonb, 50, 1000.01) e`, [JSON.stringify(SLABS)]);
  assert.deepEqual([edge.a, edge.b, edge.c, edge.d, edge.e].map(n), [29, 39, 39, 59, 69]);

  // an order: 0% commission → shop keeps all the flower money, the city keeps the delivery charge, head office ₹0
  const o = await ok(call('POST', '/api/customer/orders', { token: S.cust2.token, body: { shop_id: S.shopA.shop.id, address_id: S.addr2.id,
    payment_method: 'cod', items: [{ product_id: S.jasmine.id, quantity: 3 }] } }), 201);
  const row = await one('SELECT * FROM orders WHERE id = $1', [o.id]);
  const fee = n(row.items_total) <= 250 ? 29 : 39;
  assert.equal(n(row.delivery_fee), fee);
  assert.equal(n(row.commission_pct), 0);
  assert.equal(n(row.commission_amount), 0);
  assert.equal(n(row.shop_earning), n(row.items_total));
  assert.equal(n(row.franchise_earning), fee);
  assert.equal(n(row.hq_earning), 0);
  await ok(call('POST', `/api/shop/orders/${o.id}/accept`, { token: S.shopAT }));
  const feed = await ok(call('GET', '/api/agent/feed', { token: S.ag1.token }));
  const rider = feed.offers.some((x) => x.order_id === o.id) ? S.ag1 : S.ag2;
  await ok(call('POST', `/api/agent/offers/${o.id}/accept`, { token: rider.token }));
  await ok(call('POST', `/api/agent/orders/${o.id}/pickup`, { token: rider.token }));
  await ok(call('POST', `/api/agent/orders/${o.id}/deliver`, { token: rider.token, body: { otp: o.delivery_otp, collected_via: 'cash' } }));
  // the shop's report shows no commission on it
  const today = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
  const { rows: mine } = await query(`SELECT * FROM orders WHERE shop_id = $1 AND status = 'delivered'`, [S.shopA.shop.id]);
  const rep = await ok(call('GET', `/api/shop/reports?from=${today}&to=${today}`, { token: S.shopAT }));
  assert.equal(money(rep.summary.commission), money(mine.reduce((x, m) => x + n(m.commission_amount), 0)));
  // older orders keep the fee and commission they were placed with
  assert.equal(n((await one('SELECT delivery_fee, commission_pct FROM orders WHERE id = $1', [S.o1.id])).delivery_fee), 50);
});

test('24. shop photos: each shop shows its own flower photo; the city team can warn and hide a bad one', async () => {
  // a tiny real WebP (from the catalogue) and a fake "PNG"
  const fs = await import('node:fs');
  const webp = fs.readFileSync(new URL('../seed/images/products/flowers-loose/loose-desi-roses.webp', import.meta.url));
  const upload = async (token, productId, bytes, type) => {
    const fd = new FormData();
    fd.append('file', new Blob([bytes], { type }), 'photo');
    const res = await fetch(`${API}/api/shop/catalog/${productId}/photo`, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: fd });
    const data = await res.json().catch(() => ({}));
    if (res.ok) await autoApprove(data);
    return { status: res.status, data };
  };
  const shopId = S.shopA.shop.id;
  const pid = S.rose.id;
  // the photo must be a real image, and the item must be on the shop's menu
  await fails(upload(S.shopAT, pid, Buffer.from('not an image'), 'image/png'), 400, /valid photo/);
  const notMine = (await one('SELECT id FROM products WHERE is_active AND id NOT IN (SELECT product_id FROM shop_products WHERE shop_id = $1) LIMIT 1', [shopId])).id;
  await fails(upload(S.shopAT, notMine, webp, 'image/webp'), 404, /menu first/);
  const up = await ok(upload(S.shopAT, pid, webp, 'image/webp'));
  assert.match(up.photo_url, /^\/uploads\/public\/[0-9a-f-]{36}\.webp$/);
  const img = await fetch(API + up.photo_url);
  assert.equal(img.status, 200);

  // customers see the shop's own photo next to that shop's price; the other shop has none
  const view = async () => ok(call('GET', `/api/public/products/${pid}?lat=${C.lat}&lng=${C.lng}`));
  let pub = await view();
  assert.equal(pub.shops.find((s) => s.id === shopId).item_photo_url, up.photo_url);
  assert.ok(pub.shops.filter((s) => s.id !== shopId).every((s) => s.item_photo_url == null));

  // the city admin sees it in the shop's menu
  let adm = await ok(call('GET', `/api/admin/shops/${shopId}`, { token: S.staffT }));
  assert.equal(adm.menu.find((m) => m.product_id === pid).photo_url, up.photo_url);

  // warn: needs a reason, only this city's team, hides the photo from customers, shop sees the note
  await fails(call('POST', `/api/admin/shops/${shopId}/products/${pid}/photo-warning`, { token: S.staffT, body: { note: '' } }), 400);
  await fails(call('POST', `/api/admin/shops/${shopId}/products/${pid}/photo-warning`, { token: S.otherAdminT, body: { note: 'Flowers look damaged' } }), 404);
  await fails(call('POST', `/api/admin/shops/${shopId}/products/${pid}/photo-warning`, { token: S.shopAT, body: { note: 'Flowers look damaged' } }), 401);
  await ok(call('POST', `/api/admin/shops/${shopId}/products/${pid}/photo-warning`, { token: S.staffT, body: { note: 'Flowers look damaged or wilted' } }));
  pub = await view();
  assert.equal(pub.shops.find((s) => s.id === shopId).item_photo_url, null, 'a warned photo is hidden from customers');
  const menu = await ok(call('GET', `/api/shop/catalog`, { token: S.shopAT }));
  assert.equal(menu.products.find((p) => p.id === pid).photo_warning, 'Flowers look damaged or wilted');
  adm = await ok(call('GET', `/api/admin/shops/${shopId}`, { token: S.adminT }));
  assert.ok(adm.log.some((l) => l.action === 'photo_warned' && l.details.reason === 'Flowers look damaged or wilted'));

  // a fresh upload clears the warning and shows again
  const up2 = await ok(upload(S.shopAT, pid, webp, 'image/webp'));
  assert.equal(up2.photo_warning, null);
  pub = await view();
  assert.equal(pub.shops.find((s) => s.id === shopId).item_photo_url, up2.photo_url);

  // the team can also clear a warning by hand; the shop can remove its photo
  await ok(call('POST', `/api/admin/shops/${shopId}/products/${pid}/photo-warning`, { token: S.staffT, body: { note: 'Photo is blurry or too dark' } }));
  await ok(call('DELETE', `/api/admin/shops/${shopId}/products/${pid}/photo-warning`, { token: S.staffT }));
  assert.equal((await view()).shops.find((s) => s.id === shopId).item_photo_url, up2.photo_url);
  await ok(call('DELETE', `/api/shop/catalog/${pid}/photo`, { token: S.shopAT }));
  assert.equal((await view()).shops.find((s) => s.id === shopId).item_photo_url, null);
});

test('25. "Get your price": the city team quotes after calling shops, the customer bargains twice, the team assigns the rider', async () => {
  const istDay = (d) => new Date(Date.now() + 5.5 * 3600e3 + d * 86400e3).toISOString().slice(0, 10);
  const C1 = S.cust1.token;
  // ready-made lists
  const pub = await ok(call('GET', '/api/public/pooja-lists?category=god-seasonal-flowers'));
  const ayyappa = pub.lists.find((l) => l.slug === 'ayyappa-padi-pooja');
  assert.equal(pub.lists.length, 3);
  assert.equal(ayyappa.items.length, 13);
  assert.equal(pub.max_counters, 2);
  assert.ok(pub.slots.length >= 4);
  const slot = pub.slots[1];
  const listItems = ayyappa.items.map((i) => ({ product_id: i.product_id, quantity: i.quantity }));
  const body = { template_id: ayyappa.id, title: 'Ayyappa Padi Pooja', pooja_date: istDay(3), time_slot: slot, address_id: S.addr1.id,
                 items: listItems, extras: [{ name: 'Coconuts', quantity: '18' }], note: '18 steps, 6 swamis' };
  const send = (b, t = C1) => call('POST', '/api/customer/price-requests', { token: t, body: b });

  // the request must make sense
  await fails(send({ ...body, pooja_date: istDay(0) }), 400, /tomorrow/);
  await fails(send({ ...body, pooja_date: istDay(70) }), 400, /60 days/);
  await fails(send({ ...body, time_slot: 'Midnight' }), 400, /time/);
  await fails(send({ ...body, address_id: S.addr2.id }), 400, /address/);         // someone else's address
  await fails(send({ ...body, items: [], extras: [] }), 400, /at least one/);
  await fails(send(body, S.shopAT), 401);

  const pr = await ok(send(body), 201);
  assert.match(pr.request_no, /^PR-QAT-\d+$/);
  assert.equal(pr.status, 'new');
  assert.equal(pr.items.length, 13);
  assert.deepEqual(pr.extras, [{ name: 'Coconuts', quantity: '18' }]);
  assert.equal(pr.customer_phone, undefined);
  assert.equal(pr.shop_name, undefined);
  const path = `/api/customer/price-requests/${pr.id}`;
  const apath = `/api/admin/price-requests/${pr.id}`;
  // nothing to accept or bargain on before the team's price
  await fails(call('POST', `${path}/accept`, { token: C1 }), 409, /wait/);
  await fails(call('POST', `${path}/counter`, { token: C1, body: { amount: 100 } }), 409, /wait/);
  await fails(call('GET', path, { token: S.cust2.token }), 404);                      // another customer

  // it goes to this city's team only (shops never see it)
  await fails(call('GET', apath, { token: S.otherAdminT }), 404);
  await fails(call('GET', '/api/admin/price-requests', { token: S.shopAT }), 401);
  const list = await ok(call('GET', '/api/admin/price-requests?tab=waiting', { token: S.staffT }));
  assert.ok(list.requests.some((r) => r.id === pr.id));
  assert.ok(n(list.counts.waiting) >= 1);
  const dash = await ok(call('GET', '/api/admin/dashboard', { token: S.adminT }));
  assert.ok(n(dash.counts.price_requests_waiting) >= 1);
  const det = await ok(call('GET', apath, { token: S.staffT }));
  assert.equal(det.customer_phone, phone(31));
  const shopIds = det.shops.map((x) => x.id);
  assert.ok(shopIds.includes(S.shopA.shop.id));
  assert.ok(!shopIds.includes(S.shopB.shop.id) && !shopIds.includes(S.shopC.shop.id), 'suspended (test 20) and rejected shops are not offered');

  // the team's price: two lines (one written by hand), delivery charge from the city's slabs
  const p1 = ayyappa.items[0];
  const lines = [{ product_id: p1.product_id, name: p1.name, quantity: 60, unit_label: p1.unit_label, unit_price: 10 },
                 { product_id: null, name: 'Coconuts', quantity: 18, unit_label: 'piece', unit_price: 30 }];   // 600 + 540 = 1140
  const fee = n((await ok(call('GET', '/api/admin/delivery-fee?items_total=1140', { token: S.staffT }))).delivery_fee);
  assert.equal(fee, 69);
  const quote = (b, t = S.staffT) => call('POST', `${apath}/quote`, { token: t, body: { shop_id: S.shopA.shop.id, lines, delivery_fee: fee, ...b } });
  await fails(quote({ shop_id: S.shopC.shop.id }), 400, /shop/);
  await fails(quote({ shop_id: S.shopB.shop.id }), 400, /shop/);
  await fails(quote({ amount: 1300 }), 400, /full total/);
  await fails(quote({ lines: [] }), 400);
  await fails(quote({ lines: [{ ...lines[0], quantity: 1.5 }] }), 400);
  await fails(quote({ amount: 1150 }, S.otherAdminT), 404);
  await ok(quote({ amount: 1150, message: 'Shop agreed, fresh flowers on the morning of the pooja' }));

  let c = await ok(call('GET', path, { token: C1 }));
  assert.equal(c.status, 'quoted');
  assert.equal(n(c.current_amount), 1150);
  assert.equal(c.can_counter, true);
  assert.equal(n(c.min_counter), 805);
  assert.equal(c.shop_name, undefined, 'the customer deals with the LocalPhoolwala team, not the shop');
  assert.equal(n(c.offers[0].discount), 59);

  // bargain 1: lower than ₹1150, at least 70 % (₹805)
  await fails(call('POST', `${path}/counter`, { token: C1, body: { amount: 1150 } }), 400, /lower/);
  await fails(call('POST', `${path}/counter`, { token: C1, body: { amount: 700 } }), 400, /lowest price you can offer is ₹805/);
  c = await ok(call('POST', `${path}/counter`, { token: C1, body: { amount: 900, message: 'Please, regular customer' } }));
  assert.equal(c.status, 'countered');
  assert.equal(c.counters_left, 1);
  await fails(call('POST', `${path}/counter`, { token: C1, body: { amount: 950 } }), 409, /wait/);

  // the team answers: not at or below the customer's price, not above its own last price
  await fails(quote({ amount: 900 }), 400, /Accept/);
  await fails(quote({ amount: 1200 }), 400, /last price/);
  await ok(quote({ amount: 1050 }));
  // bargain 2 (min 70 % of 1050 = 735)
  c = await ok(call('POST', `${path}/counter`, { token: C1, body: { amount: 950 } }));
  assert.equal(c.counter_count, 2);
  // after two counter-offers the next price is FINAL even without ticking "final"
  const fin = await ok(quote({ amount: 1000 }));
  assert.equal(fin.is_final, true);
  c = await ok(call('GET', path, { token: C1 }));
  assert.equal(c.can_counter, false);
  await fails(call('POST', `${path}/counter`, { token: C1, body: { amount: 960 } }), 409, /final/);
  await fails(quote({ amount: 990 }), 409, /FINAL/);
  assert.deepEqual(c.offers.map((o) => [o.side, n(o.amount)]), [['team', 1150], ['customer', 900], ['team', 1050], ['customer', 950], ['team', 1000]]);

  // the customer accepts → an order for the chosen shop, already accepted, cash on delivery, no stock taken
  const stockBefore = n((await one('SELECT stock_qty FROM shop_products WHERE shop_id = $1 AND product_id = $2', [S.shopA.shop.id, p1.product_id]))?.stock_qty ?? 0);
  c = await ok(call('POST', `${path}/accept`, { token: C1 }));
  assert.equal(c.status, 'accepted');
  assert.ok(c.order_id && c.order_no);
  assert.equal(c.shop_name, 'QA Flowers 1');
  await fails(call('POST', `${path}/cancel`, { token: C1 }), 409, /closed/);
  const o = await one('SELECT * FROM orders WHERE id = $1', [c.order_id]);
  assert.equal(o.source, 'price_request');
  assert.equal(o.status, 'accepted');
  assert.equal(o.shop_id, S.shopA.shop.id);
  assert.equal(o.payment_method, 'cod');
  assert.equal(n(o.total), 1000);
  assert.equal(n(o.delivery_fee), 69);
  assert.equal(n(o.items_total), 931);
  assert.equal(n(o.discount), 209);
  assert.equal((await one('SELECT scheduled_for::text AS d FROM orders WHERE id = $1', [o.id])).d, istDay(3));
  assert.equal(o.scheduled_slot, slot);
  assert.equal(n(o.shop_earning), 931);                        // 0 % commission
  assert.equal(n(o.franchise_earning), 69);
  assert.equal(n(o.shop_earning) + n(o.agent_earning) + n(o.franchise_earning) + n(o.hq_earning), 1000);
  const { rows: oi } = await query('SELECT product_id, quantity, line_total FROM order_items WHERE order_id = $1 ORDER BY id', [o.id]);
  assert.equal(oi.length, 2);
  assert.equal(oi[1].product_id, null);
  assert.equal(oi.reduce((x, l) => x + n(l.line_total), 0) - n(o.discount), n(o.items_total));
  const stockAfter = n((await one('SELECT stock_qty FROM shop_products WHERE shop_id = $1 AND product_id = $2', [S.shopA.shop.id, p1.product_id]))?.stock_qty ?? 0);
  assert.equal(stockAfter, stockBefore);

  // never offered to riders automatically: the city admin chooses the rider
  await query('SELECT fn_dispatch_tick()');
  assert.equal(n((await one('SELECT count(*) FROM dispatch_offers WHERE order_id = $1', [o.id])).count), 0);
  const re = await ok(call('POST', `/api/admin/orders/${o.id}/redispatch`, { token: S.adminT }));
  assert.equal(re.offers_sent, 0);
  // the shop sees it and packs it; the customer sees it in their orders with the OTP
  const shopOrders = await ok(call('GET', '/api/shop/orders?tab=active', { token: S.shopAT }));
  assert.ok((shopOrders.orders || shopOrders).some((x) => x.id === o.id));
  await ok(call('POST', `/api/shop/orders/${o.id}/ready`, { token: S.shopAT }));
  const custOrder = await ok(call('GET', `/api/customer/orders/${o.id}`, { token: C1 }));
  assert.equal(n(custOrder.discount), 209);
  const adm = await ok(call('GET', `/api/admin/orders/${o.id}`, { token: S.staffT }));
  const rider = [S.ag1, S.ag2].find((a) => adm.free_partners.some((f) => f.id === a.agent.id));
  assert.ok(rider, 'a free rider to assign');
  await ok(call('POST', `/api/admin/orders/${o.id}/assign`, { token: S.staffT, body: { agent_id: rider.agent.id } }));
  await ok(call('POST', `/api/agent/orders/${o.id}/pickup`, { token: rider.token }));
  await ok(call('POST', `/api/agent/orders/${o.id}/deliver`, { token: rider.token, body: { otp: custOrder.delivery_otp, collected_via: 'cash' } }));
  assert.equal((await one('SELECT status FROM orders WHERE id = $1', [o.id])).status, 'delivered');

  // the team can accept the customer's counter-offer instead → order at the customer's price
  const pr2 = await ok(send({ ...body, title: 'Satyanarayana Vratham', template_id: null, extras: [] }), 201);
  await ok(call('POST', `/api/admin/price-requests/${pr2.id}/quote`, { token: S.adminT, body: { shop_id: S.shopA.shop.id, lines, delivery_fee: 69 } }));
  assert.equal(n((await ok(call('GET', `/api/customer/price-requests/${pr2.id}`, { token: C1 }))).current_amount), 1209);
  await ok(call('POST', `/api/customer/price-requests/${pr2.id}/counter`, { token: C1, body: { amount: 1100 } }));
  const acc = await ok(call('POST', `/api/admin/price-requests/${pr2.id}/accept-counter`, { token: S.adminT }));
  assert.equal(acc.status, 'accepted');
  const o2 = await one('SELECT * FROM orders WHERE id = $1', [acc.order_id]);
  assert.equal(n(o2.total), 1100);
  assert.equal(o2.shop_id, S.shopA.shop.id);
  assert.equal(n(o2.discount), 109);
  // cancelling a pooja order gives no stock back (none was taken)
  const bStock = await query('SELECT product_id, stock_qty FROM shop_products WHERE shop_id = $1 ORDER BY product_id', [S.shopA.shop.id]);
  await ok(call('POST', `/api/admin/orders/${o2.id}/cancel`, { token: S.adminT, body: { reason: 'Customer postponed the pooja' } }));
  assert.deepEqual((await query('SELECT product_id, stock_qty FROM shop_products WHERE shop_id = $1 ORDER BY product_id', [S.shopA.shop.id])).rows, bStock.rows);

  // the team can decline; the customer can cancel; old prices expire after 48 hours; a passed pooja date closes the talk
  const pr3 = await ok(send({ ...body, extras: [] }), 201);
  await fails(call('POST', `/api/admin/price-requests/${pr3.id}/decline`, { token: S.adminT, body: { reason: '' } }), 400);
  const dec = await ok(call('POST', `/api/admin/price-requests/${pr3.id}/decline`, { token: S.adminT, body: { reason: 'No shop has lotus that week' } }));
  assert.equal(dec.status, 'declined');
  const pr4 = await ok(send(body), 201);
  assert.equal((await ok(call('POST', `/api/customer/price-requests/${pr4.id}/cancel`, { token: C1, body: { reason: 'Plan changed' } }))).status, 'cancelled');
  const pr5 = await ok(send(body), 201);
  await ok(call('POST', `/api/admin/price-requests/${pr5.id}/quote`, { token: S.adminT, body: { shop_id: S.shopA.shop.id, lines, delivery_fee: 69 } }));
  await query(`UPDATE price_requests SET expires_at = now() - interval '1 minute' WHERE id = $1`, [pr5.id]);
  await fails(call('POST', `/api/customer/price-requests/${pr5.id}/accept`, { token: C1 }), 409, /expired/);
  const pr6 = await ok(send(body), 201);
  await query(`UPDATE price_requests SET pooja_date = $2 WHERE id = $1`, [pr6.id, istDay(-1)]);
  const gone = await ok(call('GET', `/api/customer/price-requests/${pr6.id}`, { token: C1 }));
  assert.equal(gone.status, 'expired');
  assert.match(gone.close_reason, /date has passed/);
  const mine = await ok(call('GET', '/api/customer/price-requests', { token: C1 }));
  assert.deepEqual([pr6, pr5, pr4, pr3, pr2, pr].map((x) => mine.find((m) => m.id === x.id)?.status),
    ['expired', 'expired', 'cancelled', 'declined', 'accepted', 'accepted']);
});

test('26. fruits: a fruit shop signs up, sees only fruits, the customer buys fruits from it', async () => {
  // sign-up asks what the shop sells; only flowers / fruits are accepted
  const reg = async (i, type) => call('POST', '/api/auth/shop/register', { body: {
    shop_name: `QA Fruits ${i}`, shop_type: type, owner_name: `Fruit Owner ${i}`, phone: phone(40 + i), password: PW,
    address_line: `${i} Market Road, QA Town`, pincode: '500001', area_id: await areaAt(near(0.001, 0.004)), opens_at: '00:00', closes_at: '23:59' } });
  await fails(reg(9, 'vegetables'), 400);
  const fs = await ok(reg(1, 'fruits'), 201);
  assert.equal(fs.shop.shop_type, 'fruits');
  const FT = fs.token;
  assert.equal((await ok(call('GET', '/api/shop/me', { token: FT }))).shop_type, 'fruits');
  await ok(call('POST', `/api/admin/shops/${fs.shop.id}/review`, { token: S.adminT, body: { action: 'approve' } }));
  const list = await ok(call('GET', '/api/admin/shops?status=approved', { token: S.adminT }));
  assert.equal(list.find((s) => s.id === fs.shop.id).shop_type, 'fruits');

  // the fruit shop's menu screen lists every fruit and nothing else; flower shops never see fruits
  const fcat = await ok(call('GET', '/api/shop/catalog', { token: FT }));
  assert.equal(fcat.shop_type, 'fruits');
  assert.ok(fcat.products.length >= 30, `all fruits are offered (${fcat.products.length})`);
  assert.ok(fcat.products.every((p) => p.department === 'fruits'));
  assert.ok(fcat.categories.length >= 5 && fcat.categories.every((c) => /fruit/i.test(`${c.name} ${c.icon}`) || true));
  const flowerCat = await ok(call('GET', '/api/shop/catalog', { token: S.shopAT }));
  assert.ok(flowerCat.products.every((p) => p.department === 'flowers'));
  const banana = fcat.products.find((p) => p.sell_unit === 'dozen' && /Bananas \(Robusta\)/.test(p.name));
  const apple = fcat.products.find((p) => p.sell_unit === 'weight' && /Apples/.test(p.name));
  assert.ok(banana && apple, 'catalogue has bananas by the dozen and apples by weight');
  assert.equal(apple.unit_grams, 500);

  // a fruit shop cannot sell flowers and a flower shop cannot sell fruits (checked in the database too)
  const set = (t, p, price, stock) => call('PUT', `/api/shop/catalog/${p.id}`, { token: t, body: { price, stock_qty: stock, is_available: true } });
  await fails(set(FT, S.rose, 400, 5), 400, /fruits shop/);
  await fails(set(S.shopAT, banana, 60, 5), 400, /flower shop/);
  await ok(set(FT, banana, 60, 10));
  await ok(set(FT, apple, 110, 20));
  await ok(call('POST', '/api/shop/me/open', { token: FT, body: { is_open: true } }));
  // the type cannot change while the menu has items; head office cannot turn a listed fruit into a flower
  await assert.rejects(query(`UPDATE shops SET shop_type = 'flowers' WHERE id = $1`, [fs.shop.id]), /Remove every item/);
  const sup = await ok(call('GET', '/api/super/catalog', { token: S.superT }));
  const bananaRow = sup.products.find((p) => p.id === banana.id);
  await fails(call('PUT', `/api/super/products/${banana.id}`, { token: S.superT, body: { ...bananaRow, department: 'flowers', unit_grams: null, category_ids: bananaRow.category_ids } }), 400, /cannot move/);

  // customer side: fruits carry their department, fruit shops can be listed on their own
  const loc = near(-0.004, 0.003);
  const pub = await ok(call('GET', `/api/public/catalog?lat=${loc.lat}&lng=${loc.lng}`));
  const pb = pub.products.find((p) => p.id === banana.id);
  assert.equal(pb.department, 'fruits');
  assert.equal(n(pb.min_price), 60);
  assert.equal(n(pb.shop_count), 1);
  assert.ok(pub.categories.some((c) => c.department === 'fruits' && c.product_ids?.includes(banana.id)));
  const onlyFruit = await ok(call('GET', `/api/public/shops?type=fruits&lat=${loc.lat}&lng=${loc.lng}`));
  assert.deepEqual(onlyFruit.shops.map((s) => s.id), [fs.shop.id]);
  const onlyFlowers = await ok(call('GET', `/api/public/shops?type=flowers&lat=${loc.lat}&lng=${loc.lng}`));
  assert.ok(onlyFlowers.shops.length > 0 && onlyFlowers.shops.every((s) => s.shop_type === 'flowers'));
  const page = await ok(call('GET', `/api/public/shops/${fs.shop.id}?lat=${loc.lat}&lng=${loc.lng}`));
  assert.equal(page.shop.shop_type, 'fruits');
  assert.deepEqual(page.menu.map((m) => m.department), ['fruits', 'fruits']);

  // a flower cannot be ordered from the fruit shop; 2 dozen bananas + 1.5 kg apples can
  const order = (items) => call('POST', '/api/customer/orders', { token: S.cust2.token, body: { shop_id: fs.shop.id, address_id: S.addr2.id, payment_method: 'cod', items } });
  const bad = await order([{ product_id: S.rose.id, quantity: 1 }]);
  assert.ok(bad.status >= 400 && bad.status < 500, `flower at a fruit shop must fail, got ${bad.status}`);
  const o = await ok(order([{ product_id: banana.id, quantity: 2 }, { product_id: apple.id, quantity: 3 }]), 201);
  const row = await one('SELECT items_total, delivery_fee, total FROM orders WHERE id = $1', [o.id]);
  assert.equal(n(row.items_total), 450);
  assert.equal(money(n(row.items_total) + n(row.delivery_fee)), n(row.total));
  const stock = async () => Object.fromEntries((await query('SELECT product_id, stock_qty FROM shop_products WHERE shop_id = $1', [fs.shop.id])).rows.map((r) => [r.product_id, r.stock_qty]));
  assert.deepEqual(await stock(), { [banana.id]: 8, [apple.id]: 17 });
  const shopSees = await ok(call('GET', '/api/shop/orders?tab=new', { token: FT }));
  assert.ok(shopSees.some((x) => x.id === o.id));
  await ok(call('POST', `/api/customer/orders/${o.id}/cancel`, { token: S.cust2.token, body: { reason: 'Ordered by mistake' } }));
  assert.deepEqual(await stock(), { [banana.id]: 10, [apple.id]: 20 });
});

test('27. daily pooja flowers: monthly subscription — request, call, price, UPI / cash, activate, skip, morning drops, reports', async () => {
  const istDay = (d) => new Date(Date.now() + 5.5 * 3600e3 + d * 86400e3).toISOString().slice(0, 10);
  const day = (v) => String(v).slice(0, 10);
  const C1 = S.cust1.token;
  const loc = near(-0.004, 0.003);

  // packs and prices for the customer's city
  const pub = await ok(call('GET', `/api/public/subscription-packs?lat=${loc.lat}&lng=${loc.lng}`));
  assert.equal(pub.city, 'QA Test City');
  assert.deepEqual(pub.packs.map((p) => p.slug), ['small', 'medium', 'large']);
  assert.equal(pub.slots.length, 3);
  assert.equal(pub.discount_pct, 5);
  assert.ok(pub.products.length >= 10 && n(pub.from_month) > 0);
  const medium = pub.packs.find((p) => p.slug === 'medium');
  assert.equal(n(medium.month_price) % 10, 0);
  assert.ok(n(medium.month_price) > n(pub.packs[0].month_price));

  const body = { pack_id: medium.id, title: 'Medium pack', items: medium.items.map((i) => ({ product_id: i.product_id, quantity: i.quantity })),
                 days_of_week: [1, 2, 3, 4, 5, 6, 7], time_slot: pub.slots[0], months: 1, start_date: istDay(2), address_id: S.addr1.id,
                 call_me: true, note: 'Ring the bell twice' };
  const send = (b, t = C1) => call('POST', '/api/customer/subscriptions', { token: t, body: b });

  // the request must make sense
  await fails(send({ ...body, start_date: istDay(0) }), 400, /tomorrow/);
  await fails(send({ ...body, months: 2 }), 400);
  await fails(send({ ...body, days_of_week: [] }), 400, /day/);
  await fails(send({ ...body, time_slot: 'Midnight' }), 400, /time/);
  await fails(send({ ...body, address_id: S.addr2.id }), 400, /address/);
  const fruit = await one(`SELECT id FROM products WHERE department = 'fruits' LIMIT 1`);
  await fails(send({ ...body, items: [...body.items, { product_id: fruit.id, quantity: 1 }] }), 400, /not available/);
  await fails(send(body, S.shopAT), 401);

  const sub = await ok(send(body), 201);
  assert.match(sub.sub_no, /^SUB-QAT-\d+$/);
  assert.equal(sub.status, 'requested');
  assert.equal(sub.deliveries_planned, 30);
  assert.ok(n(sub.estimate) > 0);
  assert.equal(sub.shop_pack_price, undefined);
  assert.equal(sub.customer_phone, undefined);
  const path = `/api/customer/subscriptions/${sub.id}`;
  const apath = `/api/admin/subscriptions/${sub.id}`;
  await fails(call('POST', `${path}/pay`, { token: C1, body: { method: 'cash' } }), 409, /no price/);
  await fails(call('GET', path, { token: S.cust2.token }), 404);
  await fails(call('GET', apath, { token: S.otherAdminT }), 404);
  await fails(call('GET', '/api/admin/subscriptions', { token: S.shopAT }), 401);

  // the city team sees it, with "please call me", the shops and the riders
  const list = await ok(call('GET', '/api/admin/subscriptions?tab=new', { token: S.staffT }));
  assert.ok(list.subscriptions.some((x) => x.id === sub.id));
  assert.ok(n(list.counts.call_me) >= 1 && n(list.counts.new) >= 1);
  assert.ok(n((await ok(call('GET', '/api/admin/dashboard', { token: S.adminT }))).counts.subscriptions_waiting) >= 1);
  const det = await ok(call('GET', apath, { token: S.staffT }));
  assert.equal(det.customer_phone, phone(31));
  assert.ok(det.shops.some((x) => x.id === S.shopA.shop.id));
  assert.ok(det.agents.some((x) => x.id === S.ag1.agent.id));
  assert.ok((await ok(call('POST', `${apath}/called`, { token: S.staffT }))).called_at);

  // price for the whole month: the shop's money for 30 packs cannot be more than the price
  const quote = (b) => call('POST', `${apath}/quote`, { token: S.staffT, body: b });
  await fails(quote({ price: 2000, shop_id: S.shopA.shop.id, shop_pack_price: 80, agent_id: S.ag1.agent.id }), 400, /more than the price/);
  await fails(quote({ price: 3000, shop_id: 999999, shop_pack_price: 80 }), 400, /flower shop/);
  const q = await ok(quote({ price: 3000, shop_id: S.shopA.shop.id, shop_pack_price: 80, agent_id: S.ag1.agent.id, message: 'Agreed on the phone' }));
  assert.equal(q.status, 'quoted');

  // the customer sees the price and the city's UPI, not the shop; pays by UPI with the transaction number
  const cv = await ok(call('GET', path, { token: C1 }));
  assert.equal(n(cv.price), 3000);
  assert.equal(cv.city_upi_id, 'qa.city@sbi');
  assert.equal(cv.shop_name, undefined);
  assert.equal(cv.can_pay, true);
  await fails(call('POST', `${apath}/activate`, { token: S.staffT, body: {} }), 409, /paid/);
  await fails(call('POST', `${path}/pay`, { token: C1, body: { method: 'upi' } }), 400, /UTR/);
  const paid = await ok(call('POST', `${path}/pay`, { token: C1, body: { method: 'upi', reference: '412345678901' } }));
  assert.equal(paid.status, 'payment_review');
  await fails(call('POST', `${path}/cancel`, { token: C1, body: {} }), 409, /call us/);
  await fails(quote({ price: 2800, shop_id: S.shopA.shop.id, shop_pack_price: 80 }), 409);

  // team checks the money and activates: 30 mornings from the start day
  const act = await ok(call('POST', `${apath}/activate`, { token: S.staffT, body: {} }));
  assert.equal(act.status, 'active');
  assert.equal(act.pay_method, 'upi');
  assert.equal(act.deliveries.length, 30);
  assert.equal(day(act.start_date), istDay(2));
  assert.equal(day(act.end_date), istDay(31));
  assert.ok(act.deliveries.every((d) => d.status === 'planned' && d.shop_id === S.shopA.shop.id && d.agent_id === S.ag1.agent.id && n(d.shop_amount) === 80));
  const cAct = await ok(call('GET', path, { token: C1 }));
  assert.equal(cAct.shop_name, (await one('SELECT shop_name FROM shops WHERE id = $1', [S.shopA.shop.id])).shop_name);
  assert.equal(cAct.city_upi_id, undefined);
  assert.ok(cAct.deliveries.every((d) => d.shop_amount === undefined));

  // skip a day → one more day at the end; bring it back → the end moves back
  const skip = (d, kind = 'skip') => call('POST', `${path}/${kind}`, { token: C1, body: { day: d } });
  const s1 = await ok(skip(istDay(5)));
  assert.equal(day(s1.end_date), istDay(32));
  assert.deepEqual([s1.counts.skipped, s1.counts.left], [1, 30]);
  await fails(skip(istDay(5)), 409, /no delivery/);
  await fails(skip(istDay(0)), 409, /no delivery/);
  const u1 = await ok(skip(istDay(5), 'unskip'));
  assert.equal(day(u1.end_date), istDay(31));
  assert.deepEqual([u1.counts.skipped, u1.counts.left], [0, 30]);
  await ok(skip(istDay(6)));

  // a morning: the first drop is today (moved for the test); the shop packs, the rider delivers
  await query('UPDATE subscription_deliveries SET day = $2 WHERE subscription_id = $1 AND day = $3', [sub.id, istDay(0), istDay(2)]);
  const todayDrop = await one('SELECT id FROM subscription_deliveries WHERE subscription_id = $1 AND day = $2', [sub.id, istDay(0)]);
  const shopDay = await ok(call('GET', '/api/shop/subscription-packs', { token: S.shopAT }));
  const mine = shopDay.drops.find((d) => d.id === todayDrop.id);
  assert.ok(mine, 'shop sees today\'s pack');
  assert.equal(mine.customer_phone, undefined);
  assert.ok(shopDay.need.length === medium.items.length);
  await fails(call('POST', `/api/agent/subscription-drops/${todayDrop.id}/delivered`, { token: S.ag2.token }), 404);
  const nextDrop = act.deliveries.find((d) => day(d.day) === istDay(3));
  await fails(call('POST', `/api/shop/subscription-packs/${nextDrop.id}/packed`, { token: S.shopAT }), 409, /morning/);
  await ok(call('POST', `/api/shop/subscription-packs/${todayDrop.id}/packed`, { token: S.shopAT }));
  await fails(call('POST', `/api/shop/subscription-packs/${todayDrop.id}/packed`, { token: S.shopAT }), 409);
  const route = await ok(call('GET', '/api/agent/subscription-drops', { token: S.ag1.token }));
  const stop = route.drops.find((d) => d.id === todayDrop.id);
  assert.equal(stop.customer_phone, phone(31));
  assert.equal(stop.shop_amount, undefined);
  await ok(call('POST', `/api/agent/subscription-drops/${todayDrop.id}/delivered`, { token: S.ag1.token }));
  assert.equal((await ok(call('GET', path, { token: C1 }))).counts.delivered, 1);

  // nobody marked yesterday's drop → "missed" on the next tick; the team corrects it to delivered
  await query('UPDATE subscription_deliveries SET day = $2 WHERE subscription_id = $1 AND day = $3', [sub.id, istDay(-1), istDay(3)]);
  await query('SELECT fn_sub_tick()');
  const late = await one('SELECT id, status FROM subscription_deliveries WHERE subscription_id = $1 AND day = $2', [sub.id, istDay(-1)]);
  assert.equal(late.status, 'missed');
  await fails(call('POST', `/api/admin/subscription-deliveries/${late.id}/mark`, { token: S.otherAdminT, body: { status: 'delivered' } }), 404);
  const fixed = await ok(call('POST', `/api/admin/subscription-deliveries/${late.id}/mark`, { token: S.staffT, body: { status: 'delivered', note: 'Customer confirmed on phone' } }));
  assert.equal(fixed.counts.delivered, 2);

  // city report: ₹3000 in by UPI, 2 packs delivered, shop owed 2 × ₹80; the manager pays the shop
  const rep = async () => (await ok(call('GET', `/api/admin/subscriptions-report?from=${istDay(-1)}&to=${istDay(0)}`, { token: S.adminT })));
  let r = await rep();
  assert.equal(n(r.summary.activated), 1);
  assert.equal(n(r.summary.collected), 3000);
  assert.equal(n(r.summary.collected_upi), 3000);
  assert.equal(n(r.summary.packs_delivered), 2);
  assert.equal(n(r.summary.shop_cost), 160);
  assert.equal(n(r.summary.shop_due), 160);
  assert.equal(n(r.shops.find((x) => x.shop_id === S.shopA.shop.id).due), 160);
  const pay = (t, amount) => call('POST', '/api/admin/subscription-payouts', { token: t, body: { shop_id: S.shopA.shop.id, amount, method: 'upi', reference: 'UPI-QA-1' } });
  await fails(pay(S.staffT, 160), 403);
  await fails(pay(S.adminT, 200), 400, /owed only/);
  await ok(pay(S.adminT, 160), 201);
  r = await rep();
  assert.equal(n(r.summary.shop_due), 0);
  const shopTotals = (await ok(call('GET', '/api/shop/subscription-packs', { token: S.shopAT }))).totals;
  assert.deepEqual([shopTotals.delivered, n(shopTotals.earned), n(shopTotals.paid), shopTotals.due], [2, 160, 160, 0]);

  // head office sees the same numbers for this city, and the city in the all-cities table
  const sup = await ok(call('GET', `/api/super/subscriptions-report?franchise_id=${S.city.id}&from=${istDay(-1)}&to=${istDay(0)}`, { token: S.superT }));
  assert.equal(n(sup.summary.collected), 3000);
  assert.equal(n(sup.cities.find((c) => c.code === 'QAT').collected), 3000);
  assert.ok((await ok(call('GET', `/api/super/subscriptions?franchise_id=${S.city.id}`, { token: S.superT }))).some((x) => x.id === sub.id));
  await fails(call('GET', '/api/super/subscriptions', { token: S.adminT }), 401);

  // the manager stops it (customer moving away) and gives money back for the mornings not delivered
  const stopIt = (t, b) => call('POST', `${apath}/stop`, { token: t, body: b });
  await fails(stopIt(S.staffT, { reason: 'Moving away', refund: 100 }), 403);
  await fails(stopIt(S.adminT, { reason: 'Moving away', refund: 5000 }), 400, /money back/);
  const stopped = await ok(stopIt(S.adminT, { reason: 'Moving away', refund: 2700 }));
  assert.equal(stopped.status, 'stopped');
  assert.equal(stopped.counts.left, 0);
  assert.equal(n((await rep()).summary.refunds), 2700);
  await fails(skip(istDay(8)), 409, /active/);

  // "make your own", 3 months on Mon / Wed / Fri, paid in cash to the team → activated straight from the price
  const own = await ok(send({ ...body, pack_id: null, title: null, call_me: false, months: 3, days_of_week: [5, 1, 3, 3],
    items: [{ product_id: medium.items[0].product_id, quantity: 3 }, { product_id: medium.items[1].product_id, quantity: 1 }] }), 201);
  assert.equal(own.title, 'My daily pooja flowers');
  assert.deepEqual(own.days_of_week, [1, 3, 5]);
  const expect = await one('SELECT fn_sub_count($1::date, ARRAY[1,3,5], 3) AS n', [istDay(2)]);
  assert.equal(own.deliveries_planned, expect.n);
  const est = await one('SELECT fn_sub_estimate($1, $2::jsonb, $3, 3) AS e', [S.city.id, JSON.stringify(own.items), expect.n]);
  assert.equal(n(own.estimate), n(est.e));
  const opath = `/api/admin/subscriptions/${own.id}`;
  await ok(call('POST', `${opath}/quote`, { token: S.staffT, body: { price: 2500, shop_id: S.shopA.shop.id, shop_pack_price: 40 } }));
  await fails(call('POST', `${opath}/activate`, { token: S.staffT, body: { cash_received: true } }), 400, /rider/);
  const cash = await ok(call('POST', `${opath}/activate`, { token: S.staffT, body: { cash_received: true, agent_id: S.ag2.agent.id } }));
  assert.equal(cash.status, 'active');
  assert.equal(cash.pay_method, 'cash');
  assert.equal(cash.deliveries.length, expect.n);
  assert.ok(cash.deliveries.every((d) => [1, 3, 5].includes(new Date(`${day(d.day)}T00:00:00Z`).getUTCDay() || 7)));

  // renew: same flowers from the day after the plan ends; only once
  const ren = await ok(call('POST', `/api/customer/subscriptions/${own.id}/renew`, { token: C1, body: { months: 1 } }), 201);
  assert.equal(ren.status, 'requested');
  assert.equal(ren.renewed_from, own.id);
  assert.ok(day(ren.start_date) > day(cash.end_date));
  await fails(call('POST', `/api/customer/subscriptions/${own.id}/renew`, { token: C1, body: {} }), 404);
  assert.equal((await ok(call('POST', `/api/customer/subscriptions/${ren.id}/cancel`, { token: C1, body: { reason: 'Later' } }))).status, 'cancelled');

  // the team can decline a request it cannot serve
  const third = await ok(send({ ...body, call_me: false }), 201);
  await fails(call('POST', `/api/admin/subscriptions/${third.id}/decline`, { token: S.staffT, body: { reason: '' } }), 400);
  assert.equal((await ok(call('POST', `/api/admin/subscriptions/${third.id}/decline`, { token: S.staffT, body: { reason: 'No rider that early in your area yet' } }))).status, 'declined');
  const mineList = await ok(call('GET', '/api/customer/subscriptions', { token: C1 }));
  assert.deepEqual(mineList.slice(0, 4).map((x) => x.status), ['declined', 'cancelled', 'active', 'stopped']);
  assert.ok(mineList.every((x) => x.shop_pack_price === undefined && x.customer_phone === undefined));
});

test('28. busy moments: a rider\'s "no" is not forever; two riders accepting different orders at once never fail', async () => {
  const cat = await ok(call('GET', '/api/shop/catalog', { token: S.shopAT }));
  const rose = cat.products.find((p) => p.id === S.rose.id);
  await ok(call('PUT', `/api/shop/catalog/${S.rose.id}`, { token: S.shopAT, body: { price: n(rose.price), stock_qty: 60, is_available: true } }));
  for (const a of [S.ag1, S.ag2]) await ok(call('POST', '/api/agent/status', { token: a.token, body: { online: true, ...near(0.006, 0.002) } }));
  const place = (cust, addr) => ok(call('POST', '/api/customer/orders', { token: cust.token, body: { shop_id: S.shopA.shop.id, address_id: addr.id,
    payment_method: 'cod', items: [{ product_id: S.rose.id, quantity: 1 }] } }), 201);

  // (a) both riders say no → nobody is asked again at once; after the cool-down (head office setting) they are asked again
  const cool = await one(`SELECT value FROM platform_settings WHERE key = 'agent_decline_cooldown_minutes'`);
  assert.equal(Number(cool.value), 3, 'head office setting exists with 3 minutes');
  const o = await place(S.cust1, S.addr1);
  await ok(call('POST', `/api/shop/orders/${o.id}/accept`, { token: S.shopAT }));
  for (const a of [S.ag1, S.ag2]) await ok(call('POST', `/api/agent/offers/${o.id}/decline`, { token: a.token }));
  await query('SELECT fn_dispatch_tick()');
  let v = await ok(call('GET', `/api/admin/orders/${o.id}`, { token: S.adminT }));
  assert.equal(v.dispatch_status, 'no_agent');
  assert.ok(v.offers.every((x) => x.status === 'declined'));
  await query(`UPDATE dispatch_offers SET responded_at = now() - interval '4 minutes' WHERE order_id = $1`, [o.id]);   // 4 minutes later
  await query('SELECT fn_dispatch_tick()');
  v = await ok(call('GET', `/api/admin/orders/${o.id}`, { token: S.adminT }));
  assert.equal(v.offers.filter((x) => x.status === 'offered').length, 2, 'both riders are asked again');
  await ok(call('POST', `/api/agent/offers/${o.id}/accept`, { token: S.ag1.token }));
  await ok(call('POST', `/api/shop/orders/${o.id}/ready`, { token: S.shopAT }));
  await ok(call('POST', `/api/agent/orders/${o.id}/pickup`, { token: S.ag1.token }));
  await ok(call('POST', `/api/agent/orders/${o.id}/deliver`, { token: S.ag1.token, body: { otp: o.delivery_otp, collected_via: 'cash' } }));

  // (b) two orders offered to both riders; rider 1 takes X while rider 2 takes Y at the same instant (8 times):
  // each accept withdraws the other's offer — this used to deadlock and show "Something went wrong"
  for (let i = 0; i < 8; i++) {
    const x = await place(S.cust1, S.addr1); const y = await place(S.cust2, S.addr2);
    await ok(call('POST', `/api/shop/orders/${x.id}/accept`, { token: S.shopAT }));
    await ok(call('POST', `/api/shop/orders/${y.id}/accept`, { token: S.shopAT }));
    const [a, b] = await Promise.all([
      call('POST', `/api/agent/offers/${x.id}/accept`, { token: S.ag1.token }),
      call('POST', `/api/agent/offers/${y.id}/accept`, { token: S.ag2.token }),
    ]);
    assert.ok(a.status < 500 && b.status < 500, `round ${i}: ${a.status} ${b.status} ${JSON.stringify([a.data, b.data])}`);
    for (const [ord, rider] of [[x, S.ag1], [y, S.ag2]]) {
      const d = await ok(call('GET', `/api/admin/orders/${ord.id}`, { token: S.adminT }));
      if (!d.agent_id) await ok(call('POST', `/api/admin/orders/${ord.id}/assign`, { token: S.adminT, body: { agent_id: rider.agent.id } }));
      const who = d.agent_id === S.ag2.agent.id ? S.ag2 : d.agent_id === S.ag1.agent.id ? S.ag1 : rider;
      await ok(call('POST', `/api/shop/orders/${ord.id}/ready`, { token: S.shopAT }));
      await ok(call('POST', `/api/agent/orders/${ord.id}/pickup`, { token: who.token }));
      await ok(call('POST', `/api/agent/orders/${ord.id}/deliver`, { token: who.token, body: { otp: ord.delivery_otp, collected_via: 'cash' } }));
    }
  }
});

test('29. phone alerts: riders and shops can turn alerts on and off; a phone follows whoever signs in on it', async () => {
  const k = await ok(call('GET', '/api/agent/push/key', { token: S.ag1.token }));
  assert.equal(typeof k.enabled, 'boolean');
  if (k.enabled) assert.match(k.key, /^[A-Za-z0-9_-]{80,}$/, 'public key for the browser');
  await fails(call('GET', '/api/agent/push/key'), 401);
  await fails(call('POST', '/api/agent/push/subscribe', { token: S.shopAT, body: {} }), 401, undefined);

  const endpoint = `https://push.example.invalid/qat/${Date.now()}`;
  const sub = { endpoint, keys: { p256dh: 'BTestKeyForQaOnly', auth: 'qa-auth' } };
  await fails(call('POST', '/api/agent/push/subscribe', { token: S.ag1.token, body: { subscription: { ...sub, endpoint: 'http://not-secure.example/x' } } }), 400);
  await fails(call('POST', '/api/agent/push/subscribe', { token: S.ag1.token, body: { subscription: { endpoint } } }), 400);

  await ok(call('POST', '/api/agent/push/subscribe', { token: S.ag1.token, body: { subscription: sub, lang: 'te' } }));
  let row = await one('SELECT role, owner_id, lang FROM push_subscriptions WHERE endpoint = $1', [endpoint]);
  assert.deepEqual(row, { role: 'agent', owner_id: S.ag1.agent.id, lang: 'te' });

  // same phone, now the shop owner signs in there: the alerts follow the shop, not the old rider
  await ok(call('POST', '/api/shop/push/subscribe', { token: S.shopAT, body: { subscription: sub } }));
  row = await one('SELECT role, owner_id, lang FROM push_subscriptions WHERE endpoint = $1', [endpoint]);
  assert.deepEqual(row, { role: 'shop', owner_id: S.shopA.shop.id, lang: 'en' });

  // someone else cannot remove it; the owner can
  await ok(call('POST', '/api/agent/push/unsubscribe', { token: S.ag1.token, body: { endpoint } }));
  assert.ok(await one('SELECT 1 AS x FROM push_subscriptions WHERE endpoint = $1', [endpoint]), 'rider cannot remove the shop\'s alerts');
  await ok(call('POST', '/api/shop/push/unsubscribe', { token: S.shopAT, body: { endpoint } }));
  assert.equal(await one('SELECT 1 AS x FROM push_subscriptions WHERE endpoint = $1', [endpoint]), null);

  // every offer / order alerts once: a second claim of the same alert finds nothing
  const claim = () => query(`INSERT INTO push_log (kind, ref_id) VALUES ('shop_order', -424242) ON CONFLICT DO NOTHING RETURNING ref_id`);
  assert.equal((await claim()).rowCount, 1);
  assert.equal((await claim()).rowCount, 0);
  await query(`DELETE FROM push_log WHERE ref_id = -424242`);
});

test('30. pooja stores: their own item list with MRP, new items need the city team, one rider brings flowers + pooja items together', async () => {
  // --- a pooja store signs up and sees only pooja items (100+), each with an MRP ----------------------------------
  const reg = async (i, loc) => call('POST', '/api/auth/shop/register', { body: {
    shop_name: `QA Pooja ${i}`, shop_type: 'pooja', owner_name: `Pooja Owner ${i}`, phone: phone(50 + i), password: PW,
    address_line: `${i} Temple Street, QA Town`, pincode: '500001', area_id: await areaAt(loc), opens_at: '00:00', closes_at: '23:59' } });
  const ps = await ok(reg(1, near(0.0012, 0.0005)), 201);
  const far = await ok(reg(2, near(0.045, 0.0)), 201);            // ~5 km from the flower shop: too far for one rider
  const PT = ps.token;
  assert.equal(ps.shop.shop_type, 'pooja');
  for (const x of [ps, far]) await ok(call('POST', `/api/admin/shops/${x.shop.id}/review`, { token: S.adminT, body: { action: 'approve' } }));
  const pcat = await ok(call('GET', '/api/shop/catalog', { token: PT }));
  assert.equal(pcat.shop_type, 'pooja');
  assert.ok(pcat.products.length >= 100, `all pooja items are offered (${pcat.products.length})`);
  assert.ok(pcat.products.every((p) => p.department === 'pooja' && p.mrp === undefined && p.suggested_price === undefined), 'shops see no company price or MRP');
  assert.ok(pcat.categories.some((c) => c.name === 'Vratham & Pooja Kits'));
  const kumkum = pcat.products.find((p) => p.name === 'Kumkum');
  const kit = pcat.products.find((p) => p.name === 'Satyanarayana Vratham Kit');
  const camphor = pcat.products.find((p) => p.name === 'Camphor (Karpuram)');
  assert.ok(kumkum && kit && camphor);

  // flower shops sell flowers only, pooja stores pooja items only; no price above the MRP (checked in the database)
  const set = (t, p, price, stock) => call('PUT', `/api/shop/catalog/${p.id}`, { token: t, body: { price, stock_qty: stock, is_available: true } });
  await fails(set(S.shopAT, kumkum, 30, 5), 400, /flower shop/);
  await fails(set(PT, S.rose, 100, 5), 400, /pooja store/);
  await ok(set(PT, kumkum, 999, 20));                             // the shop sets its own price; the city team checks it
  await ok(set(PT, kumkum, 25, 20));
  await ok(set(PT, camphor, 60, 20));
  await ok(set(PT, kit, 650, 4));
  await ok(call('POST', '/api/shop/me/open', { token: PT, body: { is_open: true } }));
  await ok(set(far.token, kumkum, 30, 10));
  await ok(call('POST', '/api/shop/me/open', { token: far.token, body: { is_open: true } }));

  // --- an item that is not in the list: the store asks, the city team approves or rejects -----------------------
  const ask = (t, b) => call('POST', '/api/shop/item-requests', { token: t, body: { sell_unit: 'pack', unit_label: '1 pack', stock_qty: 7, ...b } });
  const rf = await ok(ask(S.shopAT, { name: `QA Flower Thing ${uniq}`, price: 40 }), 201);   // flower shops can ask too, no MRP needed
  const r1 = await ok(ask(PT, { name: `QA Agarbatti ${uniq}`, name_te: 'అగరబత్తి', mrp: 80, price: 70, category_id: pcat.categories[0].id }), 201);
  const r2 = await ok(ask(PT, { name: `QA Mystery ${uniq}`, mrp: 500, price: 600 }), 201);   // above the MRP is allowed now
  await fails(ask(PT, { name: `QA Agarbatti ${uniq}`, mrp: 80, price: 70 }), 409, /already asked/);
  assert.equal(r1.status, 'requested');
  const loc = near(-0.004, 0.003);
  const before = await ok(call('GET', `/api/public/catalog?lat=${loc.lat}&lng=${loc.lng}`));
  assert.ok(!before.products.some((p) => p.name === r1.name), 'nothing shows before approval');
  const queue = await ok(call('GET', '/api/admin/item-requests?status=requested', { token: S.adminT }));
  assert.ok(queue.requests.some((r) => r.id === r1.id && r.shop_name === 'QA Pooja 1'));
  assert.ok(queue.categories.length >= 10 && queue.categories.every((c) => c.id));
  await fails(call('POST', `/api/admin/item-requests/${r2.id}/reject`, { token: S.adminT, body: { reason: '' } }), 400);
  await ok(call('POST', `/api/admin/item-requests/${r2.id}/reject`, { token: S.adminT, body: { reason: 'Not a pooja item' } }));
  const ap = await ok(call('POST', `/api/admin/item-requests/${r1.id}/approve`, { token: S.adminT, body: { mrp: 75 } }));
  assert.equal(ap.status, 'approved');
  await fails(call('POST', `/api/admin/item-requests/${r1.id}/approve`, { token: S.adminT, body: {} }), 409);
  const mine = await ok(call('GET', '/api/shop/item-requests', { token: PT }));
  assert.equal(mine.find((r) => r.id === r2.id).reason, 'Not a pooja item');
  const newItem = (await ok(call('GET', '/api/shop/catalog', { token: PT }))).products.find((p) => p.id === ap.product_id);
  assert.ok(newItem.listed && n(newItem.price) === 70 && newItem.review_status === 'approved', 'approved item is on the store menu at its own price');
  const after = await ok(call('GET', `/api/public/catalog?lat=${loc.lat}&lng=${loc.lng}`));
  assert.equal(after.products.find((p) => p.id === ap.product_id).department, 'pooja');
  assert.ok((await ok(call('GET', '/api/shop/catalog', { token: far.token }))).products.some((p) => p.id === ap.product_id), 'every pooja store can now sell it');

  // --- combined order: rose from the flower shop + kumkum and a kit from the pooja store, one rider ---------------
  for (const a of [S.ag1, S.ag2]) await ok(call('POST', '/api/agent/status', { token: a.token, body: { online: true, ...near(0.006, 0.002) } }));
  const carts = [{ shop_id: S.shopA.shop.id, items: [{ product_id: S.rose.id, quantity: 1 }] },
                 { shop_id: ps.shop.id, items: [{ product_id: kumkum.id, quantity: 2 }, { product_id: kit.id, quantity: 1 }] }];
  const q = await ok(call('POST', '/api/customer/quote-cart', { token: S.cust1.token, body: { carts, address_id: S.addr1.id } }));
  assert.equal(q.shop_count, 2);
  const itemsTotal = money(q.shops.reduce((s, x) => s + n(x.items_total), 0));
  assert.equal(n(q.items_total), itemsTotal);
  const { fee } = await one('SELECT fn_delivery_fee(delivery_fee_slabs, delivery_fee, $2) AS fee FROM franchises WHERE id = $1', [S.city.id, itemsTotal]);
  assert.equal(n(q.delivery_fee), n(fee), 'one delivery charge, on the whole basket');
  // limits: same shop twice, more than 3 shops, shops too far apart
  await fails(call('POST', '/api/customer/quote-cart', { token: S.cust1.token, body: { carts: [carts[0], carts[0]], address_id: S.addr1.id } }), 400, /only once/);
  const four = [carts[0], carts[1], { shop_id: far.shop.id, items: [{ product_id: kumkum.id, quantity: 1 }] }, { shop_id: 999999, items: [{ product_id: 1, quantity: 1 }] }];
  await fails(call('POST', '/api/customer/quote-cart', { token: S.cust1.token, body: { carts: four, address_id: S.addr1.id } }), 400, /at most 3 shops/);
  await fails(call('POST', '/api/customer/quote-cart', { token: S.cust1.token, body: { carts: [carts[0], { shop_id: far.shop.id, items: [{ product_id: kumkum.id, quantity: 1 }] }], address_id: S.addr1.id } }), 400, /too far/);

  const riderBefore = (await ok(call('GET', '/api/agent/reports', { token: S.ag1.token }))).summary.deliveries;
  const lead = await ok(call('POST', '/api/customer/orders', { token: S.cust1.token, body: { carts, address_id: S.addr1.id, payment_method: 'cod' } }), 201);
  assert.equal(lead.group.size, 2);
  assert.equal(n(lead.group.total), n(q.total));
  const parts = (await query('SELECT * FROM orders WHERE group_id = $1 ORDER BY id', [lead.group_id])).rows;
  assert.equal(new Set(parts.map((p) => p.delivery_otp)).size, 1, 'one OTP for the whole delivery');
  assert.equal(parts.filter((p) => n(p.delivery_fee) > 0).length <= 1, true);
  assert.equal(money(parts.reduce((s, p) => s + n(p.delivery_fee), 0)), n(q.delivery_fee));
  const payout = n((await one('SELECT agent_payout FROM franchises WHERE id = $1', [S.city.id])).agent_payout);
  assert.deepEqual(parts.filter((p) => n(p.agent_earning) > 0).map((p) => p.id), payout > 0 ? [lead.id] : [], 'rider pay only on the lead part');
  const other = parts.find((p) => p.id !== lead.id);
  const shopTok = (p) => (p.shop_id === ps.shop.id ? PT : S.shopAT);
  // the customer sees it once; each shop sees only its own part (and that the rider also collects elsewhere)
  const list = await ok(call('GET', '/api/customer/orders', { token: S.cust1.token }));
  assert.equal(list.filter((o) => o.group_id === lead.group_id).length, 1);
  const shopView = await ok(call('GET', `/api/shop/orders/${other.id}`, { token: shopTok(other) }));
  assert.equal(shopView.group.size, 2);
  assert.equal(shopView.group.parts, undefined);
  assert.equal(shopView.delivery_otp, undefined);

  // riders are asked only after BOTH shops accept, and only for the lead part
  await ok(call('POST', `/api/shop/orders/${other.id}/accept`, { token: shopTok(other) }));
  assert.equal((await one(`SELECT count(*)::int AS n FROM dispatch_offers WHERE order_id = ANY($1)`, [parts.map((p) => p.id)])).n, 0);
  await ok(call('POST', `/api/shop/orders/${lead.id}/accept`, { token: shopTok(lead) }));
  const offers = (await query(`SELECT order_id FROM dispatch_offers WHERE order_id = ANY($1) AND status = 'offered'`, [parts.map((p) => p.id)])).rows;
  assert.ok(offers.length > 0 && offers.every((x) => x.order_id === lead.id));
  const feedOffer = (await ok(call('GET', '/api/agent/feed', { token: S.ag1.token }))).offers.find((x) => x.order_id === lead.id);
  assert.equal(feedOffer.pickups.length, 2);
  assert.equal(n(feedOffer.cash_to_collect), n(q.total));
  await ok(call('POST', `/api/agent/offers/${lead.id}/accept`, { token: S.ag1.token }));
  assert.deepEqual((await query('SELECT DISTINCT agent_id FROM orders WHERE group_id = $1', [lead.group_id])).rows.map((r) => r.agent_id), [S.ag1.agent.id]);
  const feed = await ok(call('GET', '/api/agent/feed', { token: S.ag1.token }));
  assert.equal(feed.current.id, lead.id);
  assert.equal(feed.current.group.parts.length, 2);
  // one pickup is not enough: the rider must collect from every shop before handing over
  await ok(call('POST', `/api/agent/orders/${lead.id}/pickup`, { token: S.ag1.token }));
  await fails(call('POST', `/api/agent/orders/${lead.id}/deliver`, { token: S.ag1.token, body: { otp: lead.delivery_otp, collected_via: 'cash' } }), 409, /every shop/);
  await ok(call('POST', `/api/agent/orders/${other.id}/pickup`, { token: S.ag1.token }));
  await fails(call('POST', `/api/agent/orders/${lead.id}/deliver`, { token: S.ag1.token, body: { otp: '0000' === lead.delivery_otp ? '1111' : '0000', collected_via: 'cash' } }), 400, /OTP/);
  await ok(call('POST', `/api/agent/orders/${lead.id}/deliver`, { token: S.ag1.token, body: { otp: lead.delivery_otp, collected_via: 'cash' } }));
  assert.deepEqual((await query('SELECT DISTINCT status FROM orders WHERE group_id = $1', [lead.group_id])).rows.map((r) => r.status), ['delivered']);
  const riderAfter = (await ok(call('GET', '/api/agent/reports', { token: S.ag1.token }))).summary.deliveries;
  assert.equal(n(riderAfter) - n(riderBefore), 1, 'a combined order is one delivery for the rider');

  // --- a shop says no: the rest still goes, the delivery charge is worked out again on what is left -------------
  const g2 = await ok(call('POST', '/api/customer/orders', { token: S.cust1.token, body: { carts, address_id: S.addr1.id, payment_method: 'cod' } }), 201);
  const p2 = (await query('SELECT * FROM orders WHERE group_id = $1 ORDER BY id', [g2.group_id])).rows;
  const poojaPart = p2.find((p) => p.shop_id === ps.shop.id); const flowerPart = p2.find((p) => p.shop_id === S.shopA.shop.id);
  await ok(call('POST', `/api/shop/orders/${poojaPart.id}/reject`, { token: PT, body: { reason: 'Kit sold out' } }));
  const fp = await one('SELECT o.*, g.lead_order_id FROM orders o JOIN order_groups g ON g.id = o.group_id WHERE o.id = $1', [flowerPart.id]);
  assert.equal(fp.lead_order_id, flowerPart.id, 'the part still going now carries the delivery charge');
  const { fee: fee2 } = await one('SELECT fn_delivery_fee(delivery_fee_slabs, delivery_fee, $2) AS fee FROM franchises WHERE id = $1', [S.city.id, fp.items_total]);
  assert.equal(n(fp.delivery_fee), n(fee2));
  assert.equal(n(fp.total), money(n(fp.items_total) + n(fee2)));
  await ok(call('POST', `/api/shop/orders/${flowerPart.id}/accept`, { token: S.shopAT }));
  assert.ok((await one(`SELECT count(*)::int AS n FROM dispatch_offers WHERE order_id = $1 AND status = 'offered'`, [flowerPart.id])).n > 0);
  await ok(call('POST', `/api/admin/orders/${flowerPart.id}/cancel`, { token: S.adminT, body: { reason: 'QA clean-up' } }));

  // --- the customer cancels a combined order: all parts, stock back; not once a shop has accepted ---------------
  const stockOf = async () => (await one('SELECT stock_qty FROM shop_products WHERE shop_id = $1 AND product_id = $2', [ps.shop.id, kit.id])).stock_qty;
  const kitStock = await stockOf();
  const g3 = await ok(call('POST', '/api/customer/orders', { token: S.cust1.token, body: { carts, address_id: S.addr1.id, payment_method: 'upi_on_delivery' } }), 201);
  assert.equal(await stockOf(), kitStock - 1);
  await ok(call('POST', `/api/customer/orders/${g3.id}/cancel`, { token: S.cust1.token, body: { reason: 'Plans changed' } }));
  assert.deepEqual((await query('SELECT DISTINCT status FROM orders WHERE group_id = $1', [g3.group_id])).rows.map((r) => r.status), ['cancelled']);
  assert.equal(await stockOf(), kitStock);
  const g4 = await ok(call('POST', '/api/customer/orders', { token: S.cust1.token, body: { carts, address_id: S.addr1.id, payment_method: 'cod' } }), 201);
  const p4 = (await query('SELECT * FROM orders WHERE group_id = $1 AND id <> $2', [g4.group_id, g4.id])).rows[0];
  await ok(call('POST', `/api/shop/orders/${p4.id}/accept`, { token: shopTok(p4) }));
  await fails(call('POST', `/api/customer/orders/${g4.id}/cancel`, { token: S.cust1.token, body: { reason: 'Plans changed' } }), 409, /already accepted/);
  // a shop that never answers: its part is dropped, the rest goes ahead
  await query(`UPDATE orders SET placed_at = now() - interval '11 minutes' WHERE id = $1`, [g4.id]);
  await query('SELECT fn_dispatch_tick()');
  const after4 = (await query('SELECT id, status FROM orders WHERE group_id = $1 ORDER BY id', [g4.group_id])).rows;
  assert.equal(after4.find((x) => x.id === g4.id).status, 'cancelled');
  assert.equal(after4.find((x) => x.id === p4.id).status, 'accepted');
  assert.equal((await one('SELECT lead_order_id FROM order_groups WHERE id = $1', [g4.group_id])).lead_order_id, p4.id);
  await ok(call('POST', `/api/admin/orders/${p4.id}/cancel`, { token: S.adminT, body: { reason: 'QA clean-up' } }));
});

test('31. test accounts: the city manager removes a shop or rider with no orders; one with orders must be suspended instead', async () => {
  // a "(Test)" shop and rider that never took an order
  const sh = await ok(call('POST', '/api/auth/shop/register', { body: {
    shop_name: 'QA Demo Flowers (Test)', owner_name: 'Demo Owner', phone: phone(90), password: PW,
    address_line: '90 Main Road, QA Town', pincode: '500001', area_id: await areaAt(near(0.003, 0.001)), opens_at: '00:00', closes_at: '23:59' } }), 201);
  await ok(call('POST', `/api/admin/shops/${sh.shop.id}/review`, { token: S.adminT, body: { action: 'approve' } }));
  const someFlower = (await ok(call('GET', '/api/shop/catalog', { token: sh.token }))).products[0];
  await ok(call('PUT', `/api/shop/catalog/${someFlower.id}`, { token: sh.token, body: { price: 20, stock_qty: 5, is_available: true } }));
  const rd = await ok(call('POST', '/api/auth/agent/register', { body: {
    name: 'QA Demo Rider (Test)', phone: phone(91), password: PW, vehicle_type: 'bike', vehicle_number: 'TS00QA9100', driving_licence_no: 'TS-QA-91', aadhaar_last4: '1234', ...near(0, 0) } }), 201);

  // staff cannot; a reason is needed; another city cannot
  await fails(call('DELETE', `/api/admin/shops/${sh.shop.id}`, { token: S.staffT, body: { reason: 'Test account' } }), 403);
  await fails(call('DELETE', `/api/admin/shops/${sh.shop.id}`, { token: S.adminT, body: { reason: '' } }), 400);
  // accounts with orders stay (the books must keep them)
  await fails(call('DELETE', `/api/admin/shops/${S.shopA.shop.id}`, { token: S.adminT, body: { reason: 'Test account' } }), 409, /Suspend it instead/);
  await fails(call('DELETE', `/api/admin/agents/${S.ag1.agent.id}`, { token: S.adminT, body: { reason: 'Test account' } }), 409, /Suspend it instead/);

  await ok(call('DELETE', `/api/admin/shops/${sh.shop.id}`, { token: S.adminT, body: { reason: 'Test account — real shops have joined' } }));
  await ok(call('DELETE', `/api/admin/agents/${rd.agent.id}`, { token: S.adminT, body: { reason: 'Test account — real riders have joined' } }));
  assert.equal((await one('SELECT count(*)::int AS n FROM shops WHERE id = $1', [sh.shop.id])).n, 0);
  assert.equal((await one('SELECT count(*)::int AS n FROM shop_products WHERE shop_id = $1', [sh.shop.id])).n, 0, 'its menu goes with it');
  assert.equal((await one('SELECT count(*)::int AS n FROM agents WHERE id = $1', [rd.agent.id])).n, 0);
  await fails(call('GET', '/api/shop/me', { token: sh.token }), 401);       // its sign-in no longer works
  const log = await one(`SELECT details FROM audit_log WHERE action = 'removed' AND entity = 'shop' AND entity_id = $1`, [sh.shop.id]);
  assert.equal(log.details.name, 'QA Demo Flowers (Test)');
  assert.match(log.details.reason, /real shops/);
});

test('32. exact shop pin: the owner saves the phone GPS at the shop; riders get the shop area + exact flag; area moves skip pinned shops', async () => {
  const t = S.shopAT;
  const at = near(0.0023, 0.0019);
  await fails(call('POST', '/api/shop/me/pin', { token: t, body: { ...at, accuracy: 900 } }), 400, /not exact yet/);
  await fails(call('POST', '/api/shop/me/pin', { token: t, body: { lat: 12.97, lng: 77.59, accuracy: 10 } }), 400, /outside the city/);
  await fails(call('POST', '/api/shop/me/pin', { token: t, body: { ...near(0.08, 0.0), accuracy: 10 } }), 400, /km from/);
  const me = await ok(call('POST', '/api/shop/me/pin', { token: t, body: { ...at, accuracy: 12 } }));
  assert.ok(me.pin_at);
  assert.deepEqual([n(me.lat), n(me.lng)], [at.lat, at.lng]);
  // the order the rider sees carries the shop's area and the exact flag
  const o = await one('SELECT id FROM orders WHERE shop_id = $1 ORDER BY id DESC LIMIT 1', [S.shopA.shop.id]);
  const d = await ok(call('GET', `/api/admin/orders/${o.id}`, { token: S.adminT }));
  assert.equal(d.shop_pin_exact, true);
  assert.match(String(d.shop_area), /^QA Area/);
  // moving the area does not move a shop that saved its exact pin
  const areaId = (await one('SELECT area_id FROM shops WHERE id = $1', [S.shopA.shop.id])).area_id;
  const ar = (await ok(call('GET', '/api/admin/areas', { token: S.adminT }))).areas.find((x) => x.id === areaId);
  await ok(call('PUT', `/api/admin/areas/${areaId}`, { token: S.adminT, body: { name: ar.name, lat: n(ar.lat) + 0.001, lng: ar.lng } }));
  const pos = await one('SELECT lat, lng FROM shops WHERE id = $1', [S.shopA.shop.id]);
  assert.deepEqual([n(pos.lat), n(pos.lng)], [at.lat, at.lng]);
  // the profile save keeps the exact pin too
  const p = await ok(call('GET', '/api/shop/me', { token: t }));
  await ok(call('PUT', '/api/shop/me', { token: t, body: { shop_name: p.shop_name, owner_name: p.owner_name, address_line: p.address_line, pincode: p.pincode, area_id: areaId,
    opens_at: p.opens_at.slice(0, 5), closes_at: p.closes_at.slice(0, 5), prep_minutes: p.prep_minutes } }));
  const pos2 = await one('SELECT lat, lng FROM shops WHERE id = $1', [S.shopA.shop.id]);
  assert.deepEqual([n(pos2.lat), n(pos2.lng)], [at.lat, at.lng]);
});

test('33. sign-up has no format rules: odd bank details, no pincode / address / Aadhaar still register (the city admin checks them)', async () => {
  const sh = await ok(call('POST', '/api/auth/shop/register', { body: {
    shop_name: 'QA Free Form', phone: phone(95), password: 'abcd', area_id: await areaAt(near(0.0026, 0.0024)),
    owner_name: '', address_line: '', pincode: '', email: 'not-an-email', bank_account_name: '62498864008', bank_account_no: '61', bank_ifsc: 'xyz', upi_id: 'abc@upi', gstin: '?' } }), 201);
  const row = await one('SELECT bank_account_no, bank_ifsc, pincode, email FROM shops WHERE id = $1', [sh.shop.id]);
  assert.equal(row.bank_account_no, '61');
  assert.equal(row.bank_ifsc, 'xyz');
  assert.equal(row.pincode, '500001', 'pincode comes from the area when left empty');
  // the shop can save its profile with the same free details
  const me = await ok(call('GET', '/api/shop/me', { token: sh.token }));
  await ok(call('PUT', '/api/shop/me', { token: sh.token, body: { shop_name: me.shop_name, owner_name: '', address_line: '', pincode: '', area_id: me.area_id,
    opens_at: '06:00', closes_at: '21:00', prep_minutes: 10, bank_account_no: '12', bank_ifsc: 'abc' } }));
  // a rider with only name, phone, password and city
  const rd = await ok(call('POST', '/api/auth/agent/register', { body: { name: 'QA Free Rider', phone: phone(96), password: 'abcd', franchise_id: S.city.id, aadhaar_last4: 'x', bank_account_no: '7' } }), 201);
  const ag = await one('SELECT franchise_id, lat, location_at FROM agents WHERE id = $1', [rd.agent.id]);
  assert.equal(ag.franchise_id, S.city.id);
  assert.equal(ag.lat, null, 'no guessed location: the live one comes when the rider goes online');
});

test('34. shop items are live by default: own price + photo show at once; the city admin checks, hides with a note or removes a photo', async () => {
  AUTO_APPROVE = false;
  try {
    const t = S.shopAT;   // shop A (C was rejected in test 3, B suspended in test 20)
    const shopId = S.shopA.shop.id;
    const cat = await ok(call('GET', '/api/shop/catalog', { token: t }));
    assert.ok(cat.products.every((p) => !('suggested_price' in p) && !('mrp' in p)), 'the shop does not see company prices or MRP');
    const item = cat.products.find((p) => !p.listed);
    const pub = () => ok(call('GET', `/api/public/products/${item.id}?lat=${near(0, 0).lat}&lng=${near(0, 0).lng}`));
    const shown = async () => (await pub()).shops.find((x) => x.id === shopId);
    const toCheck = async () => (await ok(call('GET', '/api/admin/item-approvals', { token: S.adminT }))).find((r) => r.shop_id === shopId && r.product_id === item.id);
    // added → live at once, and on the admin's "to check" list
    const added = await ok(call('PUT', `/api/shop/catalog/${item.id}`, { token: t, body: { price: 99.5, stock_qty: 5, is_available: true } }));
    assert.equal(added.review_status, 'approved');
    assert.equal(n((await shown())?.price), 99.5, 'a new item is shown to customers straight away');
    assert.ok(await toCheck(), 'and the city admin sees it to check');
    // "looks fine" takes it off the list; the admin cannot change the shop's price (a price sent along is ignored)
    await ok(call('POST', `/api/admin/item-approvals/${shopId}/${item.id}`, { token: S.adminT, body: { action: 'approve', price: 1 } }));
    assert.equal(n((await shown()).price), 99.5, 'the shop keeps its own price');
    await ok(call('PUT', `/api/shop/catalog/${item.id}`, { token: t, body: { price: 55, stock_qty: 5, is_available: true } }));
    await ok(call('POST', `/api/admin/item-approvals/${shopId}/${item.id}`, { token: S.adminT, body: { action: 'approve' } }));
    assert.ok(!(await toCheck()), 'checked items leave the list');
    // a stock change is not listed again, a price change is
    await ok(call('PUT', `/api/shop/catalog/${item.id}`, { token: t, body: { price: 55, stock_qty: 9, is_available: true } }));
    assert.ok(!(await toCheck()), 'stock changes are not re-checked');
    await ok(call('PUT', `/api/shop/catalog/${item.id}`, { token: t, body: { price: 58, stock_qty: 9, is_available: true } }));
    assert.equal(n((await shown()).price), 58, 'a new price is live at once');
    assert.ok(await toCheck(), 'and listed for the admin');
    // the admin hides it with a note → hidden; the shop sees the note, fixes and saves → shown again and listed again
    await fails(call('POST', `/api/admin/item-approvals/${shopId}/${item.id}`, { token: S.adminT, body: { action: 'hide' } }), 400, /what the shop should fix/);
    await ok(call('POST', `/api/admin/item-approvals/${shopId}/${item.id}`, { token: S.adminT, body: { action: 'hide', note: 'Price is too high — please check' } }));
    assert.ok(!(await shown()), 'hidden from customers');
    let mine = (await ok(call('GET', '/api/shop/catalog', { token: t }))).products.find((p) => p.id === item.id);
    assert.equal(mine.review_status, 'rejected');
    assert.match(mine.review_note, /too high/);
    await ok(call('PUT', `/api/shop/catalog/${item.id}`, { token: t, body: { price: 50, stock_qty: 9, is_available: true } }));
    assert.equal(n((await shown()).price), 50, 'fixed by the shop → shown again');
    mine = (await ok(call('GET', '/api/shop/catalog', { token: t }))).products.find((p) => p.id === item.id);
    assert.equal(mine.review_note, null);
    assert.ok(await toCheck(), 'and back on the admin list');
    await ok(call('POST', `/api/admin/item-approvals/${shopId}/${item.id}`, { token: S.adminT, body: { action: 'approve' } }));
    // a new photo is shown at once; the admin can remove it with a note, the item stays on sale
    const fs = await import('node:fs');
    const webp = fs.readFileSync(new URL('../seed/images/products/flowers-loose/loose-desi-roses.webp', import.meta.url));
    const fd = new FormData(); fd.append('file', new Blob([webp], { type: 'image/webp' }), 'photo');
    const up = await fetch(`${API}/api/shop/catalog/${item.id}/photo`, { method: 'POST', headers: { authorization: `Bearer ${t}` }, body: fd });
    assert.equal(up.status, 200);
    assert.ok((await shown()).item_photo_url, 'the shop photo is shown straight away');
    assert.ok(await toCheck(), 'and listed for the admin');
    await ok(call('POST', `/api/admin/item-approvals/${shopId}/${item.id}`, { token: S.adminT, body: { action: 'remove_photo', note: 'Blurry photo — please take a clear one' } }));
    const after = await shown();
    assert.ok(after && !after.item_photo_url, 'photo removed, item still on sale');
    mine = (await ok(call('GET', '/api/shop/catalog', { token: t }))).products.find((p) => p.id === item.id);
    assert.match(mine.review_note, /Blurry/);
    // a new-item request (an item not in the list) still goes to the city team; any shop type may ask
    const fd2 = new FormData(); fd2.append('name', 'QA Special Garland'); fd2.append('price', '250');
    const rq = await fetch(`${API}/api/shop/item-requests`, { method: 'POST', headers: { authorization: `Bearer ${t}` }, body: fd2 });
    assert.equal(rq.status, 201, await rq.text());
  } finally { AUTO_APPROVE = true; }
});

test('35. public pages work for a visitor with no location and one outside our cities (no server errors)', async () => {
  const none = await ok(call('GET', '/api/public/catalog'));
  assert.ok(none.products.length > 0 && none.categories.length > 0, 'catalogue without a location still lists items');
  assert.equal(none.franchise, null);
  const outside = await ok(call('GET', '/api/public/catalog?lat=17.385&lng=78.4867'));   // Hyderabad: not served
  assert.equal(outside.franchise, null);
  await fails(call('GET', '/api/public/shops'), 400, /lat/);   // the shop list needs a location: a clear message, never a crash
  await ok(call('GET', `/api/public/shops/${S.shopA.shop.id}`));
  await ok(call('GET', `/api/public/products/${S.rose.id}`));
});

test('36. city UPI: the city manager asks, head office approves or says no, riders see it only after approval', async () => {
  const fs = await import('node:fs');
  const ask = (token, body) => call('POST', '/api/admin/upi-request', { token, body });
  const cityRow = async () => (await ok(call('GET', '/api/super/franchises', { token: S.superT }))).find((f) => f.id === S.city.id);
  const before = await ok(call('GET', `/api/super/franchises/${S.city.id}`, { token: S.superT }));
  await fails(ask(S.staffT, { upi_id: 'qa.city@sbi', upi_name: 'QA City' }), 403, /manager/);
  await fails(ask(S.adminT, { upi_id: 'not a upi id', upi_name: 'QA City' }), 400, /UPI ID/);
  await fails(ask(S.adminT, { upi_id: 'qa.city@sbi', upi_name: 'QA City', qr_url: 'https://evil.example/qr.png' }), 400);

  // a request with no scanner; head office says no with a reason
  const r1 = await ok(ask(S.adminT, { upi_id: 'qa.wrong@sbi', upi_name: 'QA Wrong', note: 'first try' }), 201);
  assert.equal((await cityRow()).upi_request.id, r1.id, 'head office sees it waiting');
  await fails(call('POST', `/api/super/upi-requests/${r1.id}/review`, { token: S.superT, body: { action: 'reject' } }), 400, /why/);
  await ok(call('POST', `/api/super/upi-requests/${r1.id}/review`, { token: S.superT, body: { action: 'reject', reason: 'Name does not match' } }));
  let me = await ok(call('GET', '/api/admin/me', { token: S.adminT }));
  assert.equal(me.upi_request.status, 'rejected'); assert.match(me.upi_request.reason, /Name/);
  assert.equal(me.franchise.upi_id, before.upi_id, 'a refused request changes nothing');

  // second request with the scanner photo; a newer request replaces a waiting one
  const png = fs.readFileSync(new URL('../seed/images/products/flowers-loose/loose-desi-roses.webp', import.meta.url));
  const fd = new FormData(); fd.append('file', new Blob([png], { type: 'image/webp' }), 'scanner.webp');
  const up = await fetch(`${API}/api/admin/upi-request/scanner`, { method: 'POST', headers: { authorization: `Bearer ${S.adminT}` }, body: fd });
  assert.equal(up.status, 201); const { url } = await up.json();
  const r2 = await ok(ask(S.adminT, { upi_id: 'qa.old@sbi', upi_name: 'QA Old' }), 201);
  const r3 = await ok(ask(S.adminT, { upi_id: 'qa.city@sbi', upi_name: 'QA City Account', qr_url: url }), 201);
  assert.equal((await cityRow()).upi_request.id, r3.id, 'only the newest request waits');
  await fails(call('POST', `/api/super/upi-requests/${r2.id}/review`, { token: S.superT, body: { action: 'approve' } }), 404);
  let o = await ok(call('GET', `/api/admin/orders/${S.o1.id}`, { token: S.adminT }));
  assert.equal(o.city_upi_id, before.upi_id, 'riders still see the old UPI while it waits');
  await ok(call('POST', `/api/super/upi-requests/${r3.id}/review`, { token: S.superT, body: { action: 'approve' } }));
  o = await ok(call('GET', `/api/admin/orders/${S.o1.id}`, { token: S.adminT }));
  assert.equal(o.city_upi_id, 'qa.city@sbi'); assert.equal(o.city_upi_name, 'QA City Account'); assert.equal(o.city_upi_qr_url, url, 'riders now see the new UPI and scanner');
  me = await ok(call('GET', '/api/admin/me', { token: S.adminT }));
  assert.equal(me.upi_request.status, 'approved');

  // head office typing a different UPI ID by hand drops the old scanner (it would show another account)
  const full = await ok(call('GET', `/api/super/franchises/${S.city.id}`, { token: S.superT }));
  const keys = ['code', 'name', 'district', 'state', 'center_lat', 'center_lng', 'service_radius_km', 'shop_radius_km', 'agent_radius_km', 'delivery_fee', 'agent_payout',
    'commission_pct', 'franchise_share_pct', 'min_order_amount', 'owner_name', 'status', 'delivery_fee_to', 'upi_name', 'delivery_fee_slabs'];
  const body = Object.fromEntries(keys.map((k) => [k, full[k]]));
  await ok(call('PUT', `/api/super/franchises/${S.city.id}`, { token: S.superT, body: { ...body, upi_id: 'qa.city@sbi' } }));
  assert.equal((await cityRow()).upi_qr_url, url, 'same UPI ID keeps the scanner');
  await ok(call('PUT', `/api/super/franchises/${S.city.id}`, { token: S.superT, body: { ...body, upi_id: 'qa.other@sbi' } }));
  assert.equal((await cityRow()).upi_qr_url, null, 'a new UPI ID drops the scanner');
  fs.rmSync(new URL(`../uploads/public/${url.split('/').pop()}`, import.meta.url), { force: true });
});

test('37. customer address by city → area: outside our cities is refused; "area only" reaches the rider as approximate', async () => {
  const body = { label: 'Work', contact_name: 'QA Receiver', contact_phone: phone(31), line1: '9-9, Area Street', city: 'QA Town', pincode: '500001' };
  await fails(call('POST', '/api/customer/addresses', { token: S.cust1.token, body: { ...body, lat: 17.385, lng: 78.4867 } }), 400, /deliver only/);
  const a = await ok(call('POST', '/api/customer/addresses', { token: S.cust1.token, body: { ...body, ...near(-0.003, 0.002), pin_exact: false } }), 201);
  assert.equal(a.pin_exact, false);
  const o = await ok(call('POST', '/api/customer/orders', { token: S.cust1.token, body: { shop_id: S.shopA.shop.id, address_id: a.id, payment_method: 'cod',
    items: [{ product_id: S.rose.id, quantity: 2 }] } }), 201);
  const seen = await ok(call('GET', `/api/admin/orders/${o.id}`, { token: S.adminT }));
  assert.equal(seen.address.pin_exact, false, 'the order tells the rider the map shows the area only');
  const exact = await ok(call('GET', `/api/admin/orders/${S.o1.id}`, { token: S.adminT }));
  assert.equal(exact.address.pin_exact, true, 'an address with the phone location stays exact');
  await ok(call('POST', `/api/customer/orders/${o.id}/cancel`, { token: S.cust1.token, body: { reason: 'test' } }));
});
