// Phone app icons for the shop, rider, city admin and head office apps (the customer app has its own set).
// Renders each app's public/logo.svg with the installed Chrome into the PNG sizes phones need:
//   icons/icon-192.png, icons/icon-512.png        Android / Samsung / desktop install ("any")
//   icons/maskable-512.png                        Android adaptive (round / squircle) icons — logo inside the safe zone
//   icons/apple-touch-icon.png (180)              iPhone / iPad "Add to Home Screen"
//   icons/favicon-32.png                          browser tab
//
//   node scripts/make-app-icons.mjs
import { chromium } from 'playwright-core';
import { readFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
// each app keeps the same flower but gets its own colour and word, so two installed apps are easy to tell apart
const APPS = {
  shop: { from: '#15803d', to: '#14532d', word: 'SHOP' },
  agent: { from: '#2563eb', to: '#1e3a8a', word: 'RIDER' },
  admin: { from: '#c2410c', to: '#7c2d12', word: 'ADMIN' },
  superadmin: { from: '#44403c', to: '#1c1917', word: 'HQ' },
};
/** full-bleed square icon (phones round the corners themselves); scale < 1 keeps everything inside the maskable safe zone */
function iconSvg(logo, { from, to, word }, scale = 1) {
  const flower = logo.match(/<g transform="translate\(32 32\) scale\(1\)">([\s\S]*)<\/g><\/svg>/)[1];
  const k = scale;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient></defs>
    <rect width="64" height="64" fill="url(#g)"/>
    <g transform="translate(32 ${32 - 6 * k}) scale(${0.82 * k})">${flower}</g>
    <text x="32" y="${32 + 22 * k}" text-anchor="middle" font-family="Poppins, Segoe UI, Arial, sans-serif" font-weight="700"
      font-size="${(word.length > 4 ? 8 : 9) * k}" letter-spacing="${0.6 * k}" fill="#fff">${word}</text></svg>`;
}

const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage();
for (const [app, look] of Object.entries(APPS)) {
  const dir = path.join(ROOT, 'apps', app, 'public', 'icons');
  mkdirSync(dir, { recursive: true });
  const logo = readFileSync(path.join(ROOT, 'apps', app, 'public', 'logo.svg'), 'utf8');
  const uri = (scale) => `data:image/svg+xml;base64,${Buffer.from(iconSvg(logo, look, scale)).toString('base64')}`;
  const shot = async (size, file, { maskable = false } = {}) => {
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(`<html><body style="margin:0"><img src="${uri(maskable ? 0.78 : 1)}" style="width:${size}px;height:${size}px;display:block"></body></html>`);
    await page.waitForFunction(() => document.images[0].complete);
    await page.screenshot({ path: path.join(dir, file) });
  };
  await shot(192, 'icon-192.png');
  await shot(512, 'icon-512.png');
  await shot(512, 'maskable-512.png', { maskable: true });
  await shot(180, 'apple-touch-icon.png');
  await shot(32, 'favicon-32.png');
  console.log(`• ${app}: icons written`);
}
await browser.close();
