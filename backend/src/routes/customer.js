import { Router } from 'express';
import bcrypt from 'bcryptjs';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { query, withTransaction } from '../db.js';
import { parse, badRequest, notFound, conflict, HttpError } from '../lib/errors.js';
import { requireCustomer, optionalCustomer, signCustomerToken } from '../middleware/auth.js';
import { imageUpload, saveImage } from '../lib/uploads.js';
import { todayIST } from '../lib/time.js';
import { broadcastAdmin } from '../lib/events.js';
import { alertEnquiry, alertReview } from '../services/ownerAlerts.js';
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
// Sign-in with mobile number + password (asked for only at checkout / account)
//   register: mobile, name, date of birth, password
//   login:    mobile, password
//   forgot:   mobile + date of birth → set a new password
// Protection: per-IP rate limits, and 5 wrong tries lock the account for 15 minutes.
// ---------------------------------------------------------------------------
const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many attempts. Please wait a few minutes.' } });
const registerLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many new accounts from this network. Please try later.' } });
const resetLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many reset attempts. Please try again in an hour.' } });

const MAX_FAILS = 5;
const LOCK_MINUTES = 15;
const DUMMY_PASSWORD_HASH = bcrypt.hashSync('not-a-real-password', 10);
const PUBLIC_CUSTOMER = 'id, phone, name, email, preferred_language, date_of_birth';

const passwordSchema = z.string().min(6, 'Password must be at least 6 characters').max(72, 'Password is too long');
const dobSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter your date of birth').refine((d) => {
  const t = Date.parse(`${d}T00:00:00Z`);
  return !Number.isNaN(t) && d >= '1900-01-01' && d <= todayIST();
}, 'Enter a valid date of birth');

async function issueSession(customer) {
  const { token_version: v, password_hash: _h, failed_attempts: _f, locked_until: _l, ...pub } = customer;
  return { token: signCustomerToken(customer.id, v), customer: pub };
}

function assertNotLocked(c) {
  if (c?.locked_until && new Date(c.locked_until) > new Date()) {
    const mins = Math.max(1, Math.ceil((new Date(c.locked_until) - new Date()) / 60000));
    throw new HttpError(429, `Too many wrong attempts. Please try again in ${mins} minute${mins > 1 ? 's' : ''}.`);
  }
}

async function recordFailure(c) {
  if (!c) return;
  await query(
    `UPDATE customers SET failed_attempts = CASE WHEN failed_attempts + 1 >= $2 THEN 0 ELSE failed_attempts + 1 END,
            locked_until = CASE WHEN failed_attempts + 1 >= $2 THEN now() + make_interval(mins => $3) ELSE locked_until END
      WHERE id = $1`,
    [c.id, MAX_FAILS, LOCK_MINUTES],
  );
}

router.post('/auth/register', registerLimiter, async (req, res) => {
  const phone = normalisePhone(req.body?.phone);
  const b = parse(
    z.object({ name: z.string().trim().min(2, 'Enter your name').max(80), date_of_birth: dobSchema, password: passwordSchema }),
    req.body,
  );
  const hash = await bcrypt.hash(b.password, 10);
  // A number that exists without a password (older account) may be claimed; one with a password may not.
  const { rows } = await query(
    `INSERT INTO customers (phone, name, date_of_birth, password_hash, password_changed_at) VALUES ($1, $2, $3, $4, now())
     ON CONFLICT (phone) DO UPDATE SET name = EXCLUDED.name, date_of_birth = EXCLUDED.date_of_birth,
            password_hash = EXCLUDED.password_hash, password_changed_at = now(), token_version = customers.token_version + 1
      WHERE customers.password_hash IS NULL
     RETURNING ${PUBLIC_CUSTOMER}, token_version`,
    [phone, b.name, b.date_of_birth, hash],
  );
  if (!rows[0]) throw conflict('This mobile number is already registered. Please sign in, or use “Forgot password”.');
  res.status(201).json(await issueSession(rows[0]));
});

router.post('/auth/login', loginLimiter, async (req, res) => {
  const phone = normalisePhone(req.body?.phone);
  const password = String(req.body?.password || '');
  if (!password) throw badRequest('Enter your password');
  const { rows } = await query(`SELECT ${PUBLIC_CUSTOMER}, password_hash, token_version, failed_attempts, locked_until FROM customers WHERE phone = $1`, [phone]);
  const c = rows[0];
  assertNotLocked(c);
  // Same work whether or not the number exists, so response time does not reveal registered numbers
  const ok = await bcrypt.compare(password, c?.password_hash || DUMMY_PASSWORD_HASH);
  if (!c?.password_hash) throw new HttpError(401, 'Mobile number or password is wrong. New here? Create an account.');
  if (!ok) {
    await recordFailure(c);
    throw new HttpError(401, 'Mobile number or password is wrong');
  }
  await query('UPDATE customers SET failed_attempts = 0, locked_until = NULL WHERE id = $1', [c.id]);
  res.json(await issueSession(c));
});

router.post('/auth/password/reset', resetLimiter, async (req, res) => {
  const phone = normalisePhone(req.body?.phone);
  const b = parse(z.object({ date_of_birth: dobSchema, new_password: passwordSchema }), req.body);
  const { rows } = await query('SELECT id, date_of_birth, locked_until FROM customers WHERE phone = $1 AND password_hash IS NOT NULL', [phone]);
  const c = rows[0];
  assertNotLocked(c);
  if (!c || c.date_of_birth !== b.date_of_birth) {
    await recordFailure(c);
    throw badRequest('Mobile number and date of birth do not match our records');
  }
  const { rows: [updated] } = await query(
    `UPDATE customers SET password_hash = $2, password_changed_at = now(), token_version = token_version + 1, failed_attempts = 0, locked_until = NULL
      WHERE id = $1 RETURNING ${PUBLIC_CUSTOMER}, token_version`,
    [c.id, await bcrypt.hash(b.new_password, 10)],
  );
  res.json(await issueSession(updated));
});

// Change password while signed in (signs out other devices)
router.post('/me/password', requireCustomer, loginLimiter, async (req, res) => {
  const b = parse(z.object({ current_password: z.string().min(1, 'Enter your current password'), new_password: passwordSchema }), req.body);
  const { rows } = await query(`SELECT ${PUBLIC_CUSTOMER}, password_hash, token_version, locked_until FROM customers WHERE id = $1`, [req.customer.id]);
  const c = rows[0];
  assertNotLocked(c);
  if (!c?.password_hash || !(await bcrypt.compare(b.current_password, c.password_hash))) {
    await recordFailure(c);
    throw badRequest('Current password is wrong');
  }
  const { rows: [updated] } = await query(
    `UPDATE customers SET password_hash = $2, password_changed_at = now(), token_version = token_version + 1, failed_attempts = 0
      WHERE id = $1 RETURNING ${PUBLIC_CUSTOMER}, token_version`,
    [c.id, await bcrypt.hash(b.new_password, 10)],
  );
  res.json(await issueSession(updated));
});

// ---------------------------------------------------------------------------
// Account
// ---------------------------------------------------------------------------
router.get('/me', requireCustomer, async (req, res) => {
  const { rows } = await query(`SELECT id, phone, name, email, preferred_language, fn_first_order_free(id) AS first_order_free,
            (SELECT count(*)::int FROM orders o WHERE o.customer_id = c.id AND o.status IN ('placed','accepted','preparing','out_for_delivery')) AS active_orders
       FROM customers c WHERE id = $1`, [req.customer.id]);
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
    `INSERT INTO addresses (customer_id, label, contact_name, contact_phone, line1, line2, landmark, city, pincode, latitude, longitude, location_accuracy_m)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING *`,
    [req.customer.id, a.label || 'Home', a.contact_name, a.contact_phone, a.line1, a.line2 || null, a.landmark || null, a.city, a.pincode,
      a.latitude ?? null, a.longitude ?? null, a.location_accuracy_m ?? null],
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
            o.created_at, o.has_fruits, o.source,
            (SELECT json_agg(json_build_object('name', product_name, 'quantity', quantity, 'unit', unit) ORDER BY id)
               FROM order_items WHERE order_id = o.id) AS items,
            EXISTS (SELECT 1 FROM order_gifts g WHERE g.order_id = o.id) AS is_gift,
            (SELECT rating FROM order_reviews r WHERE r.order_id = o.id) AS review_rating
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

const REVIEW_EDIT_DAYS = 7;

function forCustomer(order) {
  const { admin_note, acknowledged_by, acknowledged_at, review, ...rest } = order;
  const delivered = rest.status === 'delivered' && rest.history.find((h) => h.status === 'delivered');
  const reviewOpen = !!delivered && (!review || Date.now() - new Date(review.created_at).getTime() < REVIEW_EDIT_DAYS * 864e5);
  return {
    ...rest,
    history: rest.history.map(({ admin_name, ...h }) => h),
    review: review ? { rating: review.rating, tags: review.tags, comment: review.comment, suggestion: review.suggestion, created_at: review.created_at, updated_at: review.updated_at } : null,
    can_review: reviewOpen,
  };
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

/** Rate a delivered order: stars, quick tags, comment and an optional suggestion. Can be changed for 7 days. */
const REVIEW_TAGS = ['fresh', 'on_time', 'good_packing', 'polite', 'good_price', 'late', 'not_fresh', 'wrong_item', 'poor_packing', 'too_costly'];
const reviewSchema = z.object({
  rating: z.coerce.number().int().min(1, 'Choose 1 to 5 stars').max(5, 'Choose 1 to 5 stars'),
  tags: z.array(z.enum(REVIEW_TAGS)).max(10).optional().default([]),
  comment: z.string().trim().max(1000, 'Comment is too long (1000 letters max)').optional().default(''),
  suggestion: z.string().trim().max(1000, 'Suggestion is too long (1000 letters max)').optional().default(''),
});
const reviewLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false });

router.post('/me/orders/:id/review', requireCustomer, reviewLimiter, async (req, res) => {
  const order = await ownOrder(req);
  const b = parse(reviewSchema, req.body);
  if (order.status !== 'delivered') throw conflict('You can rate the order after it is delivered');
  if (order.review && Date.now() - new Date(order.review.created_at).getTime() >= REVIEW_EDIT_DAYS * 864e5) {
    throw conflict('This review can no longer be changed');
  }
  const isNew = !order.review;
  await query(
    `INSERT INTO order_reviews (order_id, customer_id, rating, tags, comment, suggestion)
     VALUES ($1, $2, $3, $4, NULLIF($5, ''), NULLIF($6, ''))
     ON CONFLICT (order_id) DO UPDATE
       SET rating = EXCLUDED.rating, tags = EXCLUDED.tags, comment = EXCLUDED.comment, suggestion = EXCLUDED.suggestion,
           updated_at = now(), seen_at = NULL, seen_by = NULL`,
    [order.id, req.customer.id, b.rating, [...new Set(b.tags)], b.comment, b.suggestion],
  );
  broadcastAdmin('review.created', { order_id: order.id, order_number: order.order_number, rating: b.rating, updated: !isNew });
  alertReview(order.id);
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
  alertEnquiry(rows[0].id, b.name, b.occasion, phone);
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
