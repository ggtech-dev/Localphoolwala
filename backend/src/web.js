// Production (Docker): the same container also serves the two built web apps, chosen by host name —
//   admin.<domain>  → admin-web/dist      everything else → customer-web/dist
// Enabled only when WEB_DIST is set (the Dockerfile sets it). In development Vite serves the apps.
import path from 'node:path';
import fs from 'node:fs';
import express from 'express';

export function serveWebApps(app, webDist) {
  const sites = {
    shop: path.join(webDist, 'shop'),
    admin: path.join(webDist, 'admin'),
  };
  for (const dir of Object.values(sites)) {
    if (!fs.existsSync(path.join(dir, 'index.html'))) throw new Error(`[web] ${dir}/index.html not found — build the web apps first`);
  }

  // index.html / service worker / manifest must always be checked again, so a new version reaches phones at once;
  // hashed files in /assets never change, so they can be kept for a year.
  const setHeaders = (res, filePath) => {
    const name = path.basename(filePath);
    if (name === 'index.html' || name === 'sw.js' || name.endsWith('.webmanifest')) res.setHeader('Cache-Control', 'no-cache');
    else if (filePath.includes(`${path.sep}assets${path.sep}`)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    else res.setHeader('Cache-Control', 'public, max-age=86400');
  };
  const statics = Object.fromEntries(Object.entries(sites).map(([k, dir]) => [k, express.static(dir, { index: false, setHeaders })]));
  const siteFor = (req) => (/^admin\./i.test(req.hostname || '') ? 'admin' : 'shop');

  app.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    statics[siteFor(req)](req, res, next);
  });

  // Single-page apps: any other page address gets index.html (React Router shows the page)
  app.use((req, res, next) => {
    if ((req.method !== 'GET' && req.method !== 'HEAD') || path.extname(req.path)) return next();
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.join(sites[siteFor(req)], 'index.html'));
  });
}
