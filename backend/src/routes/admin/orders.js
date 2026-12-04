import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../../db.js';
import { parse, notFound, badRequest, conflict } from '../../lib/errors.js';
import { requireAdmin } from '../../middleware/auth.js';
import { broadcastAdmin } from '../../lib/events.js';
import { todayIST } from '../../lib/time.js';
import { toPaise, fromPaise } from '../../lib/money.js';
import { loadOrder, changeOrderStatus, addHistory, notifyCustomer, STATUS_LABELS, OPEN_STATUSES } from '../../services/orders.js';

const router = Router();
const guard = requireAdmin('staff');

router.get('/dashboard', guard, async (_req, res) => {
  const today = todayIST();
  const [summary, unack, todayDeliveries, lowStock, enquiries, byStatus] = await Promise.all([
    query('SELECT * FROM fn_report_summary($1, $1)', [today]),
    query(`SELECT id, order_number, total, delivery_type, delivery_date, slot_label, created_at,
                  (SELECT COUNT(*) FROM order_items WHERE order_id = o.id)::int AS item_count
             FROM orders o WHERE acknowledged_at IS NULL AND status = 'placed' ORDER BY created_at`),
    query(`SELECT slot_label, COUNT(*)::int AS orders FROM orders
            WHERE delivery_date = $1 AND status NOT IN ('cancelled','rejected')
            GROUP BY slot_label ORDER BY MIN(window_start)`, [today]),
    query('SELECT * FROM v_low_stock_today ORDER BY remaining, name LIMIT 20'),
    query(`SELECT COUNT(*)::int AS n FROM enquiries WHERE status IN ('new','accepted')`),
    query(`SELECT status, COUNT(*)::int AS n FROM orders WHERE status = ANY($1) GROUP BY status`, [OPEN_STATUSES]),
  ]);
  res.json({
    today,
    summary: summary.rows[0],
    unacknowledged: unack.rows,
    today_deliveries: todayDeliveries.rows,
    low_stock: lowStock.rows,
    open_enquiries: enquiries.rows[0].n,
    open_by_status: Object.fromEntries(byStatus.rows.map((r) => [r.status, r.n])),
  });
});

router.get('/orders', guard, async (req, res) => {
  const q = parse(
    z.object({
      status: z.string().optional(),
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      date_field: z.enum(['delivery', 'created']).optional(),
      department: z.enum(['flowers', 'fruits']).optional(),
      q: z.string().max(60).optional(),
      unacknowledged: z.enum(['1', 'true']).optional(),
      page: z.coerce.number().int().min(1).optional(),
    }),
    req.query,
  );
  const where = [];
  const params = [];
  const add = (sql, v) => {
    params.push(v);
    where.push(sql.replaceAll('?', `$${params.length}`));
  };
  if (q.status === 'open') add('o.status = ANY(?)', OPEN_STATUSES);
  else if (q.status) add('o.status = ?', q.status);
  if (q.date) add(q.date_field === 'created' ? `(o.created_at AT TIME ZONE 'Asia/Kolkata')::date = ?` : 'o.delivery_date = ?', q.date);
  if (q.department === 'flowers') where.push('o.has_flowers');
  if (q.department === 'fruits') where.push('o.has_fruits');
  if (q.unacknowledged) where.push(`o.acknowledged_at IS NULL AND o.status = 'placed'`);
  if (q.q) add(`(o.order_number ILIKE ? OR c.phone ILIKE ? OR c.name ILIKE ? OR o.address->>'contact_phone' ILIKE ?)`, `%${q.q}%`);
  const page = q.page || 1;
  const { rows } = await query(
    `SELECT o.id, o.order_number, o.status, o.delivery_type, o.delivery_date, o.slot_label, o.total, o.payment_method,
            o.payment_status, o.has_flowers, o.has_fruits, o.acknowledged_at, o.created_at,
            o.address->>'contact_name' AS contact_name, o.address->>'area_name' AS area_name,
            c.name AS customer_name, c.phone AS customer_phone,
            EXISTS (SELECT 1 FROM order_gifts g WHERE g.order_id = o.id) AS is_gift,
            (SELECT COUNT(*) FROM order_items WHERE order_id = o.id)::int AS item_count,
            COUNT(*) OVER()::int AS total_count
       FROM orders o LEFT JOIN customers c ON c.id = o.customer_id
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY o.created_at DESC
      LIMIT 50 OFFSET ${(page - 1) * 50}`,
    params,
  );
  res.json({ page, total: rows[0]?.total_count || 0, orders: rows.map(({ total_count, ...r }) => r) });
});

router.get('/orders/:id', guard, async (req, res) => {
  const order = await loadOrder({ query }, Number(req.params.id));
  if (!order) throw notFound('Order not found');
  // Substitute candidates for each item (admin chooses; customer must approve)
  const ids = order.items.map((i) => i.product_id).filter(Boolean);
  const { rows: subs } = await query(
    `SELECT ps.product_id, p.id, p.name, p.price, p.unit FROM product_substitutes ps JOIN products p ON p.id = ps.substitute_id
      WHERE ps.product_id = ANY($1::int[]) AND p.deleted_at IS NULL AND p.is_active`,
    [ids],
  );
  res.json({ ...order, substitute_candidates: subs, status_labels: STATUS_LABELS });
});

router.post('/orders/:id/status', guard, async (req, res) => {
  const b = parse(
    z.object({
      status: z.enum(['accepted', 'preparing', 'out_for_delivery', 'delivered', 'cancelled', 'rejected']),
      note: z.string().trim().max(300).optional(),
    }),
    req.body,
  );
  if (['cancelled', 'rejected'].includes(b.status) && !b.note) throw badRequest('Please give a reason for the customer');
  const id = Number(req.params.id);
  await withTransaction((c) => changeOrderStatus(c, id, b.status, { note: b.note, actor: 'admin', adminId: req.admin.id }));
  broadcastAdmin('order.updated', { id, status: b.status });
  res.json(await loadOrder({ query }, id));
});

router.post('/orders/:id/acknowledge', guard, async (req, res) => {
  await query('UPDATE orders SET acknowledged_at = now(), acknowledged_by = $2 WHERE id = $1 AND acknowledged_at IS NULL', [Number(req.params.id), req.admin.id]);
  broadcastAdmin('order.acknowledged', { id: Number(req.params.id) });
  res.json({ ok: true });
});

router.post('/orders/acknowledge-all', guard, async (req, res) => {
  const { rowCount } = await query(`UPDATE orders SET acknowledged_at = now(), acknowledged_by = $1 WHERE acknowledged_at IS NULL`, [req.admin.id]);
  broadcastAdmin('order.acknowledged', { all: true });
  res.json({ ok: true, count: rowCount });
});

router.patch('/orders/:id', guard, async (req, res) => {
  const b = parse(z.object({ admin_note: z.string().max(1000).nullable() }), req.body);
  const { rowCount } = await query('UPDATE orders SET admin_note = $2 WHERE id = $1', [Number(req.params.id), b.admin_note]);
  if (!rowCount) throw notFound('Order not found');
  res.json(await loadOrder({ query }, Number(req.params.id)));
});

/** Record a payment received, or a refund given */
router.post('/orders/:id/payments', guard, async (req, res) => {
  const b = parse(
    z.object({
      kind: z.enum(['payment', 'refund']),
      method: z.string().trim().min(2).max(30),
      amount: z.coerce.number().positive().max(10000000),
      reference: z.string().trim().max(80).optional(),
      note: z.string().trim().max(300).optional(),
    }),
    req.body,
  );
  const id = Number(req.params.id);
  await withTransaction(async (c) => {
    const { rows } = await c.query('SELECT * FROM orders WHERE id = $1 FOR UPDATE', [id]);
    const o = rows[0];
    if (!o) throw notFound('Order not found');
    const { rows: [sums] } = await c.query(
      `SELECT COALESCE(SUM(amount) FILTER (WHERE kind = 'payment' AND status = 'success'), 0) AS paid,
              COALESCE(SUM(amount) FILTER (WHERE kind = 'refund' AND status = 'success'), 0) AS refunded
         FROM payments WHERE order_id = $1`,
      [id],
    );
    if (b.kind === 'refund' && toPaise(b.amount) > toPaise(sums.paid) - toPaise(sums.refunded)) {
      throw conflict(`Refund cannot exceed the amount paid (₹${fromPaise(toPaise(sums.paid) - toPaise(sums.refunded))})`);
    }
    await c.query(
      `INSERT INTO payments (order_id, kind, method, amount, status, reference, note, recorded_by) VALUES ($1, $2, $3, $4, 'success', $5, $6, $7)`,
      [id, b.kind, b.method, b.amount, b.reference || null, b.note || null, req.admin.id],
    );
    if (b.kind === 'payment') {
      const paidNow = toPaise(sums.paid) + toPaise(b.amount);
      if (paidNow >= toPaise(o.total)) {
        const newStatus = ['cancelled', 'rejected'].includes(o.status) ? 'refund_pending' : 'paid';
        await c.query('UPDATE orders SET payment_status = $2 WHERE id = $1', [id, newStatus]);
        await addHistory(c, id, 'payment_received', `₹${b.amount} via ${b.method}`, 'admin', req.admin.id);
        if (newStatus === 'refund_pending') await addHistory(c, id, 'refund_pending', 'Order was cancelled; refund due', 'system');
      }
    } else {
      const refundedNow = toPaise(sums.refunded) + toPaise(b.amount);
      if (refundedNow >= toPaise(sums.paid)) {
        await c.query(`UPDATE orders SET payment_status = 'refunded' WHERE id = $1`, [id]);
        await addHistory(c, id, 'refunded', `₹${b.amount} refunded via ${b.method}`, 'admin', req.admin.id);
        await notifyCustomer(c, o.customer_id, id, `${o.order_number}: Refunded`, `₹${b.amount} has been refunded.`);
      } else if (o.payment_status !== 'refund_pending') {
        await c.query(`UPDATE orders SET payment_status = 'refund_pending' WHERE id = $1`, [id]);
        await addHistory(c, id, 'refund_pending', `Partial refund ₹${b.amount}`, 'admin', req.admin.id);
      }
    }
  });
  res.json(await loadOrder({ query }, id));
});

/** Mark payment as failed / reset UPI verification */
router.post('/orders/:id/payment-status', guard, async (req, res) => {
  const b = parse(z.object({ payment_status: z.enum(['pending', 'failed', 'refund_pending']) }), req.body);
  await query('UPDATE orders SET payment_status = $2 WHERE id = $1', [Number(req.params.id), b.payment_status]);
  res.json(await loadOrder({ query }, Number(req.params.id)));
});

/** Suggest a substitute for one item — the customer must approve it (never silent) */
router.post('/orders/:id/items/:itemId/substitution', guard, async (req, res) => {
  const b = parse(
    z.object({
      product_id: z.coerce.number().int().positive().optional().nullable(),
      name: z.string().trim().min(2).max(120),
      note: z.string().trim().max(300).optional(),
    }),
    req.body,
  );
  const id = Number(req.params.id);
  const order = await loadOrder({ query }, id);
  if (!order) throw notFound('Order not found');
  const item = order.items.find((i) => i.id === Number(req.params.itemId));
  if (!item) throw notFound('Item not found');
  const autoApproved = order.substitution_preference === 'similar';
  const status = autoApproved ? 'approved' : 'proposed';
  await withTransaction(async (c) => {
    await c.query('UPDATE order_items SET substitution = $2 WHERE id = $1', [
      item.id, JSON.stringify({ product_id: b.product_id || null, name: b.name, note: b.note || null, status, proposed_at: new Date().toISOString() }),
    ]);
    await addHistory(c, id, autoApproved ? 'substitution_approved' : 'substitution_proposed',
      `${item.product_name} → ${b.name}${autoApproved ? ' (customer allowed similar substitutes)' : ''}`, 'admin', req.admin.id);
    await notifyCustomer(c, order.customer_id, id, `${order.order_number}: ${autoApproved ? 'Item substituted' : 'Please approve a substitute'}`,
      `${item.product_name} is unavailable. Suggested: ${b.name}.`);
  });
  res.json(await loadOrder({ query }, id));
});

export default router;
