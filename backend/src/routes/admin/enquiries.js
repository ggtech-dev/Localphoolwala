import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../../db.js';
import { parse, notFound, conflict } from '../../lib/errors.js';
import { requireAdmin } from '../../middleware/auth.js';
import { toPaise, fromPaise } from '../../lib/money.js';
import { istDateTime } from '../../lib/time.js';
import { addHistory, notifyCustomer, loadOrder } from '../../services/orders.js';

const router = Router();
const guard = requireAdmin('manager');

router.get('/enquiries', guard, async (req, res) => {
  const params = [];
  let where = '';
  if (req.query.status) {
    params.push(String(req.query.status));
    where = 'WHERE e.status = $1';
  }
  const { rows } = await query(
    `SELECT e.*, (SELECT COUNT(*) FROM quotations q WHERE q.enquiry_id = e.id)::int AS quotation_count,
            (SELECT id FROM orders WHERE enquiry_id = e.id LIMIT 1) AS order_id
       FROM enquiries e ${where} ORDER BY e.created_at DESC LIMIT 200`,
    params,
  );
  res.json(rows);
});

router.get('/enquiries/:id', guard, async (req, res) => {
  const id = Number(req.params.id);
  const { rows } = await query('SELECT * FROM enquiries WHERE id = $1', [id]);
  if (!rows[0]) throw notFound('Enquiry not found');
  const quotes = await query('SELECT q.*, a.name AS created_by_name FROM quotations q LEFT JOIN admin_users a ON a.id = q.created_by WHERE enquiry_id = $1 ORDER BY created_at DESC', [id]);
  const order = await query('SELECT id, order_number, status FROM orders WHERE enquiry_id = $1', [id]);
  res.json({ ...rows[0], quotations: quotes.rows, order: order.rows[0] || null });
});

router.patch('/enquiries/:id', guard, async (req, res) => {
  const b = parse(z.object({ status: z.enum(['new', 'in_review', 'quoted', 'accepted', 'declined', 'closed']).optional(), admin_note: z.string().max(1000).optional().nullable() }), req.body);
  const { rows } = await query(
    'UPDATE enquiries SET status = COALESCE($2, status), admin_note = COALESCE($3, admin_note) WHERE id = $1 RETURNING *',
    [Number(req.params.id), b.status ?? null, b.admin_note ?? null],
  );
  if (!rows[0]) throw notFound('Enquiry not found');
  res.json(rows[0]);
});

router.post('/enquiries/:id/quotations', guard, async (req, res) => {
  const b = parse(
    z.object({
      items: z.array(z.object({
        name: z.string().trim().min(1).max(120),
        quantity: z.coerce.number().positive().max(100000),
        unit_price: z.coerce.number().min(0).max(10000000),
      })).min(1, 'Add at least one item').max(50),
      delivery_fee: z.coerce.number().min(0).max(1000000).default(0),
      notes: z.string().trim().max(1000).optional(),
      valid_until: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal('')),
    }),
    req.body,
  );
  const id = Number(req.params.id);
  const { rows: e } = await query('SELECT * FROM enquiries WHERE id = $1', [id]);
  if (!e[0]) throw notFound('Enquiry not found');
  const itemsPaise = b.items.reduce((s, i) => s + Math.round(toPaise(i.unit_price) * i.quantity), 0);
  const amount = fromPaise(itemsPaise + toPaise(b.delivery_fee));
  const q = await withTransaction(async (c) => {
    await c.query(`UPDATE quotations SET status = 'expired' WHERE enquiry_id = $1 AND status = 'sent'`, [id]);
    const { rows } = await c.query(
      `INSERT INTO quotations (enquiry_id, items, delivery_fee, amount, notes, valid_until, created_by) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [id, JSON.stringify(b.items), b.delivery_fee, amount, b.notes || null, b.valid_until || null, req.admin.id],
    );
    await c.query(`UPDATE enquiries SET status = 'quoted' WHERE id = $1`, [id]);
    if (e[0].customer_id) await notifyCustomer(c, e[0].customer_id, null, 'Your event quotation is ready', `₹${amount} for ${e[0].occasion}. Open your account to accept.`);
    return rows[0];
  });
  res.status(201).json(q);
});

/** Admin confirmation step: turn an accepted quotation into a real order */
router.post('/enquiries/:id/convert', guard, async (req, res) => {
  const b = parse(
    z.object({
      delivery_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      delivery_time: z.string().regex(/^\d{2}:\d{2}$/).default('09:00'),
      address_line: z.string().trim().min(3).max(300),
      pincode: z.string().trim().regex(/^\d{6}$/),
      city: z.string().trim().min(2).max(60).default('Hyderabad'),
      payment_method: z.enum(['cod', 'upi']).default('cod'),
    }),
    req.body,
  );
  const id = Number(req.params.id);
  const orderId = await withTransaction(async (c) => {
    const { rows: e } = await c.query('SELECT * FROM enquiries WHERE id = $1 FOR UPDATE', [id]);
    const enquiry = e[0];
    if (!enquiry) throw notFound('Enquiry not found');
    const existing = await c.query('SELECT id FROM orders WHERE enquiry_id = $1', [id]);
    if (existing.rows.length) throw conflict('This enquiry is already an order');
    const { rows: q } = await c.query(`SELECT * FROM quotations WHERE enquiry_id = $1 AND status = 'accepted' ORDER BY created_at DESC LIMIT 1`, [id]);
    const quote = q[0];
    if (!quote) throw conflict('The customer has not accepted a quotation yet');

    const customer = enquiry.customer_id
      ? enquiry.customer_id
      : (await c.query(`INSERT INTO customers (phone, name) VALUES ($1, $2) ON CONFLICT (phone) DO UPDATE SET name = COALESCE(customers.name, EXCLUDED.name) RETURNING id`, [enquiry.phone, enquiry.name])).rows[0].id;

    const subtotal = toPaise(quote.amount) - toPaise(quote.delivery_fee);
    const when = istDateTime(b.delivery_date, b.delivery_time);
    const { rows: [order] } = await c.query(
      `INSERT INTO orders (order_number, customer_id, source, enquiry_id, status, delivery_type, delivery_date, slot_label, window_start, window_end,
                           address, subtotal, delivery_fee, total, has_flowers, payment_method, acknowledged_at, acknowledged_by)
       VALUES (fn_next_order_number(), $1, 'quotation', $2, 'accepted', 'slot', $3, $4, $5, $6, $7, $8, $9, $10, TRUE, $11, now(), $12)
       RETURNING id, order_number`,
      [customer, id, b.delivery_date, `Event at ${b.delivery_time}`, when, new Date(when.getTime() + 2 * 3600000),
        JSON.stringify({ contact_name: enquiry.name, contact_phone: enquiry.phone, line1: b.address_line, city: b.city, pincode: b.pincode, area_name: enquiry.location || 'Event' }),
        fromPaise(subtotal), quote.delivery_fee, quote.amount, b.payment_method, req.admin.id],
    );
    for (const it of quote.items) {
      await c.query(
        `INSERT INTO order_items (order_id, department, product_name, unit, unit_price, quantity, line_total) VALUES ($1, 'flowers', $2, 'set', $3, $4, $5)`,
        [order.id, it.name, it.unit_price, it.quantity, fromPaise(Math.round(toPaise(it.unit_price) * it.quantity))],
      );
    }
    await addHistory(c, order.id, 'placed', `Created from quotation #${quote.id}`, 'admin', req.admin.id);
    await addHistory(c, order.id, 'accepted', 'Confirmed by our team', 'admin', req.admin.id);
    await c.query(`UPDATE enquiries SET status = 'converted', customer_id = $2 WHERE id = $1`, [id, customer]);
    await notifyCustomer(c, customer, order.id, `Event order ${order.order_number} confirmed`, `Delivery on ${b.delivery_date}.`);
    return order.id;
  });
  res.status(201).json(await loadOrder({ query }, orderId));
});

export default router;
