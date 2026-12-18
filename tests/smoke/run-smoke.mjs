// Smoke test: opens EVERY screen of all five apps with the demo data and fails on any browser error, crash,
// server error (HTTP 5xx), unexpected 4xx, blank page or page wider than the phone screen.
//
//   npm run build && npm run preview   (apps on 6101–6105)   +   npm run dev:api   (API on 6060)
//   npm run test:smoke
import { chromium } from 'playwright-core';

const URL = { customer: 'http://localhost:6101', shop: 'http://localhost:6102', fruitshop: 'http://localhost:6102', agent: 'http://localhost:6103', admin: 'http://localhost:6104', super: 'http://localhost:6105' };
const API = process.env.API_URL || 'http://localhost:6060';
const SDP = { lat: 18.1052, lng: 78.8478 };
const LOGIN = {
  customer: ['/api/auth/customer/login', { phone: process.env.SMOKE_CUSTOMER_PHONE || '9000030001', password: 'User@1234' }, 'phoolwala.customer.token'],
  shop: ['/api/auth/shop/login', { phone: '9000010001', password: 'Shop@1234' }, 'phoolwala.shop.token'],
  fruitshop: ['/api/auth/shop/login', { phone: '9000010021', password: 'Shop@1234' }, 'phoolwala.shop.token'],   // a fruit shop
  agent: ['/api/auth/agent/login', { phone: process.env.SMOKE_AGENT_PHONE || '9000020001', password: 'Agent@1234' }, 'phoolwala.agent.token'],
  admin: ['/api/auth/admin/login', { email: 'siddipet.manager@phoolwala.test', password: 'Admin@1234' }, 'phoolwala.admin.token'],
  super: ['/api/auth/super/login', { email: process.env.SUPER_ADMIN_EMAIL || 'super@phoolwala.test', password: process.env.SUPER_ADMIN_PASSWORD || 'Super@1234' }, 'phoolwala.super.token'],
};

async function api(method, p, token, body) {
  const res = await fetch(API + p, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${method} ${p} → ${res.status} ${data.error || ''}`);
  return data;
}

const results = [];
async function main() {
  const browser = await chromium.launch({ channel: 'chrome', headless: !process.env.HEADED });
  const tokens = {};
  for (const [app, [p, body]] of Object.entries(LOGIN)) tokens[app] = (await api('POST', p, null, body)).token;

  // what to open
  const catalog = await api('GET', `/api/public/catalog?lat=${SDP.lat}&lng=${SDP.lng}`);
  const shops = await api('GET', `/api/public/shops?lat=${SDP.lat}&lng=${SDP.lng}`);
  const custOrders = await api('GET', '/api/customer/orders', tokens.customer);
  const prs = await api('GET', '/api/customer/price-requests', tokens.customer);
  const subs = await api('GET', '/api/customer/subscriptions', tokens.customer);
  const pooja = await api('GET', '/api/public/pooja-lists');
  const shopList = Array.isArray(shops) ? shops : shops.shops || [];
  const pages = {
    customer: ['/', '/shops', '/shops?type=flowers', '/shops?type=fruits', '/fruits', '/search?q=rose', '/search?q=mamidi', '/cart', '/orders', '/account',
      ...catalog.categories.map((c) => `/category/${c.slug}`),
      ...catalog.products.filter((p) => p.shop_count > 0 && p.department !== 'fruits').slice(0, 25).map((p) => `/product/${p.id}`),
      ...catalog.products.filter((p) => p.shop_count > 0 && p.department === 'fruits').slice(0, 12).map((p) => `/product/${p.id}`),
      ...catalog.products.filter((p) => !p.shop_count).slice(0, 3).map((p) => `/product/${p.id}`),
      ...shopList.map((s) => `/shop/${s.id}`),
      ...pooja.lists.map((l) => `/pooja/${l.slug}`), '/pooja/custom',
      ...prs.map((r) => `/price-requests/${r.id}`),
      '/subscribe', ...subs.map((x) => `/subscriptions/${x.id}`),
      ...custOrders.slice(0, 8).map((o) => `/orders/${o.id}`)],
    shop: ['/', '/menu', '/packs', '/reports', '/profile'],
    fruitshop: ['/', '/menu', '/reports', '/profile'],
    agent: ['/', '/earnings', '/history', '/profile'],
    admin: ['/', '/orders', '/price-requests', '/subscriptions', '/shops', '/partners', '/customers', '/collections', '/settlements', '/reports', '/settings', '/audit'],
    super: ['/', '/franchises', '/admins', '/catalog', '/orders', '/subscriptions', '/shops', '/partners', '/reports', '/collections', '/settings', '/audit'],
  };
  const phone = ['customer', 'shop', 'fruitshop', 'agent'];

  for (const [app, list] of Object.entries(pages)) {
    const ctx = await browser.newContext(phone.includes(app)
      ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, geolocation: { latitude: SDP.lat, longitude: SDP.lng }, permissions: ['geolocation'], locale: 'en-IN', timezoneId: 'Asia/Kolkata' }
      : { viewport: { width: 1366, height: 860 }, locale: 'en-IN', timezoneId: 'Asia/Kolkata' });
    const key = LOGIN[app][2];
    await ctx.addInitScript(([k, t, loc]) => {
      localStorage.setItem(k, t);
      if (loc) localStorage.setItem('phoolwala.location', JSON.stringify(loc));
    }, [key, tokens[app], app === 'customer' ? { ...SDP, label: 'Near Siddipet' } : null]);
    const page = await ctx.newPage();
    let errs = [];
    page.on('console', (m) => { if (m.type() === 'error' && !/tile\.openstreetmap|favicon|ERR_INTERNET_DISCONNECTED/.test(m.text())) errs.push(`console: ${m.text().slice(0, 160)}`); });
    page.on('pageerror', (e) => errs.push(`crash: ${e.message.slice(0, 160)}`));
    page.on('response', (r) => {
      if (!r.url().includes('/api/')) return;
      if (r.status() >= 500) errs.push(`HTTP ${r.status()} ${r.url().replace(API, '')}`);
      else if (r.status() >= 400 && r.status() !== 401) errs.push(`HTTP ${r.status()} ${r.url().replace(/^https?:\/\/[^/]+/, '')}`);
    });
    for (const p of list) {
      errs = [];
      const t = Date.now();
      try {
        await page.goto(URL[app] + p, { waitUntil: 'networkidle', timeout: 30000 });
        await page.waitForTimeout(250);
        const info = await page.evaluate(() => ({
          text: document.body.innerText.trim().length,
          wide: document.documentElement.scrollWidth - window.innerWidth,
          broken: [...document.querySelectorAll('.alert.error, .error-box')].map((x) => x.innerText.trim()).filter(Boolean).slice(0, 2),
          loading: document.querySelectorAll('.loading, .spinner').length,
          signIn: /Sign in to|Work email/.test(document.body.innerText) && !location.pathname.startsWith('/login'),
        }));
        if (info.text < 80) errs.push('page is (almost) empty');
        if (phone.includes(app) && info.wide > 2) errs.push(`page is ${info.wide}px wider than the phone screen`);
        if (info.broken.length) errs.push(`error shown: ${info.broken.join(' | ')}`);
        if (info.signIn && app !== 'customer') errs.push('shows the sign-in screen (session lost)');
      } catch (e) { errs.push(e.message.split('\n')[0]); }
      results.push({ app, page: p, result: errs.length ? 'FAIL' : 'PASS', ms: Date.now() - t, problem: errs.join(' · ').slice(0, 220) });
      console.log(`${errs.length ? '✖' : '✔'} ${app.padEnd(8)} ${p}${errs.length ? `\n   ${errs.join('\n   ')}` : ''}`);
    }
    // fruit shop: the menu lists fruits only (no flowers) and the add-items tab says so
    if (app === 'fruitshop') {
      errs = [];
      await page.goto(`${URL.shop}/menu`, { waitUntil: 'networkidle' });
      const body = await page.evaluate(() => document.body.innerText);
      if (!/Bananas/.test(body)) errs.push('fruit menu does not show bananas');
      if (/Rose Bouquet|Marigold|Jasmine/.test(body)) errs.push('fruit shop menu shows flowers');
      await page.getByRole('tab', { name: '+ Add items' }).click();
      if (!(await page.getByText('You are a fruit shop').count())) errs.push('add-items tab does not say fruit shop');
      results.push({ app, page: 'menu shows fruits only', result: errs.length ? 'FAIL' : 'PASS', ms: 0, problem: errs.join(' · ') });
      console.log(`${errs.length ? '✖' : '✔'} fruitshop menu shows fruits only${errs.length ? `\n   ${errs.join('\n   ')}` : ''}`);
    }
    // customer: the whole home page in Telugu too
    if (app === 'customer') {
      errs = [];
      await page.goto(URL.customer, { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: 'Change language' }).first().click();
      await page.waitForTimeout(400);
      const te = await page.evaluate(() => (document.body.innerText.match(/[ఀ-౿]/g) || []).length);
      if (te < 50) errs.push('Telugu text missing');
      await page.goto(`${URL.customer}/category/god-seasonal-flowers`, { waitUntil: 'networkidle' });
      if (!(await page.getByText('పెద్ద పూజా? మీ ధర తెలుసుకోండి').count())) errs.push('pooja cards not in Telugu');
      await page.goto(`${URL.customer}/fruits`, { waitUntil: 'networkidle' });
      if (!(await page.getByRole('heading', { name: 'పండ్లు' }).count())) errs.push('Fruits page not in Telugu');
      await page.getByRole('button', { name: 'Change language' }).first().click();
      results.push({ app, page: 'Telugu (home + pooja cards + fruits)', result: errs.length ? 'FAIL' : 'PASS', ms: 0, problem: errs.join(' · ') });
      console.log(`${errs.length ? '✖' : '✔'} customer Telugu (home + pooja cards + fruits)${errs.length ? `\n   ${errs.join('\n   ')}` : ''}`);
    }
    await ctx.close();
  }
  await browser.close();
}

main()
  .catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(() => {
    const bad = results.filter((r) => r.result !== 'PASS');
    const byApp = Object.entries(results.reduce((m, r) => { (m[r.app] ||= [0, 0])[r.result === 'PASS' ? 0 : 1]++; return m; }, {})).map(([app, [ok, fail]]) => ({ app, screens: ok + fail, passed: ok, failed: fail }));
    console.log('');
    console.table(byApp);
    if (bad.length) { console.table(bad); process.exitCode = 1; }
    console.log(`${results.length - bad.length} / ${results.length} screens passed`);
  });
