import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { query } from '../../db.js';
import { parse, notFound, badRequest, conflict } from '../../lib/errors.js';
import { requireAdmin } from '../../middleware/auth.js';
import { getSettings } from '../../lib/settings.js';
import { maskAlertSecrets, sendOwnerAlert } from '../../services/ownerAlerts.js';

const router = Router();

// ---------------- Store settings ----------------
router.get('/settings', requireAdmin('staff'), async (req, res) => {
  const settings = await getSettings();
  if (req.admin.role !== 'owner') settings.alerts = maskAlertSecrets(settings.alerts);
  const { rows } = await query('SELECT * FROM departments ORDER BY sort_order');
  res.json({ settings, departments: rows });
});

// ---------------- Order alerts on the owner's phone ----------------
router.post('/alerts/test', requireAdmin('owner'), async (_req, res) => {
  const { alerts } = await getSettings();
  const results = await sendOwnerAlert(`✅ Test from LocalPhoolwala — order alerts work. (${new Date().toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata' })})`, alerts);
  if (!results.length) throw badRequest('Switch on WhatsApp or Telegram and save first');
  res.json({ results });
});

/** Telegram: after the owner presses Start in the bot, list the chats that wrote to it */
router.post('/alerts/telegram-chats', requireAdmin('owner'), async (_req, res) => {
  const { alerts } = await getSettings();
  if (!alerts.telegram_bot_token) throw badRequest('Paste the bot token and save first');
  const r = await fetch(`https://api.telegram.org/bot${alerts.telegram_bot_token}/getUpdates`, { signal: AbortSignal.timeout(10000) }).catch(() => null);
  const j = r ? await r.json().catch(() => ({})) : {};
  if (!j.ok) throw badRequest(`Telegram did not accept the token${j.description ? `: ${j.description}` : ''}`);
  const chats = new Map();
  for (const u of j.result || []) {
    const c = (u.message || u.my_chat_member || u.channel_post)?.chat;
    if (c) chats.set(String(c.id), { id: String(c.id), name: c.title || [c.first_name, c.last_name].filter(Boolean).join(' ') || c.username || 'chat' });
  }
  res.json({ chats: [...chats.values()] });
});

const time = z.string().regex(/^\d{2}:\d{2}$/, 'Use HH:MM');
const settingsSchema = z.object({
  store: z.object({
    name: z.string().trim().min(2).max(80),
    tagline: z.string().trim().max(160).optional().default(''),
    support_phone: z.string().trim().max(30),
    support_whatsapp: z.string().trim().max(30).optional().default(''),
    support_email: z.string().trim().max(120).optional().default(''),
    notice: z.string().trim().max(200).optional().default(''),
  }).optional(),
  hours: z.object({ open_time: time, close_time: time }).refine((h) => h.close_time > h.open_time, 'Closing time must be after opening time').optional(),
  ordering: z.object({
    max_days_ahead: z.coerce.number().int().min(0).max(90),
    max_orders_per_day: z.coerce.number().int().min(1).max(100000),
    asap_enabled: z.boolean(),
    asap_daily_capacity: z.coerce.number().int().min(0).max(10000),
    low_stock_alert: z.boolean().optional().default(true),
    first_order_free_delivery: z.boolean().optional().default(true),
    queue_now_hours: z.coerce.number().int().min(1, 'Now list: at least 1 hour').max(48, 'Now list: at most 48 hours').optional().default(4),
  }).optional(),
  alerts: z.object({
    whatsapp_enabled: z.boolean(),
    whatsapp_phone: z.string().trim().max(20).regex(/^\+?[\d\s]*$/, 'WhatsApp number: digits only, with country code e.g. +91 98765 43210'),
    whatsapp_apikey: z.string().trim().max(40),
    telegram_enabled: z.boolean(),
    telegram_bot_token: z.string().trim().max(100),
    telegram_chat_ids: z.string().trim().max(200),
    on_orders: z.boolean(),
    on_price_requests: z.boolean(),
    on_enquiries: z.boolean(),
    on_reviews: z.boolean().optional().default(true),
  }).refine((a) => !a.whatsapp_enabled || (a.whatsapp_phone.replace(/\D/g, '').length >= 11 && a.whatsapp_apikey), 'WhatsApp alerts need the number with country code (+91…) and the CallMeBot API key')
    .refine((a) => !a.telegram_enabled || a.telegram_bot_token, 'Telegram alerts need the bot token')
    .optional(),
  payments: z.object({
    cod: z.object({ enabled: z.boolean(), label: z.string().trim().min(2).max(40) }),
    upi: z.object({
      enabled: z.boolean(),
      label: z.string().trim().min(2).max(40),
      upi_id: z.string().trim().max(80),
      payee_name: z.string().trim().max(80),
      instructions: z.string().trim().max(400),
    }),
  }).optional(),
});

router.put('/settings', requireAdmin('owner'), async (req, res) => {
  const b = parse(settingsSchema, req.body);
  if (b.payments && !b.payments.cod.enabled && !b.payments.upi.enabled) throw badRequest('Keep at least one payment method enabled');
  for (const [key, value] of Object.entries(b)) {
    if (value === undefined) continue;
    await query(
      `INSERT INTO settings (key, value, updated_at) VALUES ($1, $2, now())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
      [key, JSON.stringify(value)],
    );
  }
  res.json(await getSettings());
});

/** Enable / disable the Fruits tab (Phase 2) */
router.put('/departments/:code', requireAdmin('owner'), async (req, res) => {
  const b = parse(z.object({ is_enabled: z.boolean() }), req.body);
  if (req.params.code === 'flowers' && !b.is_enabled) throw badRequest('Flowers is the main store and cannot be switched off');
  const { rows } = await query('UPDATE departments SET is_enabled = $2 WHERE code = $1 RETURNING *', [req.params.code, b.is_enabled]);
  if (!rows[0]) throw notFound('Department not found');
  res.json(rows[0]);
});

// ---------------- Admin users (owner only) ----------------
router.get('/admin-users', requireAdmin('owner'), async (_req, res) => {
  const { rows } = await query('SELECT id, email, name, role, is_active, last_login_at, created_at FROM admin_users ORDER BY created_at');
  res.json(rows);
});

router.post('/admin-users', requireAdmin('owner'), async (req, res) => {
  const b = parse(
    z.object({
      email: z.string().trim().toLowerCase().email(),
      name: z.string().trim().min(2).max(80),
      role: z.enum(['owner', 'manager', 'staff']),
      password: z.string().min(8, 'Password must have at least 8 characters').max(100),
    }),
    req.body,
  );
  const exists = await query('SELECT 1 FROM admin_users WHERE email = $1', [b.email]);
  if (exists.rows.length) throw conflict('An admin with this email already exists');
  const { rows } = await query(
    'INSERT INTO admin_users (email, name, role, password_hash) VALUES ($1, $2, $3, $4) RETURNING id, email, name, role, is_active',
    [b.email, b.name, b.role, await bcrypt.hash(b.password, 12)],
  );
  res.status(201).json(rows[0]);
});

router.patch('/admin-users/:id', requireAdmin('owner'), async (req, res) => {
  const id = Number(req.params.id);
  const b = parse(
    z.object({
      name: z.string().trim().min(2).max(80).optional(),
      role: z.enum(['owner', 'manager', 'staff']).optional(),
      is_active: z.boolean().optional(),
      password: z.string().min(8).max(100).optional(),
    }),
    req.body,
  );
  if (id === req.admin.id && (b.is_active === false || (b.role && b.role !== 'owner'))) {
    throw badRequest('You cannot deactivate or demote your own account');
  }
  const { rows } = await query(
    `UPDATE admin_users SET name = COALESCE($2, name), role = COALESCE($3, role), is_active = COALESCE($4, is_active),
            password_hash = COALESCE($5, password_hash)
      WHERE id = $1 RETURNING id, email, name, role, is_active`,
    [id, b.name ?? null, b.role ?? null, b.is_active ?? null, b.password ? await bcrypt.hash(b.password, 12) : null],
  );
  if (!rows[0]) throw notFound('Admin not found');
  res.json(rows[0]);
});

// ---------------- Customers ----------------
router.get('/customers', requireAdmin('manager'), async (req, res) => {
  const params = [];
  let where = '';
  if (req.query.q) {
    params.push(`%${req.query.q}%`);
    where = 'WHERE c.phone ILIKE $1 OR c.name ILIKE $1';
  }
  const { rows } = await query(
    `SELECT c.id, c.phone, c.name, c.email, c.created_at,
            COUNT(o.id)::int AS orders,
            COALESCE(SUM(o.total) FILTER (WHERE o.status = 'delivered'), 0) AS lifetime_value,
            MAX(o.created_at) AS last_order_at
       FROM customers c LEFT JOIN orders o ON o.customer_id = c.id
      ${where} GROUP BY c.id ORDER BY last_order_at DESC NULLS LAST LIMIT 200`,
    params,
  );
  res.json(rows);
});

router.get('/customers/:id', requireAdmin('manager'), async (req, res) => {
  const id = Number(req.params.id);
  const { rows } = await query('SELECT id, phone, name, email, preferred_language, created_at FROM customers WHERE id = $1', [id]);
  if (!rows[0]) throw notFound('Customer not found');
  const [addresses, orders] = await Promise.all([
    query('SELECT * FROM addresses WHERE customer_id = $1', [id]),
    query('SELECT id, order_number, status, total, delivery_date, created_at FROM orders WHERE customer_id = $1 ORDER BY created_at DESC LIMIT 50', [id]),
  ]);
  res.json({ ...rows[0], addresses: addresses.rows, orders: orders.rows });
});

export default router;
