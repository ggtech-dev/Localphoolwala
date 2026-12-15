import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import { config } from './config.js';
import { query } from './db.js';
import { errorHandler } from './lib/errors.js';
import { PUBLIC_DIR } from './lib/uploads.js';
import { authRouter } from './routes/auth.js';
import { publicRouter } from './routes/public.js';
import { customerRouter } from './routes/customer.js';
import { shopRouter } from './routes/shop.js';
import { agentRouter } from './routes/agent.js';
import { adminRouter } from './routes/admin.js';
import { superRouter } from './routes/super.js';
import { filesRouter } from './routes/files.js';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.use(cors({
    origin: (origin, cb) => cb(null, !origin || config.corsOrigins.includes(origin)),
    credentials: false,
  }));
  app.use(express.json({ limit: '200kb' }));

  // Brute-force protection on sign-in / sign-up
  app.use('/api/auth', rateLimit({ windowMs: 15 * 60 * 1000, limit: config.isProd ? 30 : 1000, standardHeaders: true, legacyHeaders: false,
    message: { error: 'Too many attempts. Please wait 15 minutes and try again.' } }));

  app.get('/api/health', async (_req, res) => {
    await query('SELECT 1');
    res.json({ ok: true, time: new Date().toISOString() });
  });

  app.use('/uploads/public', express.static(PUBLIC_DIR, { maxAge: '7d', fallthrough: false }));
  app.use('/api/auth', authRouter);
  app.use('/api/public', publicRouter);
  app.use('/api/customer', customerRouter);
  app.use('/api/shop', shopRouter);
  app.use('/api/agent', agentRouter);
  app.use('/api/admin', adminRouter);
  app.use('/api/super', superRouter);
  app.use('/api/files', filesRouter);

  app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));
  app.use(errorHandler);
  return app;
}
