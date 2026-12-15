// Browser test of all five apps with the demo data (npm run db:demo), using the Chrome installed on this machine.
//
// One real order goes through the real screens: customer finds "Rose Bouquet" → compares shops → orders (delivery charge by order size: ₹29 / ₹39 / ₹59 / ₹69)
// → the shop accepts in the shop app → the nearest partner accepts in the partner app → shop packs → partner picks up
// → partner types the customer's OTP → customer sees "Delivered". Then the city admin and head office consoles are
// opened page by page. Every screen is saved to tests/ui/screenshots/ and every browser console error is reported.
//
//   npm run build && npm run preview   (apps on 6101–6105)   +   npm run dev:api   (API on 6060)
//   npm run test:ui
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SHOTS = path.join(HERE, 'screenshots');
mkdirSync(SHOTS, { recursive: true });
const URL = { customer: 'http://localhost:6101', shop: 'http://localhost:6102', agent: 'http://localhost:6103', admin: 'http://localhost:6104', super: 'http://localhost:6105' };
const API = process.env.API_URL || 'http://localhost:6060';
const ACC = {
  customer: { phone: '9000030001', password: 'User@1234', lat: 18.1052, lng: 78.8478 },
  admin: { email: 'siddipet.manager@phoolwala.test', password: 'Admin@1234' },
  super: { email: process.env.SUPER_ADMIN_EMAIL || 'super@phoolwala.test', password: process.env.SUPER_ADMIN_PASSWORD || 'Super@1234' },
  shopPassword: 'Shop@1234', agentPassword: 'Agent@1234',
};

const results = [];
const problems = [];
let shotNo = 0;
async function step(name, fn) {
  const t = Date.now();
  try { await fn(); results.push({ step: name, result: 'PASS', ms: Date.now() - t }); console.log(`✔ ${name}`); }
  catch (e) { results.push({ step: name, result: 'FAIL', ms: Date.now() - t, error: e.message.split('\n')[0] }); console.log(`✖ ${name}\n   ${e.message.split('\n')[0]}`); throw e; }
}
async function shot(page, name) {
  shotNo += 1;
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(SHOTS, `${String(shotNo).padStart(2, '0')}-${name}.png`), fullPage: false });
}
function watch(page, app) {
  page.on('console', (m) => { if (m.type() === 'error' && !/tile\.openstreetmap|favicon/.test(m.text())) problems.push({ app, kind: 'console', text: m.text().slice(0, 200) }); });
  page.on('pageerror', (e) => problems.push({ app, kind: 'crash', text: e.message.slice(0, 200) }));
  page.on('response', (r) => { if (r.url().includes('/api/') && r.status() >= 500) problems.push({ app, kind: `HTTP ${r.status()}`, text: r.url() }); });
}
async function api(method, p, token, body) {
  const res = await fetch(API + p, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json();
  if (!res.ok) throw new Error(`${p}: ${data.error}`);
  return data;
}
const expectVisible = (loc, timeout = 15000) => loc.first().waitFor({ state: 'visible', timeout });

async function main() {
  const browser = await chromium.launch({ channel: 'chrome', headless: !process.env.HEADED });
  const mobile = (geo) => browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, geolocation: geo, permissions: ['geolocation'], locale: 'en-IN', timezoneId: 'Asia/Kolkata' });
  const desktop = () => browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-IN', timezoneId: 'Asia/Kolkata' });
  const adminToken = (await api('POST', '/api/auth/admin/login', null, ACC.admin)).token;
  let order; let shop; let agent; let otp;

  try {
    // ---------------------------------------------------------------- customer
    const cctx = await mobile({ latitude: ACC.customer.lat, longitude: ACC.customer.lng });
    const c = await cctx.newPage(); watch(c, 'customer');
    await step('Customer: first visit asks for location, "Use my current location" shows Siddipet flowers', async () => {
      await c.goto(URL.customer);
      await c.getByRole('button', { name: /Use my current location/ }).click();
      await expectVisible(c.getByText(/Siddipet/).first());
      // the original LocalPhoolwala front page
      await expectVisible(c.getByRole('heading', { name: 'Fresh flowers for every pooja, festival and celebration in Siddipet' }));
      await expectVisible(c.getByRole('heading', { name: 'All Flower Categories' }));
      await expectVisible(c.locator('.product-card .price strong'));   // (the turning plate is shown on computers only)
      await expectVisible(c.getByRole('heading', { name: 'Vidi Poolu (Loose Flowers)' }));
      // delivery charges by order size, as head office set them for Siddipet
      // a slim line that opens to the full table
      await expectVisible(c.locator('.fee-line summary', { hasText: 'Delivery ₹29 – ₹69 by order size in Siddipet' }));
      await c.locator('.fee-line summary').click();
      await expectVisible(c.locator('.fee-tile').first());
      const fees = (await c.locator('.fee-tile').allInnerTexts()).map((x) => x.replace(/\s+/g, ' ').trim());
      const want = ['₹1 – ₹250 ₹29', '₹251 – ₹500 ₹39', '₹501 – ₹1,000 ₹59', 'Above ₹1,000 ₹69'];
      if (fees.length !== 4 || want.some((w, i) => !fees[i].toUpperCase().startsWith(w.toUpperCase()))) throw new Error(`delivery tiles: ${JSON.stringify(fees)}`);
      await shot(c, 'customer-home');
    });
    await step('Customer: home cards show the LOWEST price among nearby shops (Telugu button works)', async () => {
      const cat = await api('GET', `/api/public/catalog?lat=${ACC.customer.lat}&lng=${ACC.customer.lng}`);
      const card = c.locator('.product-card').first();
      const id = Number((await card.getAttribute('href')).split('/').pop());
      const p = cat.products.find((x) => x.id === id);
      const shops = (await api('GET', `/api/public/products/${id}?lat=${ACC.customer.lat}&lng=${ACC.customer.lng}`)).shops.filter((s) => s.accepting && s.in_stock);
      const lowest = Math.min(...shops.map((s) => Number(s.price)));
      if (Number(p.min_price) !== lowest) throw new Error(`catalogue says ₹${p.min_price}, shops' lowest is ₹${lowest}`);
      const shown = (await card.locator('.price strong').innerText()).replace(/[^\d.]/g, '');
      if (Number(shown) !== lowest) throw new Error(`card shows ₹${shown}, lowest shop price is ₹${lowest}`);
      await c.getByRole('button', { name: 'Change language' }).click();
      await expectVisible(c.getByRole('heading', { name: 'సిద్దిపేటలో ప్రతి పూజ, పండుగ, వేడుకకు తాజా పూలు' }));
      await c.getByRole('button', { name: 'Change language' }).click();
    });
    await step('Customer: "Rose Bouquet" lists every nearby shop with price, distance and time', async () => {
      const prod = (await api('GET', '/api/public/catalog?lat=18.1052&lng=78.8478')).products.find((p) => p.name === 'Rose Bouquet');
      await c.goto(`${URL.customer}/product/${prod.id}`);
      await expectVisible(c.getByRole('button', { name: 'ADD' }));
      const count = await c.getByRole('button', { name: 'ADD' }).count();
      if (count < 3) throw new Error(`expected at least 3 shops, saw ${count}`);
      await shot(c, 'customer-product-shops');
    });
    await step('Customer: add from the nearest shop, sign in, cart shows the delivery charge for this order size', async () => {
      await c.getByRole('button', { name: 'ADD' }).first().click();
      await c.goto(`${URL.customer}/login?next=/cart`);
      await c.locator('input[inputmode=numeric]').fill(ACC.customer.phone);
      await c.locator('input[type=password]').fill(ACC.customer.password);
      await c.getByRole('button', { name: 'Sign in', exact: true }).last().click();
      await c.waitForURL(/\/cart/);
      await expectVisible(c.getByRole('button', { name: /Place order · ₹/ }));
      const bill = await c.locator('.bill').first().innerText();
      const items = Number(bill.match(/Items[^₹]*₹([\d,]+)/)[1].replace(/,/g, ''));
      const slabFee = items <= 250 ? 29 : items <= 500 ? 39 : items <= 1000 ? 59 : 69;
      if (!new RegExp(`Delivery fee \\([^)]*\\)\\s*₹${slabFee}\\b`).test(bill)) throw new Error(`flowers ₹${items} should pay ₹${slabFee} delivery: ${bill.replace(/\s+/g, ' ')}`);
      await expectVisible(c.locator('.fee-slabs span.on', { hasText: `₹${slabFee}` }));
      await shot(c, 'customer-cart');
    });
    await step('Customer: place order (cash on delivery) → order page with 4-digit OTP', async () => {
      await c.getByRole('button', { name: /Place order · ₹/ }).click();
      await c.waitForURL(/\/orders\/\d+/);
      const id = Number(c.url().split('/').pop());
      const otpEl = c.locator('.otp').first();
      await expectVisible(otpEl);
      otp = (await otpEl.getAttribute('aria-label')).replace(/\D/g, '');
      if (!/^\d{4}$/.test(otp)) throw new Error(`bad OTP ${otp}`);
      order = await api('GET', `/api/admin/orders/${id}`, adminToken);
      const it0 = Number(order.items_total);
      if (Number(order.delivery_fee) !== (it0 <= 250 ? 29 : it0 <= 500 ? 39 : it0 <= 1000 ? 59 : 69)) throw new Error(`₹${it0} order frozen with fee ${order.delivery_fee}`);
      await shot(c, 'customer-order-placed');
    });

    // ---------------------------------------------------------------- shop
    const shops = await api('GET', '/api/admin/shops', adminToken);
    shop = shops.find((s) => s.id === order.shop_id);
    const sctx = await mobile({ latitude: Number(shop.lat), longitude: Number(shop.lng) });
    const s = await sctx.newPage(); watch(s, 'shop');
    await step(`Shop app: ${shop.shop_name} signs in and sees the new order`, async () => {
      await s.goto(URL.shop);
      await s.locator('input[inputmode=numeric]').fill(shop.phone);
      await s.locator('input[type=password]').fill(ACC.shopPassword);
      await s.getByRole('button', { name: 'Sign in', exact: true }).last().click();
      await expectVisible(s.locator('.order-card', { hasText: order.order_no }));
      await shot(s, 'shop-new-order');
    });
    await step('Shop app: accept → order goes to the nearest delivery partners', async () => {
      await s.locator('.order-card', { hasText: order.order_no }).getByRole('button', { name: /Accept/ }).click();
      await expectVisible(s.getByText(/accepted — finding a delivery partner/i));
      const o = await api('GET', `/api/admin/orders/${order.id}`, adminToken);
      if (!o.offers.some((x) => x.status === 'offered')) throw new Error('no partner got an offer');
      order = o;
    });

    // ---------------------------------------------------------------- delivery partner
    const agents = await api('GET', '/api/admin/agents', adminToken);
    agent = agents.find((a) => a.id === order.offers.find((x) => x.status === 'offered').agent_id);
    const actx = await mobile({ latitude: Number(shop.lat) + 0.002, longitude: Number(shop.lng) });
    const a = await actx.newPage(); watch(a, 'agent');
    await step(`Partner app: ${agent.name} signs in and sees the offer with the amount to collect and distance`, async () => {
      await a.goto(URL.agent);
      await a.locator('input[inputmode=numeric]').fill(agent.phone);
      await a.locator('input[type=password]').fill(ACC.agentPassword);
      await a.getByRole('button', { name: 'Sign in', exact: true }).last().click();
      const card = a.locator('.offer', { hasText: shop.shop_name }).filter({ hasText: `₹${Number(order.total)}` });
      await expectVisible(card);
      await shot(a, 'agent-offer');
      await card.getByRole('button', { name: 'Accept order' }).click();
      await expectVisible(a.getByRole('button', { name: /Picked up/ }));
      await shot(a, 'agent-current-trip');
    });
    await step('Shop app: sees the partner coming, marks "Packed & ready"', async () => {
      await s.reload();
      await s.getByRole('tab', { name: /^Preparing/ }).click();
      const card = s.locator('.order-card', { hasText: order.order_no });
      await expectVisible(card.getByText(agent.name));
      await card.getByRole('button', { name: /Packed & ready/ }).click();
      await expectVisible(s.getByText(/Marked as packed/));
      await shot(s, 'shop-packed');
    });
    await step('Partner app: picked up → "UPI received" shows the city QR → customer pays cash instead', async () => {
      await a.getByRole('button', { name: /Picked up/ }).click();
      const deliver = a.getByRole('button', { name: /Choose cash or UPI first/ });
      await expectVisible(deliver);
      if (await deliver.isEnabled()) throw new Error('Delivered button works before choosing cash or UPI');
      await a.getByRole('radio', { name: /UPI received/ }).click();
      await expectVisible(a.getByAltText(/UPI QR to pay/));
      await expectVisible(a.getByText('siddipet.phoolwala@sbi'));
      await a.getByAltText(/UPI QR to pay/).scrollIntoViewIfNeeded();
      await shot(a, 'agent-upi-qr');
      await a.getByRole('radio', { name: /Cash received/ }).click();
      if (await a.getByAltText(/UPI QR to pay/).count()) throw new Error('QR still shown after choosing cash');
    });
    await step('Partner app: enters the customer\'s OTP → "Cash received · Delivered"', async () => {
      const boxes = a.locator('.otp-input input');
      await expectVisible(boxes);
      for (let i = 0; i < 4; i++) await boxes.nth(i).fill(otp[i]);
      await shot(a, 'agent-enter-otp');
      await a.getByRole('button', { name: /Cash received · Delivered/ }).click();
      await expectVisible(a.getByText(new RegExp(`Delivered! ₹${Number(order.total).toLocaleString('en-IN')}(\\.00)? cash collected`)));
      await shot(a, 'agent-delivered');
    });
    await step('Partner app: home shows today\'s cash and UPI separately and the cash to hand over', async () => {
      await expectVisible(a.getByText('Cash to hand over'));
      await expectVisible(a.locator('.today-split .cash-tile'));
      await expectVisible(a.locator('.today-split .upi-tile'));
      const feed = await api('GET', '/api/agent/feed', (await api('POST', '/api/auth/agent/login', null, { phone: agent.phone, password: ACC.agentPassword })).token);
      if (Number(feed.today.cash_orders) < 1) throw new Error('today card has no cash order');
      await shot(a, 'agent-today');
    });
    await step('Customer: order shows Delivered; can rate it', async () => {
      await c.reload();
      await expectVisible(c.getByText(/Delivered/));
      await expectVisible(c.getByRole('button', { name: /Rate this order/ }));
      await shot(c, 'customer-delivered');
      const done = await api('GET', `/api/admin/orders/${order.id}`, adminToken);
      if (done.status !== 'delivered' || done.payment_status !== 'collected') throw new Error(`order is ${done.status}/${done.payment_status}`);
      if (done.collected_via !== 'cash') throw new Error(`paid by ${done.collected_via}, expected cash`);
      if (Number(done.agent_earning) !== 0) throw new Error('Siddipet riders are salaried: partner pay should be ₹0');
      // launch pricing: 0% commission → shop keeps all the flower money, city keeps the delivery charge, head office ₹0
      if (Number(done.commission_amount) !== 0 || Number(done.shop_earning) !== Number(done.items_total)) throw new Error('shop should keep 100% (0% commission)');
      if (Number(done.franchise_earning) !== Number(done.delivery_fee) || Number(done.hq_earning) !== 0) throw new Error(`city ${done.franchise_earning} / HQ ${done.hq_earning}`);
      const it = Number(done.items_total);
      if (Number(done.delivery_fee) !== (it <= 250 ? 29 : it <= 500 ? 39 : it <= 1000 ? 59 : 69)) throw new Error(`₹${it} order charged ₹${done.delivery_fee}`);
    });
    await step('Partner app: earnings tab shows cash and UPI collected', async () => {
      await a.getByRole('link', { name: /Earnings/ }).click();
      await expectVisible(a.getByText('Collected from customers'));
      await expectVisible(a.getByText(/salaried rider/));
      await shot(a, 'agent-earnings');
    });
    await step('Shop app: menu and earnings screens open', async () => {
      await s.getByRole('link', { name: /Menu/ }).click();
      await expectVisible(s.getByText(/Rose Bouquet/));
      await shot(s, 'shop-menu');
      await s.getByRole('link', { name: /Earnings/ }).click();
      await s.waitForTimeout(800);
      await shot(s, 'shop-earnings');
    });

    // ---------------------------------------------------------------- city admin
    const dctx = await desktop();
    const d = await dctx.newPage(); watch(d, 'admin');
    await step('City admin: signs in, dashboard shows today, live map and 7-day chart', async () => {
      await d.goto(URL.admin);
      await d.getByLabel('Work email').fill(ACC.admin.email);
      await d.getByLabel('Password').fill(ACC.admin.password);
      await d.getByRole('button', { name: 'Sign in' }).click();
      await expectVisible(d.getByText('Sales today'));
      await expectVisible(d.locator('.leaflet-container'));
      await shot(d, 'admin-dashboard');
    });
    await step('City admin: orders list and order detail with timeline and money split', async () => {
      await d.getByRole('link', { name: /^Orders/ }).click();
      await d.getByRole('tab', { name: 'All', exact: true }).click();
      await expectVisible(d.getByText(order.order_no));
      await d.getByText(order.order_no).click();
      await expectVisible(d.getByText(/Head office earning/));
      await shot(d, 'admin-order-detail');
      await d.keyboard.press('Escape');
    });
    await step('City admin: pending shop shows documents and approve / reject', async () => {
      await d.getByRole('link', { name: /^Shops/ }).click();
      await d.getByText('Sai Ram Flowers').click();
      await expectVisible(d.getByRole('button', { name: 'Approve' }));
      await expectVisible(d.getByText(/Trade licence/));
      await shot(d, 'admin-shop-review');
      await d.keyboard.press('Escape');
    });
    await step('Shop photo: shop adds its own photo → city admin sees it, warns the shop → customers no longer see it', async () => {
      const fs = await import('node:fs');
      const st = (await api('POST', '/api/auth/shop/login', null, { phone: '9000010003', password: ACC.shopPassword })).token;   // Gulabi Garden Florists
      const item = (await api('GET', '/api/shop/catalog', st)).products.find((p) => p.listed && p.name === 'Rose Petals');
      const fd = new FormData();
      fd.append('file', new Blob([fs.readFileSync(new globalThis.URL('../../backend/seed/images/products/flowers-loose/rose-petals-pack.webp', import.meta.url))], { type: 'image/webp' }), 'photo.webp');
      const up = await (await fetch(`${API}/api/shop/catalog/${item.id}/photo`, { method: 'POST', headers: { authorization: `Bearer ${st}` }, body: fd })).json();
      try {
        const seen = async () => (await api('GET', `/api/public/products/${item.id}?lat=${ACC.customer.lat}&lng=${ACC.customer.lng}`)).shops.find((s) => s.shop_name === 'Gulabi Garden Florists')?.item_photo_url;
        if (await seen() !== up.photo_url) throw new Error('customers should see the shop photo');
        await d.getByRole('link', { name: /^Shops/ }).click();
        await d.getByText('Gulabi Garden Florists').first().click();
        const card = d.locator('.photo-review', { hasText: 'Rose Petals' });
        await expectVisible(card);
        await shot(d, 'admin-shop-photos');
        await card.getByRole('button', { name: /Warn shop/ }).click();
        await d.getByRole('button', { name: 'Flowers look damaged or wilted' }).click();
        await d.getByRole('button', { name: 'Warn shop & hide photo' }).click();
        await expectVisible(d.locator('.photo-review.warned', { hasText: 'Rose Petals' }));
        if (await seen()) throw new Error('a warned photo must be hidden from customers');
        const mine = (await api('GET', '/api/shop/catalog', st)).products.find((p) => p.id === item.id);
        if (mine.photo_warning !== 'Flowers look damaged or wilted') throw new Error('the shop should see the warning');
        await d.keyboard.press('Escape');
      } finally {
        await fetch(`${API}/api/shop/catalog/${item.id}/photo`, { method: 'DELETE', headers: { authorization: `Bearer ${st}` } });   // leave the demo data as it was
      }
    });
    // ---------------------------------------------------------------- "Big pooja? Get your price" (bargaining)
    let pr; let prOrder;
    await step('Customer: Lord Ayyappa banner → God\'s Seasonal Flowers → "Big pooja? Get your price" with 3 pooja lists', async () => {
      await c.goto(URL.customer);
      await c.getByRole('link', { name: /Lord Ayyappa Season Flowers/ }).first().click();
      await c.waitForURL(/\/category\/god-seasonal-flowers/);
      await expectVisible(c.getByText('🪔 Big pooja? Get your price'));
      for (const name of ['Ayyappa Padi Pooja', 'Satyanarayana Vratham', 'Gruhapravesam']) await expectVisible(c.locator('.pooja-card', { hasText: name }));
      await c.getByText(/How does bargaining work\?/).first().click();
      await expectVisible(c.getByText(/Lowest you can offer is 70 %/));
      await shot(c, 'customer-pooja-cards');
    });
    await step('Customer: Ayyappa Padi Pooja list (13 items ready), pick date and time, send — no payment now', async () => {
      await c.locator('.pooja-card', { hasText: 'Ayyappa Padi Pooja' }).click();
      await c.waitForURL(/\/pooja\/ayyappa-padi-pooja/);
      await expectVisible(c.locator('.pooja-list li'));
      const n = await c.locator('.pooja-list li').count();
      if (n !== 13) throw new Error(`expected 13 items, saw ${n}`);
      await c.getByRole('button', { name: 'Add another item' }).click().catch(() => c.getByText('+ Add another item').click());
      await c.getByPlaceholder('Item, e.g. Coconut').fill('Coconuts');
      await c.getByPlaceholder('How many').fill('18');
      await c.getByRole('radio', { name: /Morning \(7–10 am\)/ }).click();
      await shot(c, 'customer-pooja-list');
      await c.getByRole('button', { name: /Send my list — get the price/ }).click();
      await c.waitForURL(/\/price-requests\/\d+/);
      await expectVisible(c.getByText('Waiting for our price'));
      pr = await api('GET', `/api/customer/price-requests/${c.url().split('/').pop()}`, await c.evaluate(() => localStorage.getItem('phoolwala.customer.token')));
      if (pr.items.length !== 13 || pr.extras[0]?.name !== 'Coconuts') throw new Error('the list did not arrive complete');
      await shot(c, 'customer-price-wait');
    });
    await step('City admin: "Price requests" — calls the nearest shop and sends a price', async () => {
      await d.getByRole('link', { name: /Price requests/ }).click();
      await expectVisible(d.getByText(pr.request_no));
      await d.getByText(pr.request_no).click();
      await expectVisible(d.getByText(/Shop you agreed the price with/));
      await expectVisible(d.getByRole('link', { name: /📞 Call/ }));
      const coconut = d.locator('tr', { has: d.locator('input[value="Coconuts"]') });
      await coconut.getByLabel('Price per unit').fill('30');
      await shot(d, 'admin-price-quote');
      await d.getByRole('button', { name: /^Send price ₹/ }).click();
      await expectVisible(d.locator('.modal').getByText(/Price open until/));   // the price went out (48 hours to answer)
      await d.keyboard.press('Escape');
    });
    await step('Customer: sees our price with every item, bargains once (lowest 70 %)', async () => {
      await c.reload();
      await expectVisible(c.getByText('We sent a price'));
      const r = await api('GET', `/api/customer/price-requests/${pr.id}`, await c.evaluate(() => localStorage.getItem('phoolwala.customer.token')));
      pr = r;
      await c.getByRole('button', { name: /Offer my price \(2 chances left\)/ }).click();
      await c.getByLabel('Your price (₹)').fill(String(Number(r.min_counter) - 1));
      if (await c.getByRole('button', { name: /^Send ₹/ }).isEnabled()) throw new Error('below 70 % must not be allowed');
      pr.offer = Math.round((Number(r.min_counter) + Number(r.current_amount)) / 2);
      await c.getByLabel('Your price (₹)').fill(String(pr.offer));
      await shot(c, 'customer-bargain');
      await c.getByRole('button', { name: /^Send ₹/ }).click();
      await expectVisible(c.getByText(/Waiting for our answer/));
    });
    await step('City admin: answers with a 🔒 FINAL price', async () => {
      await d.reload();
      await d.getByText(pr.request_no).click();
      await expectVisible(d.getByText(/The customer offers/));
      pr.final = Math.round((pr.offer + Number(pr.current_amount)) / 2);
      await d.getByLabel(/Price to send/).fill(String(pr.final));
      await d.getByText('🔒 Make this the FINAL price').click();
      await shot(d, 'admin-price-final');
      await d.getByRole('button', { name: /Send FINAL price/ }).click();
      await expectVisible(d.getByText(/You sent the FINAL price/));
      await d.keyboard.press('Escape');
    });
    await step('Customer: final price — no more bargaining; accepts → order placed (cash on delivery)', async () => {
      await c.reload();
      await expectVisible(c.getByText('🔒 Final price').first());
      if (await c.getByRole('button', { name: /Offer my price/ }).count()) throw new Error('bargaining must be closed after a final price');
      await c.getByRole('button', { name: /Accept ₹.* & place order/ }).click();
      await expectVisible(c.getByText(/Price agreed/));
      await shot(c, 'customer-price-agreed');
      const r = await api('GET', `/api/customer/price-requests/${pr.id}`, await c.evaluate(() => localStorage.getItem('phoolwala.customer.token')));
      if (Number(r.current_amount) !== pr.final || !r.order_id) throw new Error('order not placed at the final price');
      prOrder = await api('GET', `/api/admin/orders/${r.order_id}`, adminToken);
      if (prOrder.source !== 'price_request' || prOrder.status !== 'accepted' || Number(prOrder.total) !== pr.final) throw new Error(`order ${prOrder.order_no}: ${prOrder.source} ${prOrder.status} ₹${prOrder.total}`);
      if (prOrder.offers.length || prOrder.agent_id) throw new Error('pooja orders must not be offered to riders automatically');
    });
    await step('City admin: assigns the rider of their choice; rider delivers with the customer\'s OTP', async () => {
      await d.reload();
      await d.getByRole('tab', { name: /Ordered/ }).click();
      await d.getByText(pr.request_no).click();
      await d.getByRole('button', { name: /Assign rider/ }).click();
      await expectVisible(d.getByText(/Choose the delivery partner for this pooja order/));
      if (await d.getByRole('button', { name: 'Send to partners again' }).count()) throw new Error('no automatic offers for pooja orders');
      const sel = d.locator('select', { has: d.locator('option', { hasText: 'Choose a free partner' }) });
      const first = await sel.locator('option').nth(1).getAttribute('value');
      await sel.selectOption(first);
      await shot(d, 'admin-pooja-assign');
      await d.getByRole('button', { name: 'Assign', exact: true }).click();
      await expectVisible(d.getByText(/assigned by admin/));
      await d.keyboard.press('Escape'); await d.keyboard.press('Escape');
      const o = await api('GET', `/api/admin/orders/${prOrder.id}`, adminToken);
      const at = (await api('POST', '/api/auth/agent/login', null, { phone: o.agent_phone, password: ACC.agentPassword })).token;
      const custT = await c.evaluate(() => localStorage.getItem('phoolwala.customer.token'));
      const otpNow = (await api('GET', `/api/customer/orders/${o.id}`, custT)).delivery_otp;
      await api('POST', `/api/agent/orders/${o.id}/pickup`, at);
      await api('POST', `/api/agent/orders/${o.id}/deliver`, at, { otp: otpNow, collected_via: 'cash' });
      await c.goto(`${URL.customer}/orders/${o.id}`);
      await expectVisible(c.getByText(/Pooja order · for/));
      await expectVisible(c.getByText('Bargain discount'));
      await shot(c, 'customer-pooja-delivered');
    });
    // ---------------------------------------------------------------- fruits (same Fruits tab as the live site)
    let fruitOrder;
    await step('Customer: Fruits tab → fruit categories, fruit shops near you, lowest fruit prices', async () => {
      await c.goto(URL.customer);
      await expectVisible(c.getByRole('link', { name: /Fresh fruits are here/ }));     // green banner on the home page, like the live site
      await c.locator('.dept-tabs').getByRole('link', { name: /Fruits/ }).click();
      await c.waitForURL(/\/fruits$/);
      await expectVisible(c.getByRole('heading', { name: 'Fruits' }));
      await expectVisible(c.getByText(/fruit shops? near you/));
      if (!(await c.locator('.dept-tabs .dept-tab-fruits.active').count())) throw new Error('Fruits tab is not lit');
      const cards = await c.locator('.product-card').count();
      if (cards < 30) throw new Error(`only ${cards} fruits shown`);
      const names = (await c.locator('.product-card .product-name').allInnerTexts()).join(' ');
      if (/Rose Bouquet|Rose Garland|Marigold|Jasmine|Lotus/.test(names)) throw new Error('flowers on the Fruits page');   // ("Rose Apple" is a fruit)
      await shot(c, 'customer-fruits');
      await c.locator('.filters').getByRole('button', { name: /Pooja Fruits/ }).click();
      const pooja = (await c.locator('.product-card .product-name').allInnerTexts()).join(' ');
      if (!/Coconut/.test(pooja) || /Kiwi/.test(pooja)) throw new Error(`pooja filter shows: ${pooja}`);
      await c.getByRole('link', { name: /See shops/ }).click();
      await c.waitForURL(/\/shops\?type=fruits/);
      await expectVisible(c.getByText('Sri Venkateswara Fruits'));
      if (await c.getByText('Sri Lakshmi Flowers').count()) throw new Error('flower shop in the fruit shop list');
      if (await c.getByRole('tab', { name: 'Map' }).count()) throw new Error('shops page should show the list only (no map)');
      await shot(c, 'customer-fruit-shops');
    });
    await step('Customer: bananas from the nearest fruit shop → cart → order placed (cash on delivery)', async () => {
      const prod = (await api('GET', `/api/public/catalog?lat=${ACC.customer.lat}&lng=${ACC.customer.lng}`)).products.find((p) => p.name === 'Bananas (Robusta)');
      await c.goto(`${URL.customer}/product/${prod.id}`);
      await expectVisible(c.getByText(/Fruits · sold by fruit shops near you/));
      await c.getByRole('button', { name: 'ADD' }).first().click();
      const ctrl = c.locator('.qty-stepper, .stepper').first();
      if (await ctrl.count()) await ctrl.getByRole('button').last().click().catch(() => {});
      await c.goto(`${URL.customer}/cart`);
      await c.getByRole('button', { name: /Place order · ₹/ }).click();
      await c.waitForURL(/\/orders\/\d+/);
      fruitOrder = await api('GET', `/api/admin/orders/${Number(c.url().split('/').pop())}`, adminToken);
      const fshop = (await api('GET', '/api/admin/shops', adminToken)).find((x) => x.id === fruitOrder.shop_id);
      if (fshop.shop_type !== 'fruits') throw new Error(`order went to ${fshop.shop_name}`);
      fruitOrder.shop = fshop;
      await shot(c, 'customer-fruit-order');
    });
    await step('Fruit shop app: signs in, accepts the fruit order; its menu lists fruits only', async () => {
      const fctx = await mobile({ latitude: Number(fruitOrder.shop.lat), longitude: Number(fruitOrder.shop.lng) });
      const fs2 = await fctx.newPage(); watch(fs2, 'fruit shop');
      await fs2.goto(URL.shop);
      await fs2.locator('input[inputmode=numeric]').fill(fruitOrder.shop.phone);
      await fs2.locator('input[type=password]').fill(ACC.shopPassword);
      await fs2.getByRole('button', { name: 'Sign in', exact: true }).last().click();
      await fs2.locator('.order-card', { hasText: fruitOrder.order_no }).getByRole('button', { name: /Accept/ }).click();
      await expectVisible(fs2.getByText(/accepted — finding a delivery partner/i));
      await shot(fs2, 'fruit-shop-accepted');
      await fs2.getByRole('link', { name: /Menu/ }).click();
      await expectVisible(fs2.getByText('Bananas (Robusta)'));
      if (await fs2.getByText('Rose Bouquet').count()) throw new Error('fruit shop sees flowers');
      await fs2.getByRole('tab', { name: '+ Add items' }).click();
      await expectVisible(fs2.getByText(/You are a fruit shop/));
      await shot(fs2, 'fruit-shop-menu');
      await fctx.close();
      // a rider delivers it like any other order
      const o = await api('GET', `/api/admin/orders/${fruitOrder.id}`, adminToken);
      const off = o.offers.find((x) => x.status === 'offered');
      if (!off) throw new Error('no rider got the fruit order');
      const rider = (await api('GET', '/api/admin/agents', adminToken)).find((x) => x.id === off.agent_id);
      const at = (await api('POST', '/api/auth/agent/login', null, { phone: rider.phone, password: ACC.agentPassword })).token;
      const ft = (await api('POST', '/api/auth/shop/login', null, { phone: fruitOrder.shop.phone, password: ACC.shopPassword })).token;
      const custT = await c.evaluate(() => localStorage.getItem('phoolwala.customer.token'));
      await api('POST', `/api/agent/offers/${o.id}/accept`, at);
      await api('POST', `/api/shop/orders/${o.id}/ready`, ft);
      await api('POST', `/api/agent/orders/${o.id}/pickup`, at);
      await api('POST', `/api/agent/orders/${o.id}/deliver`, at, { otp: (await api('GET', `/api/customer/orders/${o.id}`, custT)).delivery_otp, collected_via: 'cash' });
      await c.goto(`${URL.customer}/orders/${o.id}`);
      await expectVisible(c.getByText(/Delivered/).first());
    });
    // ------------------------------------------------ daily pooja flowers: monthly subscription
    let sub;
    await step('Customer: home shows "Your daily flowers" plan card (has a plan) → /subscribe → choose Small pack, Mon–Sat, 3 months, "call me" → request sent (no payment)', async () => {
      await c.goto(URL.customer);
      const mine = c.locator('.sub-mine').first();
      await expectVisible(mine);
      await mine.scrollIntoViewIfNeeded();
      await shot(c, 'customer-home-my-plan');
      await c.goto(`${URL.customer}/subscribe`);
      await c.getByRole('radio', { name: /Small pack/ }).click();
      await c.getByRole('button', { name: 'Mon – Sat' }).click();
      await c.getByRole('radio', { name: /3 months/ }).click();
      await c.getByText('Please call me before you send the price').click();
      await expectVisible(c.locator('.est-box', { hasText: /mornings · Mon, Tue, Wed, Thu, Fri, Sat/ }));
      await shot(c, 'customer-subscribe-form');
      await c.getByRole('button', { name: /Send my request/ }).click();
      await c.waitForURL(/\/subscriptions\/\d+/);
      await expectVisible(c.getByText('Waiting for our price').first());
      sub = await api('GET', `/api/customer/subscriptions/${c.url().split('/').pop()}`, await c.evaluate(() => localStorage.getItem('phoolwala.customer.token')));
      if (sub.months !== 3 || sub.days_of_week.join() !== '1,2,3,4,5,6' || !sub.call_me) throw new Error('the request did not arrive as chosen');
    });
    await step('City admin: "Daily flower plans" → calls the customer, sends the 3-month price with shop, pack money and rider', async () => {
      await d.getByRole('link', { name: /Daily flower plans/ }).click();
      await expectVisible(d.getByText(sub.sub_no));
      await d.getByText(sub.sub_no).click();
      await expectVisible(d.getByText('The customer asked for a call'));
      await d.getByRole('button', { name: '✓ I called' }).click();
      await expectVisible(d.locator('.modal').getByText(/📞 Called/));
      await d.locator('.modal select').nth(1).selectOption({ index: 1 });
      await shot(d, 'admin-subscription-price');
      await d.getByRole('button', { name: /^Send price ₹/ }).click();
      await expectVisible(d.locator('.modal').getByText('Price sent · waiting to pay'));
      await d.keyboard.press('Escape');
    });
    await step('Customer: sees the price and the city UPI QR, types the UTR → "Checking your payment"', async () => {
      await c.reload();
      await expectVisible(c.getByText('Price ready — please pay').first());
      await expectVisible(c.getByRole('img', { name: /UPI QR to pay/ }));
      await c.getByLabel(/UPI transaction number/).fill('634500112299');
      await shot(c, 'customer-subscription-pay');
      await c.getByRole('button', { name: /I have paid/ }).click();
      await expectVisible(c.getByText(/We are checking your UPI payment \(UTR 634500112299\)/));
    });
    await step('City admin: checks the UTR and activates → 3 months of mornings planned', async () => {
      await d.getByRole('tab', { name: /Price sent \/ paid/ }).click();
      await d.getByText(sub.sub_no).click();
      await expectVisible(d.locator('.modal').getByText(/UTR/));
      await d.getByRole('button', { name: /UPI money received — activate/ }).click();
      await expectVisible(d.locator('.modal').getByText(/Mornings \(\d+\)/));
      await shot(d, 'admin-subscription-active');
      await d.keyboard.press('Escape');
    });
    await step('Customer: active plan shows the mornings; skips one → it moves to the end', async () => {
      await c.reload();
      await expectVisible(c.getByText('Your mornings'));
      const before = await api('GET', `/api/customer/subscriptions/${sub.id}`, await c.evaluate(() => localStorage.getItem('phoolwala.customer.token')));
      c.once('dialog', (dlg) => dlg.accept());
      await c.locator('.sub-cal-cell.can').nth(2).click();
      await expectVisible(c.locator('.sub-cal-cell.st-skipped'));
      const after = await api('GET', `/api/customer/subscriptions/${sub.id}`, await c.evaluate(() => localStorage.getItem('phoolwala.customer.token')));
      if (after.counts.skipped !== 1 || after.counts.left !== before.counts.left || String(after.end_date) <= String(before.end_date)) throw new Error('the skipped day was not added at the end');
      await shot(c, 'customer-subscription-calendar');
    });
    await step('City admin: Shops → "Fruit shops" filter; the new fruit shop waits for approval', async () => {
      await d.getByRole('link', { name: /^Shops/ }).click();
      await d.getByRole('tab', { name: /Fruit shops/ }).click();
      await expectVisible(d.getByText('Sri Venkateswara Fruits'));
      if (await d.getByText('Sri Lakshmi Flowers').count()) throw new Error('flower shop in the fruit filter');
      await d.getByText('Balaji Fruit Stall').click();
      await expectVisible(d.locator('.modal').getByText('🍎 Fruit shop'));
      await expectVisible(d.getByRole('button', { name: 'Approve' }));
      await shot(d, 'admin-fruit-shop-review');
      await d.keyboard.press('Escape');
    });
    await step('City admin: partners, settlements and customers pages', async () => {
      await d.getByRole('link', { name: /Delivery partners/ }).click();
      await expectVisible(d.getByText('Ramesh Goud'));
      await shot(d, 'admin-partners');
      await d.getByRole('link', { name: /Settlements/ }).click();
      await expectVisible(d.getByText('Cash with partners'));
      await shot(d, 'admin-settlements');
      await d.getByRole('link', { name: /Customers/ }).click();
      await expectVisible(d.getByText('Lakshmi Prasanna'));
    });
    await step('City admin: Cash & UPI page — rider-wise rows, all-riders total, today\'s order paid by cash', async () => {
      await d.getByRole('link', { name: /Cash & UPI/ }).click();
      await expectVisible(d.getByText('Rider-wise'));
      await expectVisible(d.getByText(/All riders \(\d+\)/));
      const row = d.locator('tr', { hasText: order.order_no });
      await expectVisible(row.getByText('💵 Cash'));
      await shot(d, 'admin-collections');
      await d.locator('tr', { hasText: agent.name }).first().click();
      await expectVisible(d.getByRole('heading', { name: `${agent.name}'s orders` }));
      await shot(d, 'admin-collections-rider');
    });
    await step('City admin: manager ticks a UPI payment as verified', async () => {
      await d.getByRole('button', { name: 'Show all riders' }).click();
      await d.getByRole('button', { name: '7 days' }).click();
      await d.getByRole('tab', { name: /UPI to verify/ }).click();
      const box = d.getByRole('checkbox', { name: /UPI verified for/ });
      await expectVisible(box);
      const before = await box.count();
      await box.first().click();             // ticks once the server confirms
      await expectVisible(d.getByText(/UPI marked verified/));
      await d.waitForTimeout(800);
      const after = await d.getByRole('checkbox', { name: /UPI verified for/ }).count();
      if (after !== before - 1) throw new Error(`to-verify list went from ${before} to ${after}`);
      await shot(d, 'admin-upi-verify');
    });
    await step('City admin: 30-day report — all reconciliation checks ✅', async () => {
      await d.getByRole('link', { name: /Reports/ }).click();
      await expectVisible(d.getByText('RECONCILIATION CHECKS'));
      const bad = await d.getByText('❌').count();
      const good = await d.getByText(/✅/).count();
      await shot(d, 'admin-reports');
      if (bad || good < 7) throw new Error(`${good} passed / ${bad} failed checks on screen`);
    });
    await step('City admin: settings show the delivery slabs and 0% commission set by head office', async () => {
      await d.getByRole('link', { name: /City settings/ }).click();
      await expectVisible(d.getByText('Up to ₹250:'));
      await expectVisible(d.getByText('Above ₹1,000:'));
      await expectVisible(d.getByText(/launch offer: shops keep 100%/));
      await expectVisible(d.getByText(/City keeps the whole delivery charge/));
      await expectVisible(d.getByText('siddipet.phoolwala@sbi'));
      await shot(d, 'admin-settings');
    });

    // ---------------------------------------------------------------- head office
    const hctx = await desktop();
    const h = await hctx.newPage(); watch(h, 'super');
    await step('Head office: signs in, dashboard across cities', async () => {
      await h.goto(URL.super);
      await h.getByLabel('Email').fill(ACC.super.email);
      await h.getByLabel('Password').fill(ACC.super.password);
      await h.getByRole('button', { name: 'Sign in' }).click();
      await expectVisible(h.getByText('Head office earning today'));
      await expectVisible(h.getByText('Gajwel'));
      await shot(h, 'super-dashboard');
    });
    await step('Head office: Siddipet delivery slabs ₹29–₹69 and 0% commission (editable here)', async () => {
      await h.getByRole('link', { name: /Cities & fees/ }).click();
      const card = h.locator('button.card').filter({ has: h.getByRole('heading', { name: 'Siddipet', exact: true }) });
      await expectVisible(card.getByText('₹29–₹69'));
      await shot(h, 'super-cities');
      await card.click();
      const fees = [1, 2, 3, 4].map((i) => h.getByLabel(`Slab ${i} fee`));
      await expectVisible(fees[0]);
      const got = await Promise.all(fees.map((x) => x.inputValue()));
      if (got.map(Number).join('/') !== '29/39/59/69') throw new Error(`slab fees show ${got.join('/')}`);
      if (Number(await h.getByLabel(/Commission on flowers/).inputValue()) !== 0) throw new Error('commission should be 0%');
      if ((await h.getByLabel('Delivery charge goes to').inputValue()) !== 'franchise') throw new Error('Siddipet should keep the delivery charge');
      if ((await h.getByLabel('City UPI ID').inputValue()) !== 'siddipet.phoolwala@sbi') throw new Error('city UPI ID missing');
      await expectVisible(h.getByText(/customer pays ₹129\.00 · shop ₹100\.00 · partner ₹0\.00 · city ₹29\.00 · head office ₹0\.00/));
      await expectVisible(h.getByText(/customer pays ₹1,269\.00 · shop ₹1,200\.00 · partner ₹0\.00 · city ₹69\.00 · head office ₹0\.00/));
      await shot(h, 'super-city-editor');
      await h.keyboard.press('Escape');
    });
    await step('Head office: reports across cities — all reconciliation checks ✅', async () => {
      await h.getByRole('link', { name: /^Reports/ }).click();
      await expectVisible(h.getByText('RECONCILIATION CHECKS'));
      await expectVisible(h.getByRole('heading', { name: 'Cities' }));
      const bad = await h.getByText('❌').count();
      await shot(h, 'super-reports');
      if (bad) throw new Error(`${bad} failed checks on screen`);
    });
    await step('Head office: Cash & UPI for every city, filter to Gajwel (freelance partners)', async () => {
      await h.getByRole('link', { name: /Cash & UPI/ }).click();
      await h.waitForURL(/\/collections/);
      await h.getByRole('button', { name: '30 days' }).first().click();
      await expectVisible(h.getByText(/All riders \(\d+\)/));
      await expectVisible(h.getByText('Partner pay'));
      await shot(h, 'super-collections');
      await h.getByLabel('City', { exact: true }).selectOption({ label: 'Gajwel (GJW)' });
      await expectVisible(h.getByText('Suresh Naik'));
      await shot(h, 'super-collections-gajwel');
    });
    await step('Head office: admins, catalogue, orders, shops, partners, settings, activity log open', async () => {
      for (const [link, text, name] of [
        [/City admins/, 'siddipet.manager@phoolwala.test', 'super-admins'], [/^Catalogue/, 'Rose Bouquet', 'super-catalog'],
        [/^Orders/, order.order_no, 'super-orders'], [/^Shops/, 'Gajwel Pushpa Vihar', 'super-shops'], [/Delivery partners/, 'Suresh Naik', 'super-partners'],
        [/^Settings/, 'Shop must accept within', 'super-settings'], [/Activity log/, 'approve', 'super-audit'],
      ]) {
        await h.getByRole('link', { name: link }).click();
        if (link.source === '^Orders') await h.getByRole('tab', { name: 'All', exact: true }).click().catch(() => {});
        await expectVisible(h.getByText(text));
        await shot(h, name);
      }
    });
    await step('Head office: catalogue → Fruits (37 fruits with photos; add / edit like flowers)', async () => {
      await h.getByRole('link', { name: /^Catalogue/ }).click();
      await h.getByRole('tab', { name: /Fruits/ }).first().click();
      await expectVisible(h.getByText('Bananas (Robusta)'));
      if (await h.getByText('Rose Bouquet').count()) throw new Error('flowers in the fruits list');
      await expectVisible(h.getByRole('button', { name: '+ New fruit' }));
      await shot(h, 'super-catalog-fruits');
    });
    await step('Head office: "Daily flower plans" across cities, Gajwel filter, and the subscription report', async () => {
      await h.getByRole('link', { name: /Daily flower plans/ }).click();
      await expectVisible(h.getByText(sub.sub_no));
      await h.getByRole('combobox', { name: 'City' }).selectOption({ label: 'Gajwel (GJW)' });
      await expectVisible(h.getByText(/SUB-GJW-/));
      if (await h.getByText(sub.sub_no).count()) throw new Error('Siddipet plan shown under the Gajwel filter');
      await h.getByRole('tab', { name: 'Report' }).click();
      await expectVisible(h.getByText('By city'));
      await shot(h, 'super-subscriptions-report');
    });
  } finally {
    await browser.close();
  }
}

main()
  .catch(() => { process.exitCode = 1; })
  .finally(() => {
    console.log(`\n${results.filter((r) => r.result === 'PASS').length} / ${results.length} UI steps passed · screenshots in tests/ui/screenshots`);
    if (problems.length) { console.log('\nBrowser problems:'); console.table(problems); } else console.log('No browser console errors, crashes or server errors.');
    if (problems.some((p) => p.kind !== 'console')) process.exitCode = 1;
  });
