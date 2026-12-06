import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import helmet from 'helmet';
import multer from 'multer';
import { config } from './config.js';
import { UPLOAD_ROOT } from './lib/uploads.js';
import { HttpError } from './lib/errors.js';
import { serveWebApps } from './web.js';
import publicRoutes from './routes/public.js';
import customerRoutes from './routes/customer.js';
import priceRequestRoutes from './routes/priceRequests.js';
import adminAuth from './routes/admin/auth.js';
import adminOrders from './routes/admin/orders.js';
import adminCatalog from './routes/admin/catalog.js';
import adminDelivery from './routes/admin/delivery.js';
import adminEnquiries from './routes/admin/enquiries.js';
import adminReports from './routes/admin/reports.js';
import adminSettings from './routes/admin/settings.js';
import adminBanners from './routes/admin/banners.js';
import adminPriceRequests from './routes/admin/priceRequests.js';
import adminReviews from './routes/admin/reviews.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.use(
    cors({
      origin(origin, cb) {
        // Same-origin / server-to-server requests have no Origin header
        if (!origin || config.corsOrigins.includes(origin)) return cb(null, true);
        cb(new HttpError(403, 'Origin not allowed'));
      },
    }),
  );
  app.use(express.json({ limit: '200kb' }));

  // Pictures that ship with the code (e.g. deity pictures for festival banners) — same safety headers as uploads
  app.use(
    '/media',
    express.static(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'media'), {
      maxAge: '7d',
      fallthrough: false,
      setHeaders(res) {
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'");
      },
    }),
  );

  // Uploaded images: served as static files that can never run scripts
  app.use(
    '/uploads',
    express.static(UPLOAD_ROOT, {
      maxAge: '7d',
      fallthrough: false,
      setHeaders(res) {
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'");
      },
    }),
  );

  // ---- Customer-facing API ----
  app.use('/api', publicRoutes);
  app.use('/api', customerRoutes);
  app.use('/api', priceRequestRoutes);

  // ---- Admin API: every route below checks the admin token and role ----
  for (const r of [adminAuth, adminOrders, adminCatalog, adminDelivery, adminEnquiries, adminReports, adminSettings, adminBanners, adminPriceRequests, adminReviews]) {
    app.use('/api/admin', r);
  }

  app.use('/api', (_req, _res, next) => next(new HttpError(404, 'API route not found')));

  // ---- Docker / production: the shop and the admin pages from this same container ----
  if (config.webDist) serveWebApps(app, config.webDist);

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, _next) => {
    if (err instanceof multer.MulterError) {
      return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'Image must be 5 MB or smaller' : err.message });
    }
    if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON body' });
    if (err?.status === 404 && (req.path.startsWith('/uploads') || req.path.startsWith('/media'))) return res.status(404).end();
    const status = err.status || 500;
    if (status >= 500) console.error(`[error] ${req.method} ${req.originalUrl}`, err);
    res.status(status).json({
      error: status >= 500 ? 'Something went wrong. Please try again.' : err.message,
      ...(err.details ? { details: err.details } : {}),
    });
  });

  return app;
}
