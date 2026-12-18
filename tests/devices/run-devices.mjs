// Phones, tablets, computers and browsers + "install as an app" (PWA) check for all five apps.
//
//   apps on 6101–6105 and the API on 6060 (npm run dev), demo data loaded
//   npm run test:devices
//
// 1. Install check (Chrome and Edge): every app's manifest, PNG icons (192 / 512 / maskable / iPhone 180), service worker,
//    and Chrome's own installability verdict (DevTools "Page.getInstallabilityErrors" — the same check behind the
//    Install button on Android, Samsung Internet and computers).
// 2. Screens: the main screens of every app on iPhone SE / iPhone 15 Pro / iPad mini (Safari identity), Pixel 7 (Android
//    Chrome), Galaxy S23 (Samsung Internet identity), Galaxy S9+, Galaxy Tab S4, a 1366 laptop and a 1920 monitor —
//    fails on any browser error, crash, server error, blank page or page wider than the screen.
// 3. iPhone: the shop / rider / admin apps show "Share → Add to Home Screen" steps; the customer site shows its own banner.
//
// Note: phone checks run in Chrome/Edge with each phone's screen size, touch, pixel density and browser identity.
// They catch layout problems; they do not replace one real check in Safari on a real iPhone before launch.
import { chromium, devices } from 'playwright-core';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SHOTS = path.join(HERE, 'screenshots');
mkdirSync(SHOTS, { recursive: true });
const API = process.env.API_URL || 'http://localhost:6060';
const URL = { customer: 'http://localhost:6101', shop: 'http://localhost:6102', agent: 'http://localhost:6103', admin: 'http://localhost:6104', super: 'http://localhost:6105' };
const SDP = { lat: 18.1052, lng: 78.8478 };
const LOGIN = {
  customer: ['/api/auth/customer/login', { phone: process.env.SMOKE_CUSTOMER_PHONE || '9000030001', password: 'User@1234' }, 'phoolwala.customer.token'],
  shop: ['/api/auth/shop/login', { phone: '9000010001', password: 'Shop@1234' }, 'phoolwala.shop.token'],
  agent: ['/api/auth/agent/login', { phone: process.env.SMOKE_AGENT_PHONE || '9000020001', password: 'Agent@1234' }, 'phoolwala.agent.token'],
  admin: ['/api/auth/admin/login', { email: 'siddipet.manager@phoolwala.test', password: 'Admin@1234' }, 'phoolwala.admin.token'],
  super: ['/api/auth/super/login', { email: process.env.SUPER_ADMIN_EMAIL, password: process.env.SUPER_ADMIN_PASSWORD }, 'phoolwala.super.token'],
};
const PAGES = {
  customer: ['/', '/category/daily-pooja', '/fruits', '/pooja', '/pooja?tab=kits', '/shops', '/cart', '/orders', '/subscribe', '/account'],
  shop: ['/', '/menu', '/packs', '/reports', '/profile'],
  agent: ['/', '/earnings', '/history', '/profile'],
  admin: ['/', '/orders', '/subscriptions', '/reports', '/collections'],
  super: ['/', '/franchises', '/reports', '/subscriptions'],
};
const SAMSUNG_UA = 'Mozilla/5.0 (Linux; Android 14; SM-S911B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/25.0 Chrome/121.0.0.0 Mobile Safari/537.36';
const DEVICES = [
  { name: 'iPhone SE (Safari)', kind: 'phone', opts: devices['iPhone SE'] },
  { name: 'iPhone 15 Pro (Safari)', kind: 'phone', opts: devices['iPhone 15 Pro'] },
  { name: 'Pixel 7 (Android Chrome)', kind: 'phone', opts: devices['Pixel 7'] },
  { name: 'Galaxy S23 (Samsung Internet)', kind: 'phone', opts: { viewport: { width: 360, height: 780 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, userAgent: SAMSUNG_UA } },
  { name: 'Galaxy S9+ (Android Chrome)', kind: 'phone', opts: devices['Galaxy S9+'] },
  { name: 'iPad mini (Safari)', kind: 'tablet', opts: devices['iPad Mini'] },
  { name: 'Galaxy Tab S4 (Android)', kind: 'tablet', opts: devices['Galaxy Tab S4'] },
  { name: 'Laptop 1366', kind: 'desktop', opts: { viewport: { width: 1366, height: 768 } } },
  { name: 'Monitor 1920', kind: 'desktop', opts: { viewport: { width: 1920, height: 1080 } } },
];
// which apps are checked on which kind of screen (everyone may open any app on a phone; head office mostly on computers)
const APPS_ON = { phone: ['customer', 'shop', 'agent', 'admin', 'super'], tablet: ['customer', 'shop', 'agent', 'admin', 'super'], desktop: ['customer', 'admin', 'super', 'shop'] };
const BROWSERS = [{ name: 'Chrome', channel: 'chrome' }, { name: 'Edge', channel: 'msedge' }];

const results = [];
const add = (area, name, ok, detail = '') => { results.push({ area, name, ok, detail: String(detail).slice(0, 160) }); if (!ok) console.log(`  ✖ ${area} · ${name} ${detail}`); };

async function api(p, body) {
  const res = await fetch(API + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const d = await res.json(); if (!res.ok) throw new Error(`${p} → ${res.status} ${d.error}`); return d;
}
/** width × height of a PNG from its header */
async function pngSize(url) {
  const res = await fetch(url); if (!res.ok) return null;
  const b = Buffer.from(await res.arrayBuffer());
  if (b.readUInt32BE(0) !== 0x89504e47) return null;
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
}

async function installCheck(channel, bname, tokens) {
  for (const [app, base] of Object.entries(URL)) {
    const area = `Install · ${bname} · ${app}`;
    const html = await (await fetch(base)).text();
    const man = await (await fetch(`${base}/manifest.webmanifest`)).json().catch(() => null);
    add(area, 'manifest: name, short name, start page, standalone, theme colour', !!(man && man.name && man.short_name && man.start_url && man.display === 'standalone' && man.theme_color), man ? '' : 'manifest missing');
    const icons = man?.icons || [];
    for (const [want, purpose] of [[192, 'any'], [512, 'any'], [512, 'maskable']]) {
      const ic = icons.find((i) => i.sizes === `${want}x${want}` && (i.purpose || 'any').split(' ').includes(purpose) && i.type === 'image/png');
      const size = ic ? await pngSize(base + ic.src) : null;
      add(area, `PNG icon ${want}×${want} (${purpose})`, !!size && size[0] === want && size[1] === want, size ? size.join('×') : 'missing');
    }
    const apple = html.match(/rel="apple-touch-icon" href="([^"]+)"/)?.[1];
    const asz = apple ? await pngSize(base + apple) : null;
    add(area, 'iPhone home-screen icon 180×180', !!asz && asz[0] === 180, asz ? asz.join('×') : 'missing');
    add(area, 'phone tags: viewport, theme colour, iPhone app title', /name="viewport"/.test(html) && /name="theme-color"/.test(html) && /apple-mobile-web-app-title/.test(html));
    // Chrome's own verdict, with the service worker running. A normal (not incognito) profile: browsers never offer
    // "Install" in incognito windows, and Playwright's ordinary contexts are incognito.
    const dir = mkdtempSync(path.join(os.tmpdir(), 'pw-install-'));
    const ctx = await chromium.launchPersistentContext(dir, { channel, ...devices['Pixel 7'], serviceWorkers: 'allow' });
    await ctx.addInitScript(([k, t]) => localStorage.setItem(k, t), [LOGIN[app][2], tokens[app]]);
    const page = ctx.pages()[0] || await ctx.newPage();
    await page.goto(base, { waitUntil: 'load' });
    const sw = await page.evaluate(async () => {
      if (!('serviceWorker' in navigator)) return 'no support';
      const r = await Promise.race([navigator.serviceWorker.ready.then((x) => x.active?.state || 'ready'), new Promise((res) => setTimeout(() => res('timeout'), 8000))]);
      return r;
    });
    add(area, 'service worker running', ['activated', 'activating', 'ready'].includes(sw), sw);
    const cdp = await ctx.newCDPSession(page);
    const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors');
    add(area, `${bname} says the app can be installed`, installabilityErrors.length === 0, installabilityErrors.map((e) => e.errorId).join(', '));
    await ctx.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

async function screens(browser, bname, tokens, deviceList) {
  for (const d of deviceList) {
    for (const app of APPS_ON[d.kind]) {
      const ctx = await browser.newContext({ ...d.opts, locale: 'en-IN', timezoneId: 'Asia/Kolkata', geolocation: { latitude: SDP.lat, longitude: SDP.lng }, permissions: ['geolocation'] });
      await ctx.addInitScript(([k, t, loc]) => { localStorage.setItem(k, t); if (loc) localStorage.setItem('phoolwala.location', JSON.stringify(loc)); },
        [LOGIN[app][2], tokens[app], app === 'customer' ? { ...SDP, label: 'Near Siddipet' } : null]);
      const page = await ctx.newPage();
      let errs = [];
      page.on('console', (m) => { if (m.type() === 'error' && !/tile\.openstreetmap|favicon/.test(m.text())) errs.push(`console: ${m.text().slice(0, 120)}`); });
      page.on('pageerror', (e) => errs.push(`crash: ${e.message.slice(0, 120)}`));
      page.on('response', (r) => { if (r.url().includes('/api/') && r.status() >= 500) errs.push(`HTTP ${r.status()} ${r.url()}`); });
      let bad = []; let n = 0;
      for (const p of PAGES[app]) {
        errs = [];
        await page.goto(URL[app] + p, { waitUntil: 'load' }).catch((e) => errs.push(`load: ${e.message.slice(0, 80)}`));
        await page.waitForTimeout(1200);
        const m = await page.evaluate(() => {
          const w = document.documentElement.clientWidth;
          // anything sticking out past the right edge (ignoring off-screen drawers, carousels and hidden elements)
          const wide = [...document.querySelectorAll('body *')].filter((el) => {
            const r = el.getBoundingClientRect(); if (!r.width || !r.height) return false;
            const cs = getComputedStyle(el); if (cs.position === 'fixed' || cs.visibility === 'hidden') return false;
            for (let a = el.parentElement; a; a = a.parentElement) { const o = getComputedStyle(a).overflowX; if (o === 'auto' || o === 'scroll' || o === 'hidden') return false; }
            return r.right > w + 2;
          }).slice(0, 3).map((el) => `${el.tagName.toLowerCase()}.${[...el.classList].slice(0, 2).join('.')}`);
          return { overflow: document.documentElement.scrollWidth - w, wide, text: document.body.innerText.trim().length };
        });
        const problems = [...errs];
        if (m.overflow > 2) problems.push(`page ${m.overflow}px wider than the screen (${m.wide.join(', ')})`);
        if (m.text < 40) problems.push('blank page');
        if (problems.length) bad.push(`${p}: ${problems.join('; ')}`);
        if (n++ === 0 && bname === 'Chrome') await page.screenshot({ path: path.join(SHOTS, `${d.name.replace(/[^a-z0-9]+/gi, '-')}-${app}.png`) });
      }
      add(`Screens · ${bname} · ${d.name}`, `${app}: ${PAGES[app].length} screens`, bad.length === 0, bad.join(' | '));
      await ctx.close();
    }
  }
}

async function iphoneInstallSteps(browser, tokens) {
  for (const app of ['shop', 'agent', 'admin']) {
    const ctx = await browser.newContext({ ...devices['iPhone 15 Pro'] });
    await ctx.addInitScript(([k, t]) => { localStorage.setItem(k, t); localStorage.removeItem('pw_install_closed_at'); }, [LOGIN[app][2], tokens[app]]);
    const page = await ctx.newPage();
    await page.goto(URL[app], { waitUntil: 'load' }); await page.waitForTimeout(1500);
    const strip = page.locator('.install-strip');
    const shown = await strip.isVisible().catch(() => false);
    let steps = false;
    if (shown) {
      try { await strip.getByRole('button', { name: 'Install' }).click({ timeout: 5000 }); steps = await strip.getByText('Add to Home Screen').isVisible(); }
      catch (e) { steps = false; }
    }
    add('iPhone install steps', `${app}: "Install" strip shows Share → Add to Home Screen`, shown && steps, shown ? '' : 'strip not shown');
    if (app === 'shop') await page.screenshot({ path: path.join(SHOTS, 'iphone-install-steps-shop.png') });
    await ctx.close();
  }
  const ctx = await browser.newContext({ ...devices['iPhone 15 Pro'] });
  await ctx.addInitScript((loc) => localStorage.setItem('phoolwala.location', JSON.stringify(loc)), { ...SDP, label: 'Near Siddipet' });
  const page = await ctx.newPage();
  await page.goto(URL.customer, { waitUntil: 'load' }); await page.waitForTimeout(2000);
  add('iPhone install steps', 'customer site: install banner shown on iPhone', await page.locator('.install-banner').isVisible().catch(() => false));
  await ctx.close();
}

async function main() {
  const tokens = {};
  for (const [app, [p, body]] of Object.entries(LOGIN)) tokens[app] = (await api(p, body)).token;
  for (const b of BROWSERS) {
    let browser;
    try { browser = await chromium.launch({ channel: b.channel }); } catch (e) { add(`Browser ${b.name}`, 'starts', false, e.message.split('\n')[0]); continue; }
    console.log(`• ${b.name} ${browser.version()}`);
    await installCheck(b.channel, b.name, tokens);
    // Chrome: every device; Edge: computers + one Android and one Samsung phone
    await screens(browser, b.name, tokens, b.name === 'Chrome' ? DEVICES : DEVICES.filter((d) => d.kind === 'desktop' || /Pixel|S23/.test(d.name)));
    if (b.name === 'Chrome') await iphoneInstallSteps(browser, tokens);
    await browser.close();
  }
  const areas = [...new Set(results.map((r) => r.area.split(' · ').slice(0, 2).join(' · ')))];
  console.table(areas.map((a) => { const rs = results.filter((r) => r.area.startsWith(a)); return { area: a, checks: rs.length, passed: rs.filter((r) => r.ok).length, result: rs.every((r) => r.ok) ? 'PASS' : 'FAIL' }; }));
  const failed = results.filter((r) => !r.ok);
  if (failed.length) { console.log('Failed:'); console.table(failed); }
  console.log(`${results.length - failed.length} / ${results.length} checks passed · screenshots in tests/devices/screenshots`);
  if (failed.length) process.exitCode = 1;
}
main().catch((e) => { console.error(`✗ ${e.message}`); process.exitCode = 1; });
