// Business journeys through the real screens of all five apps (demo data: run `npm run db:demo:reset` first).
//
//  A. A pooja store owner runs the shop: adds an item from the company list (price above MRP is refused), uploads
//     their own photo, hides / shows it, changes stock, and asks the city team for a new item.
//  B. The city admin approves that new item (it goes live on the store menu and the customer Pooja page) and rejects another.
//  C. A customer fills one cart from three shops (pooja store, flower shop, fruit shop) and places one order.
//  D. Each shop sees only its part ("Combined delivery · 3 shops"), accepts and packs. Riders are offered the trip
//     only after the last shop accepts.
//  E. The offered rider accepts, picks up at every shop (delivery stays locked until the last pickup), collects the
//     whole amount in cash and delivers with the customer's one OTP.
//  F. The customer sees Delivered; shop, rider, city admin and head office numbers match the order to the rupee.
//  G. A second combined order where the pooja store rejects: the flower part carries on alone, the delivery charge is
//     recomputed, and the customer sees what happened.
//
//   npm run test:journeys     (apps on 6101–6105 and the API on 6060)
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const SHOTS = path.join(HERE, 'screenshots-journeys');
mkdirSync(SHOTS, { recursive: true });
const URL = { customer: 'http://localhost:6101', shop: 'http://localhost:6102', agent: 'http://localhost:6103', admin: 'http://localhost:6104', super: 'http://localhost:6105' };
const API = process.env.API_URL || 'http://localhost:6060';
const LOC = { lat: 18.1052, lng: 78.8478 };
const ACC = {
  customer: { phone: '9000030002', password: 'User@1234' },
  admin: { email: 'siddipet.manager@phoolwala.test', password: 'Admin@1234' },
  super: { email: process.env.SUPER_ADMIN_EMAIL || 'super@phoolwala.test', password: process.env.SUPER_ADMIN_PASSWORD || 'Super@1234' },
  pooja: '9000010041', flowers: '9000010001', fruits: '9000010021',
  shopPassword: 'Shop@1234', agentPassword: 'Agent@1234',
};
const PHOTO = path.join(ROOT, 'backend/seed/images/products/pooja/kumkum.webp');

const results = [];
const problems = [];
let shotNo = 0;
async function step(name, fn) {
  const t = Date.now();
  try { await fn(); results.push({ step: name, result: 'PASS', ms: Date.now() - t }); console.log(`✔ ${name}`); }
  catch (e) { await failShots(name); results.push({ step: name, result: 'FAIL', ms: Date.now() - t, error: e.message.split('\n')[0] }); console.log(`✖ ${name}\n   ${process.env.DEBUG ? e.message.split('\n').slice(0, 12).join('\n   ') : e.message.split('\n')[0]}`); throw e; }
}
let BROWSER;
async function failShots(name) {
  let i = 0;
  for (const ctx of BROWSER?.contexts() || []) for (const p of ctx.pages()) { i += 1; await p.screenshot({ path: path.join(SHOTS, `FAIL-${i}-${name.slice(0, 30).replace(/[^a-z0-9]+/gi, '-')}.png`) }).catch(() => {}); }
}
async function shot(page, name) {
  shotNo += 1;
  await page.waitForTimeout(350);
  await page.screenshot({ path: path.join(SHOTS, `${String(shotNo).padStart(2, '0')}-${name}.png`) });
}
function watch(page, app) {
  page.on('console', (m) => { if (m.type() === 'error' && !/tile\.openstreetmap|favicon|status of 4\d\d/.test(m.text())) problems.push({ app, kind: 'console', text: m.text().slice(0, 200) }); });
  page.on('pageerror', (e) => problems.push({ app, kind: 'crash', text: e.message.slice(0, 200) }));
  page.on('response', (r) => { if (r.url().includes('/api/') && r.status() >= 500) problems.push({ app, kind: `HTTP ${r.status()}`, text: r.url() });
    if (process.env.DEBUG && r.url().includes('/api/') && r.status() >= 400) r.text().then((t) => console.log(`   [${app}] ${r.status()} ${r.url().replace(API, '')} ${t.slice(0, 160)}`)).catch(() => {}); });
}
async function api(method, p, token, body) {
  const res = await fetch(API + p, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json();
  if (!res.ok) throw new Error(`${p}: ${data.error}`);
  return data;
}
const expectVisible = (loc, timeout = 15000) => loc.first().waitFor({ state: 'visible', timeout });
const n = (v) => Number(v) || 0;
const r2 = (v) => Math.round(v * 100) / 100;
const slab = (items) => (items <= 250 ? 29 : items <= 500 ? 39 : items <= 1000 ? 59 : 69);
const eq = (a, b, what) => { if (Math.abs(n(a) - n(b)) > 0.009) throw new Error(`${what}: expected ${b}, got ${a}`); };

async function main() {
  setTimeout(() => { console.log('✖ journeys took longer than 8 minutes — stopped'); process.exit(1); }, 8 * 60 * 1000).unref();
  const browser = await chromium.launch({ channel: 'chrome', headless: !process.env.HEADED });
  BROWSER = browser;
  const mobile = (geo) => browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, geolocation: geo, permissions: ['geolocation'], locale: 'en-IN', timezoneId: 'Asia/Kolkata' });
  const desktop = () => browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-IN', timezoneId: 'Asia/Kolkata' });
  const adminToken = (await api('POST', '/api/auth/admin/login', null, ACC.admin)).token;
  const shopTok = {};
  for (const k of ['pooja', 'flowers', 'fruits']) shopTok[k] = (await api('POST', '/api/auth/shop/login', null, { phone: ACC[k], password: ACC.shopPassword })).token;
  const custTok = (await api('POST', '/api/auth/customer/login', null, ACC.customer)).token;
  const stamp = String(Date.now()).slice(-5);
  const newItem = `Gomathi Chakra Set ${stamp}`;

  const signInShop = async (page, phone) => {
    await page.goto(URL.shop);
    await page.locator('input[inputmode=numeric]').fill(phone);
    await page.locator('input[type=password]').fill(ACC.shopPassword);
    await page.getByRole('button', { name: 'Sign in', exact: true }).last().click();
    await expectVisible(page.locator('.open-bar'));
  };

  try {
    // ============================================================ A. pooja store owner
    const pctx = await mobile({ latitude: LOC.lat, longitude: LOC.lng });
    const ps = await pctx.newPage(); watch(ps, 'shop');
    const cat0 = await api('GET', '/api/shop/catalog', shopTok.pooja);
    const pick = cat0.products.find((p) => !p.listed && p.mrp && !p.unit_grams);
    if (!pick) throw new Error('no unlisted pooja item to add');
    await step('Pooja store: signs in; menu lists only pooja items, with MRP', async () => {
      await signInShop(ps, ACC.pooja);
      await ps.getByRole('link', { name: /Menu/ }).first().click();
      await expectVisible(ps.getByRole('heading', { name: 'Your menu' }));
      if (cat0.shop_type !== 'pooja') throw new Error(`shop type ${cat0.shop_type}`);
      if (cat0.products.some((p) => p.department !== 'pooja')) throw new Error('non-pooja items offered to a pooja store');
      await expectVisible(ps.getByText(/MRP ₹/));
      await shot(ps, 'pooja-store-menu');
    });
    await step(`Pooja store: adds "${pick.name}" from the company list — a price above MRP is refused, a fair price is saved`, async () => {
      await ps.getByRole('tab', { name: /\+ Add/ }).click();
      await ps.getByPlaceholder(/Search/).fill(pick.name);
      const row = ps.locator('.menu-row', { hasText: pick.name }).first();
      await row.getByRole('button', { name: 'Add' }).click();
      const price = ps.locator('.modal input[type=number]').first();
      await price.fill(String(n(pick.mrp) + 10));
      await expectVisible(ps.getByText(/Cannot be more than the MRP/));
      if (await ps.getByRole('button', { name: 'Save' }).isEnabled()) throw new Error('Save allowed above MRP');
      // the server refuses it too, even if the screen were bypassed
      const res = await fetch(`${API}/api/shop/catalog/${pick.id}`, { method: 'PUT', headers: { 'content-type': 'application/json', authorization: `Bearer ${shopTok.pooja}` }, body: JSON.stringify({ price: n(pick.mrp) + 10, stock_qty: 5, is_available: true }) });
      if (res.ok) throw new Error('API accepted a price above MRP');
      await price.fill(String(n(pick.mrp) - 1));
      await ps.locator('.modal input[type=number]').nth(1).fill('12');
      await shot(ps, 'pooja-store-add-item');
      await ps.getByRole('button', { name: 'Save' }).click();
      await expectVisible(ps.getByText('Added to your menu'));
      const row2 = (await api('GET', '/api/shop/catalog', shopTok.pooja)).products.find((p) => p.id === pick.id);
      if (!row2.listed || n(row2.price) !== n(pick.mrp) - 1 || row2.stock_qty !== 12) throw new Error(`saved as ${JSON.stringify({ listed: row2.listed, price: row2.price, stock: row2.stock_qty })}`);
    });
    await step('Pooja store: uploads its own photo, changes stock, hides the item and shows it again', async () => {
      await ps.getByRole('tab', { name: /My menu/ }).click();
      await ps.getByPlaceholder(/Search/).fill(pick.name);
      await ps.locator('.menu-row', { hasText: pick.name }).first().getByRole('button', { name: 'Edit' }).click();
      await ps.locator('.modal input[type=file]').setInputFiles(PHOTO);
      await expectVisible(ps.getByText(/Photo saved/));
      await ps.locator('.modal input[type=number]').nth(1).fill('7');
      await ps.getByRole('button', { name: 'Save' }).click();
      await expectVisible(ps.getByText('Saved'));
      const row = ps.locator('.menu-row', { hasText: pick.name }).first();
      await expectVisible(row.getByText('Your photo'));
      await row.locator('.switch').click();
      await expectVisible(ps.getByText('Hidden from customers'));
      let r = (await api('GET', '/api/shop/catalog', shopTok.pooja)).products.find((p) => p.id === pick.id);
      if (r.is_available || r.stock_qty !== 7 || !r.photo_url) throw new Error(`after hide: ${JSON.stringify({ a: r.is_available, s: r.stock_qty, ph: r.photo_url })}`);
      const menu = await api('GET', `/api/public/shops/${(await api('GET', '/api/shop/me', shopTok.pooja)).id}?lat=${LOC.lat}&lng=${LOC.lng}`);
      if (menu.menu.some((m) => m.id === pick.id && m.in_stock)) throw new Error('hidden item still sold to customers');
      await row.locator('.switch').click();
      await expectVisible(ps.getByText('Now selling'));
      r = (await api('GET', '/api/shop/catalog', shopTok.pooja)).products.find((p) => p.id === pick.id);
      if (!r.is_available) throw new Error('could not show the item again');
      await shot(ps, 'pooja-store-own-photo');
    });
    await step('Pooja store: asks the city team for a new item (with MRP, price, photo); it waits for approval', async () => {
      await ps.getByRole('tab', { name: /Requests/ }).click();
      await ps.getByRole('button', { name: /Ask for a new item/ }).click();
      await ps.getByLabel('Item name').fill(newItem);
      await ps.getByLabel('One unit is').fill('set of 11');
      await ps.getByLabel('Sold as').selectOption('set');
      await ps.getByLabel('MRP (₹)').fill('150');
      await ps.getByLabel('Your price (₹)').fill('170');
      await expectVisible(ps.getByText(/cannot be more than the MRP/i));
      await ps.getByLabel('Your price (₹)').fill('140');
      await ps.locator('.modal input[type=file]').setInputFiles(PHOTO);
      await shot(ps, 'pooja-store-request-form');
      await ps.getByRole('button', { name: 'Send to city team' }).click();
      await expectVisible(ps.getByText('Sent to the city team'));
      await expectVisible(ps.locator('.menu-row', { hasText: newItem }).getByText('Waiting for the city team'));
      const pub = await api('GET', `/api/public/catalog?lat=${LOC.lat}&lng=${LOC.lng}`);
      if (pub.products.some((p) => p.name === newItem)) throw new Error('new item visible to customers before approval');
    });

    // ============================================================ B. city admin approves / rejects
    const dctx = await desktop();
    const d = await dctx.newPage(); watch(d, 'admin');
    await step('City admin: dashboard shows the waiting item requests; approves the new item with a category', async () => {
      await d.goto(URL.admin);
      await d.getByLabel('Work email').fill(ACC.admin.email);
      await d.getByLabel('Password').fill(ACC.admin.password);
      await d.getByRole('button', { name: 'Sign in' }).click();
      await expectVisible(d.getByText(/New pooja items to approve/));
      await d.getByRole('link', { name: /Item requests/ }).click();
      const card = d.locator('.req-card', { hasText: newItem });
      await expectVisible(card);
      await card.getByRole('button', { name: 'Approve…' }).click();
      const cats = (await api('GET', '/api/admin/item-requests', adminToken)).categories;
      const daily = cats.find((c) => /Daily/i.test(c.name)) || cats[0];
      await d.locator('.modal select').first().selectOption(String(daily.id));
      await shot(d, 'admin-approve-item');
      await d.locator('.modal').getByRole('button', { name: 'Approve' }).click();
      await expectVisible(d.getByText(/Approved — live/));
    });
    await step('City admin: rejects another request with a reason; the store sees it', async () => {
      await d.getByRole('tab', { name: 'Waiting' }).click();
      const card = d.locator('.req-card', { hasText: 'Tulasi Kota' });
      await expectVisible(card);
      await card.getByRole('button', { name: 'Reject' }).click();
      await d.getByRole('button', { name: 'Not a pooja item' }).click({ timeout: 3000 }).catch(() => {});
      const ta = d.locator('.modal textarea');
      if (!(await ta.inputValue())) await ta.fill('Not a pooja item');
      await d.locator('.modal').getByRole('button', { name: 'Reject request' }).click();
      await expectVisible(d.getByText(/Request rejected/));
      const mine = await api('GET', '/api/shop/item-requests', shopTok.pooja);
      const rej = mine.find((r) => /Tulasi Kota/.test(r.name));
      if (rej?.status !== 'rejected' || !rej.reason) throw new Error('store does not see the rejection');
    });
    await step('Approved item is live: on the store menu at ₹140 and on the customer Pooja page', async () => {
      const row = (await api('GET', '/api/shop/catalog', shopTok.pooja)).products.find((p) => p.name === newItem);
      if (!row?.listed || n(row.price) !== 140 || n(row.mrp) !== 150) throw new Error(`store menu: ${JSON.stringify(row && { listed: row.listed, price: row.price, mrp: row.mrp })}`);
      await ps.reload();
      await ps.getByRole('tab', { name: /Requests/ }).click();
      await expectVisible(ps.locator('.menu-row', { hasText: newItem }).getByText(/Approved/));
      await expectVisible(ps.locator('.menu-row', { hasText: 'Tulasi Kota' }).getByText('Not added'));
      await shot(ps, 'pooja-store-requests-result');
    });

    // ============================================================ C. customer: one cart, three shops
    const cctx = await mobile({ latitude: LOC.lat, longitude: LOC.lng });
    await cctx.addInitScript(([t, loc]) => { localStorage.setItem('phoolwala.customer.token', t); localStorage.setItem('phoolwala.location', JSON.stringify(loc)); if (!sessionStorage.getItem('journey')) { localStorage.removeItem('phoolwala.cart'); sessionStorage.setItem('journey', '1'); } }, [custTok, { ...LOC, label: 'Near Siddipet' }]);
    const c = await cctx.newPage(); watch(c, 'customer');
    const shopsAll = await api('GET', '/api/admin/shops', adminToken);
    const sid = (phone) => shopsAll.find((s) => s.phone === phone);
    const S = { pooja: sid(ACC.pooja), flowers: sid(ACC.flowers), fruits: sid(ACC.fruits) };
    let order; let otp;
    await step('Customer: Pooja Samagri tab → finds the newly approved item and compares stores', async () => {
      await c.goto(URL.customer);
      await c.locator('.dept-tab-pooja').first().click();
      await expectVisible(c.getByRole('heading', { name: 'Pooja Samagri' }));
      await c.getByPlaceholder(/Search pooja items/).fill('Gomathi Chakra');
      const card = c.locator('.product-card', { hasText: newItem });
      await expectVisible(card);
      await shot(c, 'customer-pooja-search');
      await card.click();
      const row = c.locator('.offer-row', { hasText: S.pooja.shop_name });
      await expectVisible(row);
      await expectVisible(row.getByText(/MRP ₹150/));
      await row.getByRole('button', { name: 'ADD' }).click();
      await shot(c, 'customer-pooja-compare');
    });
    await step('Customer: adds flowers and fruits from two more shops; the cart shows 3 shops and one delivery charge', async () => {
      for (const k of ['flowers', 'fruits']) {
        await c.goto(`${URL.customer}/shop/${S[k].id}`);
        await expectVisible(c.locator('.menu-item .add-btn:not([disabled])'));
        await c.locator('.menu-item .add-btn:not([disabled])').first().click();
      }
      await c.goto(`${URL.customer}/cart`);
      await expectVisible(c.getByRole('button', { name: /Place order · ₹/ }));
      for (const k of ['pooja', 'flowers', 'fruits']) await expectVisible(c.getByText(S[k].shop_name).first());
      await expectVisible(c.getByText(/One rider brings everything together/));
      const bill = (await c.locator('.bill').first().innerText()).replace(/\s+/g, ' ');
      const fees = bill.match(/Delivery fee/g) || [];
      if (fees.length !== 1) throw new Error(`expected one delivery fee line: ${bill}`);
      await shot(c, 'customer-combined-cart');
    });
    await step('Customer: places the order (cash) → one order page with all three shops and one OTP', async () => {
      await c.getByRole('button', { name: /Place order · ₹/ }).click();
      await c.waitForURL(/\/orders\/\d+/);
      const id = Number(c.url().split('/').pop());
      const otpEl = c.locator('.otp').first();
      await expectVisible(otpEl);
      otp = (await otpEl.getAttribute('aria-label')).replace(/\D/g, '');
      order = await api('GET', `/api/admin/orders/${id}`, adminToken);
      if (!order.group || order.group.size !== 3) throw new Error(`group: ${JSON.stringify(order.group && { size: order.group.size })}`);
      const items = r2(order.group.parts.reduce((s, p) => s + n(p.items_total), 0));
      eq(order.group.delivery_fee, slab(items), `delivery fee for ₹${items} basket`);
      const lead = order.group.parts.find((p) => p.is_lead);
      eq(lead.delivery_fee, slab(items), 'fee sits on the lead order');
      if (order.group.parts.some((p) => !p.is_lead && n(p.delivery_fee) !== 0)) throw new Error('fee charged on more than one part');
      eq(order.group.total, items + slab(items), 'customer total');
      await expectVisible(c.getByText(/from 3 shops/));
      await shot(c, 'customer-combined-order-placed');
    });

    // ============================================================ D. each shop accepts and packs its part
    const parts = Object.fromEntries(['pooja', 'flowers', 'fruits'].map((k) => [k, order.group.parts.find((p) => p.shop_id === S[k].id)]));
    const shopPages = {};
    for (const [i, k] of ['flowers', 'pooja', 'fruits'].entries()) {
      await step(`Shop app (${S[k].shop_name}): sees only its part marked "Combined delivery · 3 shops", accepts it`, async () => {
        const ctx = k === 'pooja' ? pctx : await mobile({ latitude: n(S[k].lat), longitude: n(S[k].lng) });
        const p = k === 'pooja' ? ps : await ctx.newPage(); if (k !== 'pooja') watch(p, 'shop');
        if (k !== 'pooja') await signInShop(p, ACC[k]); else { await p.getByRole('link', { name: /Orders/ }).first().click(); }
        shopPages[k] = p;
        const card = p.locator('.order-card', { hasText: parts[k].order_no });
        await expectVisible(card);
        await expectVisible(card.getByText(/Combined delivery · 3 shops/));
        // its own money only
        const mine = await api('GET', `/api/shop/orders/${parts[k].id}`, shopTok[k]);
        if (mine.group?.parts || mine.group?.total != null) throw new Error('shop can see the other shops\' bill');
        eq(mine.items_total, parts[k].items_total, 'shop sees its own order value');
        if (i === 0) await shot(p, 'shop-combined-order-card');
        await card.getByRole('button', { name: /Accept/ }).click();
        await expectVisible(p.getByText(/Order accepted/));
        const o = await api('GET', `/api/admin/orders/${order.id}`, adminToken);
        const offered = (o.offers || []).some((x) => x.status === 'offered');
        if (i < 2 && offered) throw new Error('riders were offered the trip before every shop accepted');
        if (i === 2 && !offered) throw new Error('no rider was offered the trip after the last shop accepted');
      });
    }
    await step('Shops mark their parts "Packed & ready"', async () => {
      for (const k of ['flowers', 'pooja', 'fruits']) {
        const p = shopPages[k];
        await p.reload();
        await p.getByRole('tab', { name: /^Preparing/ }).click();
        const card = p.locator('.order-card', { hasText: parts[k].order_no });
        await card.getByRole('button', { name: /Packed & ready/ }).click();
        await expectVisible(p.getByText(/Marked as packed/));
      }
    });

    // ============================================================ E. rider
    order = await api('GET', `/api/admin/orders/${order.id}`, adminToken);
    const lead = order.group.parts.find((p) => p.is_lead);
    const leadFull = await api('GET', `/api/admin/orders/${lead.id}`, adminToken);
    const offer = leadFull.offers.find((x) => x.status === 'offered');
    const agents = await api('GET', '/api/admin/agents', adminToken);
    const agent = agents.find((a) => a.id === offer.agent_id);
    const agentTok = (await api('POST', '/api/auth/agent/login', null, { phone: agent.phone, password: ACC.agentPassword })).token;
    const before = (await api('GET', '/api/agent/feed', agentTok)).today;
    const actx = await mobile({ latitude: n(S.flowers.lat) + 0.002, longitude: n(S.flowers.lng) });
    const a = await actx.newPage(); watch(a, 'agent');
    await step(`Rider app (${agent.name}): the offer lists all 3 pickups and the whole amount to collect`, async () => {
      await a.goto(URL.agent);
      await a.locator('input[inputmode=numeric]').fill(agent.phone);
      await a.locator('input[type=password]').fill(ACC.agentPassword);
      await a.getByRole('button', { name: 'Sign in', exact: true }).last().click();
      const card = a.locator('.offer', { hasText: /Combined order · 3 shops/ });
      await expectVisible(card);
      for (const k of ['pooja', 'flowers', 'fruits']) await expectVisible(card.getByText(S[k].shop_name));
      const total = n(order.group.total).toLocaleString('en-IN');
      await expectVisible(card.getByText(new RegExp(`₹${total}`)));
      await shot(a, 'rider-combined-offer');
      await card.getByRole('button', { name: 'Accept order' }).click();
      await expectVisible(a.getByText(/Collect from 3 shops/));
      const o = await api('GET', `/api/admin/orders/${order.id}`, adminToken);
      if (o.group.parts.some((p) => p.status !== 'cancelled' && !o.agent_id)) throw new Error('rider not on every part');
      for (const p of o.group.parts) { const x = await api('GET', `/api/admin/orders/${p.id}`, adminToken); if (x.agent_id !== agent.id) throw new Error(`${p.order_no} not given to the rider`); }
      await shot(a, 'rider-combined-trip');
    });
    await step('Rider app: delivery is locked until every shop is picked up; picks up at all three', async () => {
      const res = await fetch(`${API}/api/agent/orders/${lead.id}/deliver`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${agentTok}` }, body: JSON.stringify({ otp, collected_via: 'cash' }) });
      if (res.ok) throw new Error('delivered before picking up');
      const buttons = a.getByRole('button', { name: /^Picked up$/ });
      for (let i = 3; i > 0; i--) {
        await expectVisible(buttons);
        if (await a.locator('.otp-input').count()) throw new Error('OTP box shown before all pickups');
        await buttons.first().click();
        await expectVisible(a.getByText(i > 1 ? /Picked up — next shop/ : /Picked up — ride safe/));
        await a.waitForTimeout(500);
      }
      await expectVisible(a.locator('.otp-input input'));
    });
    await step('Rider app: collects the whole amount in cash and delivers with the one OTP', async () => {
      await a.getByRole('radio', { name: /Cash received/ }).click();
      const boxes = a.locator('.otp-input input');
      for (let i = 0; i < 4; i++) await boxes.nth(i).fill(otp[i]);
      await shot(a, 'rider-enter-otp');
      await a.getByRole('button', { name: /Cash received · Delivered/ }).click();
      await expectVisible(a.getByText(/Delivered!/));
      const o = await api('GET', `/api/admin/orders/${order.id}`, adminToken);
      if (o.group.parts.some((p) => p.status !== 'delivered')) throw new Error(`parts: ${o.group.parts.map((p) => p.status)}`);
      await shot(a, 'rider-delivered');
    });

    // ============================================================ F. everyone's numbers
    await step('Customer: order shows Delivered for all three shops', async () => {
      await c.reload();
      await expectVisible(c.getByText(/Delivered/));
      if ((await c.locator('.group-part').count()) !== 3) throw new Error('order page does not list 3 shops');
      await shot(c, 'customer-combined-delivered');
    });
    await step('Rider: today counts ONE delivery and the whole cash amount; pay is one trip', async () => {
      const after = (await api('GET', '/api/agent/feed', agentTok)).today;
      eq(n(after.deliveries) - n(before.deliveries), 1, 'deliveries today');
      eq(n(after.cash_amount) - n(before.cash_amount), n(order.group.total), 'cash collected today');
      const leadNow = await api('GET', `/api/admin/orders/${lead.id}`, adminToken);
      const others = await Promise.all(order.group.parts.filter((p) => !p.is_lead).map((p) => api('GET', `/api/admin/orders/${p.id}`, adminToken)));
      if (others.some((x) => n(x.agent_earning) !== 0)) throw new Error('rider paid on more than one part');
      if (n(leadNow.agent_earning) !== n(leadFull.agent_earning)) throw new Error('rider pay changed');
    });
    await step('Shops: each earns only on its own part (order value − commission)', async () => {
      for (const k of ['pooja', 'flowers', 'fruits']) {
        const x = await api('GET', `/api/shop/orders/${parts[k].id}`, shopTok[k]);
        eq(x.shop_earning, r2(n(x.items_total) - n(x.commission_amount)), `${S[k].shop_name} earning`);
        if (x.status !== 'delivered') throw new Error(`${S[k].shop_name} part ${x.status}`);
      }
      const p = shopPages.flowers;
      await p.getByRole('link', { name: /Earnings/ }).first().click();
      await expectVisible(p.getByText(/₹/));
      await shot(p, 'shop-earnings');
    });
    await step('City admin + head office: the combined order shows every part; money adds up', async () => {
      await d.getByRole('link', { name: /^Orders/ }).click();
      await d.getByRole('tab', { name: 'All', exact: true }).click();
      await d.getByText(lead.order_no).first().click();
      await expectVisible(d.getByText(/Combined order · 3 of 3 shops/));
      await shot(d, 'admin-combined-order');
      await d.keyboard.press('Escape');
      const o = await api('GET', `/api/admin/orders/${lead.id}`, adminToken);
      eq(o.group.total, order.group.total, 'admin total');
      const superTok = (await api('POST', '/api/auth/super/login', null, ACC.super)).token;
      const so = await api('GET', `/api/super/orders/${lead.id}`, superTok);
      eq(so.group.total, order.group.total, 'head office total');
    });

    // ============================================================ G. one shop rejects
    let order2;
    await step('Second combined order (pooja + flowers): the pooja store rejects, the flowers still come', async () => {
      await c.evaluate(() => localStorage.removeItem('phoolwala.cart'));
      for (const k of ['pooja', 'flowers']) {
        await c.goto(`${URL.customer}/shop/${S[k].id}`);
        // something worth at least ₹100 from each shop, so the basket is above the city's minimum order
        const menu = (await api('GET', `/api/public/shops/${S[k].id}?lat=${LOC.lat}&lng=${LOC.lng}`)).menu;
        const item = menu.find((m) => m.in_stock && n(m.price) >= 100 && n(m.price) <= 400);
        const row = c.locator('.menu-item', { has: c.getByText(item.name, { exact: true }) });
        await expectVisible(row);
        await row.locator('.add-btn').click();
      }
      await c.goto(`${URL.customer}/cart`);
      await c.getByRole('button', { name: /Place order · ₹/ }).click();
      await c.waitForURL(/\/orders\/\d+/);
      order2 = await api('GET', `/api/admin/orders/${Number(c.url().split('/').pop())}`, adminToken);
      const pp = order2.group.parts.find((p) => p.shop_id === S.pooja.id);
      const fp = order2.group.parts.find((p) => p.shop_id === S.flowers.id);
      const p = shopPages.pooja;
      await p.getByRole('link', { name: /Orders/ }).first().click();
      await p.reload();
      const card = p.locator('.order-card', { hasText: pp.order_no });
      await card.getByRole('button', { name: 'Reject' }).click();
      await p.getByRole('button', { name: 'Item not available today' }).click({ timeout: 3000 }).catch(() => {});
      const ta = p.locator('.modal textarea');
      if (!(await ta.inputValue())) await ta.fill('Item not available today');
      await p.locator('.modal').getByRole('button', { name: 'Reject order' }).click();
      await expectVisible(p.getByText('Order rejected'));
      const f = await api('GET', `/api/admin/orders/${fp.id}`, adminToken);
      eq(f.delivery_fee, slab(n(f.items_total)), 'fee recomputed on the flowers alone');
      if (f.status === 'cancelled') throw new Error('flower part cancelled with the pooja part');
      await c.reload();
      await expectVisible(c.getByText(/Rejected|rejected/));
      await shot(c, 'customer-combined-one-rejected');
      // tidy up: the flower shop accepts so the demo stays realistic; the city team cancels the test order
      await api('POST', `/api/admin/orders/${fp.id}/cancel`, adminToken, { reason: 'journey test clean-up' });
    });
  } finally {
    await browser.close();
  }
}

main()
  .catch(() => { process.exitCode = 1; })
  .finally(() => {
    console.log(`\n${results.filter((r) => r.result === 'PASS').length} / ${results.length} journey steps passed · screenshots in tests/ui/screenshots-journeys`);
    if (problems.length) { console.log('\nBrowser problems:'); console.table(problems); } else console.log('No browser console errors, crashes or server errors.');
    if (problems.some((p) => p.kind !== 'console')) process.exitCode = 1;
  });
