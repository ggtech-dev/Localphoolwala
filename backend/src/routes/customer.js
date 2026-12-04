import { Router } from 'express';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { query, withTransaction } from '../db.js';
import { config } from '../config.js';
import { parse, badRequest, notFound, conflict, HttpError } from '../lib/errors.js';
import { requireCustomer, optionalCustomer, signCustomerToken } from '../middleware/auth.js';
import { imageUpload, saveImage } from '../lib/uploads.js';
import { todayIST } from '../lib/time.js';
import { broadcastAdmin } from '../lib/events.js';
import {
  placeOrderSchema, placeOrder, loadOrder, changeOrderStatus, addHistory, addressSchema, cartItemSchema, priceCart, stripInternal,
} from '../services/orders.js';

const router = Router();

/** Normalise to the 10-digit mobile number */
function normalisePhone(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  const ten = digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : digits;
  if (!/^[6-9]\d{9}$/.test(ten)) throw badRequest('Enter a valid 10-digit Indian mobile number');
  return ten;
}

// ---------------------------------------------------------------------------
// OTP sign-in (asked for only at checkout / account)
// ---------------------------------------------------------------------------
// Per-IP limits (per-phone limits: 30 s resend cooldown and 5 wrong tries per code)
const otpRequestLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many codes requested. Please wait a few minutes.' } });
const otpVerifyLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many attempts. Please wait a few minutes.' } });

router.post('/auth/otp/request', otpRequestLimiter, async (req, res) => {
  const phone = normalisePhone(req.body?.phone);
  const recent = await query(`SELECT 1 FROM otp_codes WHERE phone = $1 AND created_at > now() - interval '30 seconds'`, [phone]);
  if (recent.rows.length) throw new HttpError(429, 'Please wait 30 seconds before requesting another code');
  const code = String(crypto.randomInt(100000, 1000000));
  await query(`INSERT INTO otp_codes (phone, code_hash, expires_at) VALUES ($1, $2, now() + interval '10 minutes')`, [phone, await bcrypt.hash(code, 8)]);
  // SMS provider integration point: send `code` to `phone` here.
  if (config.otpDevMode) console.log(`[otp] ${phone} → ${code}`);
  res.json({ sent: true, phone, ...(config.otpDevMode ? { dev_code: code } : {}) });
});

router.post('/auth/otp/verify', otpVerifyLimiter, async (req, res) => {
  const phone = normalisePhone(req.body?.phone);
  const code = String(req.body?.code || '').trim();
  if (!/^\d{6}$/.test(code)) throw badRequest('Enter the 6-digit code');
  const { rows } = await query(
    `SELECT * FROM otp_codes WHERE phone = $1 AND consumed_at IS NULL AND expires_at > now() ORDER BY created_at DESC LIMIT 1`,
    [phone],
  );
  const otp = rows[0];
  if (!otp) throw badRequest('Code expired. Please request a new one.');
  if (otp.attempts >= 5) throw badRequest('Too many wrong attempts. Please request a new code.');
  if (!(await bcrypt.compare(code, otp.code_hash))) {
    await query('UPDATE otp_codes SET attempts = attempts + 1 WHERE id = $1', [otp.id]);
    throw badRequest('That code is not correct');
  }
  await query('UPDATE otp_codes SET consumed_at = now() WHERE id = $1', [otp.id]);
  const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 80) || null : null;
  const { rows: [customer] } = await query(
    `INSERT INTO customers (phone, name) VALUES ($1, $2)
     ON CONFLICT (phone) DO UPDATE SET name = COALESCE(customers.name, EXCLUDED.name)
     RETURNING id, phone, name, email, preferred_language`,
    [phone, name],
  );
  res.json({ token: signCustomerToken(customer.id), customer });
});

// ---------------------------------------------------------------------------
// Account
// ---------------------------------------------------------------------------
router.get('/me', requireCustomer, async (req, res) => {
  const { rows } = await query('SELECT id, phone, name, email, preferred_language FROM customers WHERE id = $1', [req.customer.id]);
  if (!rows[0]) throw new HttpError(401, 'Please sign in again');
  res.json(rows[0]);
});

router.patch('/me', requireCustomer, async (req, res) => {
  const b = parse(
    z.object({
      name: z.string().trim().min(2).max(80).optional(),
      email: z.string().trim().email().max(120).optional().or(z.literal('')),
      preferred_language: z.enum(['en', 'te']).optional(),
    }),
    req.body,
  );
  const { rows } = await query(
    `UPDATE customers SET name = COALESCE($2, name), email = COALESCE(NULLIF($3, ''), email),
            preferred_language = COALESCE($4, preferred_language)
      WHERE id = $1 RETURNING id, phone, name, email, preferred_language`,
    [req.customer.id, b.name ?? null, b.email ?? null, b.preferred_language ?? null],
  );
  res.json(rows[0]);
});

// Addresses
router.get('/me/addresses', requireCustomer, async (req, res) => {
  const { rows } = await query('SELECT * FROM addresses WHERE customer_id = $1 ORDER BY is_default DESC, created_at DESC', [req.customer.id]);
  res.json(rows);
});

router.post('/me/addresses', requireCustomer, async (req, res) => {
  const a = parse(addressSchema, req.body);
  const { rows } = await query(
    `INSERT INTO addresses (customer_id, label, contact_name, contact_phone, line1, line2, landmark, city, pincode)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
    [req.customer.id, a.label || 'Home', a.contact_name, a.contact_phone, a.line1, a.line2 || null, a.landmark || null, a.city, a.pincode],
  );
  res.status(201).json(rows[0]);
});

router.delete('/me/addresses/:id', requireCustomer, async (req, res) => {
  await query('DELETE FROM addresses WHERE id = $1 AND customer_id = $2', [Number(req.params.id), req.customer.id]);
  res.json({ ok: true });
});

// Saved cart (synced from the browser after sign-in)
router.get('/me/cart', requireCustomer, async (req, res) => {
  const { rows } = await query('SELECT items FROM carts WHERE customer_id = $1', [req.customer.id]);
  res.json({ items: rows[0]?.items || [] });
});

router.put('/me/cart', requireCustomer, async (req, res) => {
  const items = parse(z.array(cartItemSchema.passthrough()).max(50), req.body?.items || []);
  await query(
    `INSERT INTO carts (customer_id, items, updated_at) VALUES ($1, $2, now())
     ON CONFLICT (customer_id) DO UPDATE SET items = EXCLUDED.items, updated_at = now()`,
    [req.customer.id, JSON.stringify(items)],
  );
  res.json({ ok: true });
});

// Notifications
router.get('/me/notifications', requireCustomer, async (req, res) => {
  const { rows } = await query(
    `SELECT n.*, o.order_number FROM customer_notifications n LEFT JOIN orders o ON o.id = n.order_id
      WHERE n.customer_id = $1 ORDER BY n.created_at DESC LIMIT 50`,
    [req.customer.id],
  );
  res.json({ unread: rows.filter((r) => !r.read_at).length, items: rows });
});

router.post('/me/notifications/read', requireCustomer, async (req, res) => {
  await query('UPDATE customer_notifications SET read_at = now() WHERE customer_id = $1 AND read_at IS NULL', [req.customer.id]);
  res.json({ ok: true });
});

// ---------------------------------------------------------------------------
// Orders
// ---------------------------------------------------------------------------
router.post('/orders', requireCustomer, async (req, res) => {
  const data = parse(placeOrderSchema, req.body);
  const order = await placeOrder(req.customer.id, data);
  res.status(201).json(order);
});

router.get('/me/orders', requireCustomer, async (req, res) => {
  const { rows } = await query(
    `SELECT o.id, o.order_number, o.status, o.delivery_type, o.delivery_date, o.slot_label, o.total, o.payment_status,
            o.created_at, o.has_fruits,
            (SELECT json_agg(json_build_object('name', product_name, 'quantity', quantity, 'unit', unit) ORDER BY id)
               FROM order_items WHERE order_id = o.id) AS items,
            EXISTS (SELECT 1 FROM order_gifts g WHERE g.order_id = o.id) AS is_gift
       FROM orders o WHERE o.customer_id = $1 ORDER BY o.created_at DESC LIMIT 100`,
    [req.customer.id],
  );
  res.json(rows);
});

async function ownOrder(req) {
  const order = await loadOrder({ query }, Number(req.params.id));
  if (!order || order.customer_id !== req.customer.id) throw notFound('Order not found');
  return order;
}

function forCustomer(order) {
  const { admin_note, acknowledged_by, acknowledged_at, ...rest } = order;
  return { ...rest, history: rest.history.map(({ admin_name, ...h }) => h) };
}

router.get('/me/orders/:id', requireCustomer, async (req, res) => {
  res.json(forCustomer(await ownOrder(req)));
});

/** Customers can cancel while the order is still new */
router.post('/me/orders/:id/cancel', requireCustomer, async (req, res) => {
  const order = await ownOrder(req);
  if (order.status !== 'placed') throw conflict('This order is already being prepared. Please contact support to cancel.');
  const reason = String(req.body?.reason || 'Cancelled by customer').slice(0, 200);
  await withTransaction((c) => changeOrderStatus(c, order.id, 'cancelled', { note: reason, actor: 'customer' }));
  broadcastAdmin('order.updated', { id: order.id, order_number: order.order_number, status: 'cancelled' });
  res.json(forCustomer(await loadOrder({ query }, order.id)));
});

/** Submit UPI transaction reference for manual verification */
router.post('/me/orders/:id/payment-reference', requireCustomer, async (req, res) => {
  const order = await ownOrder(req);
  const ref = String(req.body?.reference || '').trim();
  if (ref.length < 6 || ref.length > 60) throw badRequest('Enter the UPI transaction / UTR number');
  if (!['pending', 'failed'].includes(order.payment_status)) throw conflict('Payment is already being processed');
  await withTransaction(async (c) => {
    await c.query(`UPDATE orders SET payment_reference = $2, payment_status = 'awaiting_verification' WHERE id = $1`, [order.id, ref]);
    await addHistory(c, order.id, 'payment_submitted', `UPI reference ${ref}`, 'customer');
  });
  broadcastAdmin('order.updated', { id: order.id, order_number: order.order_number, payment: 'awaiting_verification' });
  res.json(forCustomer(await loadOrder({ query }, order.id)));
});

/** Approve or decline a substitute suggested by the store */
router.post('/me/orders/:id/items/:itemId/substitution', requireCustomer, async (req, res) => {
  const order = await ownOrder(req);
  const decision = req.body?.decision;
  if (!['approved', 'declined'].includes(decision)) throw badRequest('Choose approve or decline');
  const item = order.items.find((i) => i.id === Number(req.params.itemId));
  if (!item || item.substitution?.status !== 'proposed') throw notFound('No substitute is waiting for your answer');
  await withTransaction(async (c) => {
    await c.query(`UPDATE order_items SET substitution = substitution || jsonb_build_object('status', $2::text, 'responded_at', now()) WHERE id = $1`, [item.id, decision]);
    await addHistory(c, order.id, `substitution_${decision}`, `${item.product_name} → ${item.substitution.name}`, 'customer');
  });
  broadcastAdmin('order.updated', { id: order.id, order_number: order.order_number, substitution: decision });
  res.json(forCustomer(await loadOrder({ query }, order.id)));
});

/** Reorder: returns the items of a past order re-priced for today, ready to drop into the cart */
router.get('/me/orders/:id/reorder', requireCustomer, async (req, res) => {
  const order = await ownOrder(req);
  const items = order.items
    .filter((i) => i.product_id)
    .map((i) => ({
      product_id: i.product_id,
      quantity: Number(i.quantity),
      options: Object.fromEntries((i.options || []).map((o) => [o.group, o.option_id])),
    }));
  if (!items.length) throw conflict('These products are no longer sold');
  const priced = await priceCart({ query }, items, todayIST());
  res.json({ lines: stripInternal(priced.lines), problems: priced.problems });
});

// ---------------------------------------------------------------------------
// Event Flower Planner / custom & bulk enquiries
// ---------------------------------------------------------------------------
const enquiryLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 10, message: { error: 'Too many requests. Please try later.' } });

router.post('/enquiries', enquiryLimiter, optionalCustomer, imageUpload.single('reference_image'), async (req, res) => {
  const b = parse(
    z.object({
      name: z.string().trim().min(2, 'Name is required').max(80),
      phone: z.string().trim(),
      occasion: z.string().trim().min(2, 'Tell us the occasion').max(80),
      event_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal('')),
      guest_count: z.coerce.number().int().min(0).max(100000).optional().or(z.literal('')),
      budget: z.coerce.number().min(0).max(100000000).optional().or(z.literal('')),
      location: z.string().trim().max(200).optional(),
      requested_items: z.string().trim().min(5, 'Tell us what you need').max(2000),
    }),
    req.body,
  );
  const phone = normalisePhone(b.phone);
  if (b.event_date && b.event_date < todayIST()) throw badRequest('Event date has already passed');
  const imageUrl = req.file ? await saveImage(req.file, 'enquiries') : null;
  const { rows } = await query(
    `INSERT INTO enquiries (customer_id, name, phone, occasion, event_date, guest_count, budget, location, requested_items, reference_image_url)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id, status, created_at`,
    [req.customer?.id || null, b.name, phone, b.occasion, b.event_date || null, b.guest_count === '' ? null : b.guest_count ?? null,
      b.budget === '' ? null : b.budget ?? null, b.location || null, b.requested_items, imageUrl],
  );
  broadcastAdmin('enquiry.created', { id: rows[0].id, name: b.name, occasion: b.occasion });
  res.status(201).json(rows[0]);
});

router.get('/me/enquiries', requireCustomer, async (req, res) => {
  const { rows } = await query(
    `SELECT e.id, e.occasion, e.event_date, e.guest_count, e.budget, e.requested_items, e.status, e.created_at,
            (SELECT json_agg(q ORDER BY q.created_at DESC) FROM
               (SELECT id, items, delivery_fee, amount, notes, valid_until, status, created_at FROM quotations WHERE enquiry_id = e.id) q) AS quotations,
            (SELECT id FROM orders WHERE enquiry_id = e.id LIMIT 1) AS order_id
       FROM enquiries e
      WHERE e.customer_id = $1 OR e.phone = (SELECT phone FROM customers WHERE id = $1)
      ORDER BY e.created_at DESC`,
    [req.customer.id],
  );
  res.json(rows);
});

router.post('/me/enquiries/:id/quotations/:qid/respond', requireCustomer, async (req, res) => {
  const decision = req.body?.decision;
  if (!['accepted', 'declined'].includes(decision)) throw badRequest('Choose accept or decline');
  const { rows } = await query(
    `SELECT q.*, e.status AS enquiry_status FROM quotations q JOIN enquiries e ON e.id = q.enquiry_id
      WHERE q.id = $1 AND e.id = $2 AND (e.customer_id = $3 OR e.phone = (SELECT phone FROM customers WHERE id = $3))`,
    [Number(req.params.qid), Number(req.params.id), req.customer.id],
  );
  const q = rows[0];
  if (!q) throw notFound('Quotation not found');
  if (q.status !== 'sent') throw conflict('This quotation has already been answered');
  if (q.valid_until && q.valid_until < todayIST()) throw conflict('This quotation has expired. Please ask us for a fresh one.');
  await withTransaction(async (c) => {
    await c.query('UPDATE quotations SET status = $2, responded_at = now() WHERE id = $1', [q.id, decision]);
    await c.query('UPDATE enquiries SET status = $2, customer_id = COALESCE(customer_id, $3) WHERE id = $1', [q.enquiry_id, decision, req.customer.id]);
  });
  broadcastAdmin('enquiry.updated', { id: q.enquiry_id, status: decision });
  res.json({ ok: true, status: decision, message: decision === 'accepted' ? 'Thank you! Our team will confirm your order shortly.' : 'Quotation declined.' });
});

export default router;
