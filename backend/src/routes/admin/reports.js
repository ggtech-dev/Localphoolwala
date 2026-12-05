import { Router } from 'express';
import { z } from 'zod';
import { query } from '../../db.js';
import { parse, badRequest } from '../../lib/errors.js';
import { requireAdmin } from '../../middleware/auth.js';
import { todayIST, addDays, daysBetween } from '../../lib/time.js';

const router = Router();
const guard = requireAdmin('manager');

/**
 * Reports for a date range (IST order date). preset: today | yesterday | last7 | month
 * Completed = delivered. Cancelled & rejected orders are never counted as sales.
 */
router.get('/reports', guard, async (req, res) => {
  const q = parse(
    z.object({
      preset: z.enum(['today', 'yesterday', 'last7', 'month', 'custom']).optional(),
      from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    }),
    req.query,
  );
  const today = todayIST();
  let from = q.from || today;
  let to = q.to || today;
  if (q.preset === 'today') from = to = today;
  if (q.preset === 'yesterday') from = to = addDays(today, -1);
  if (q.preset === 'last7') [from, to] = [addDays(today, -6), today];
  if (q.preset === 'month') [from, to] = [`${today.slice(0, 7)}-01`, today];
  if (from > to) throw badRequest('Start date must be before end date');
  if (daysBetween(from, to) > 366) throw badRequest('Choose a range of one year or less');

  const range = `(o.created_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN $1 AND $2`;
  const [summary, top, categories, payments, slots, daily, statuses, lowStock, refunds] = await Promise.all([
    query('SELECT * FROM fn_report_summary($1, $2)', [from, to]),
    query('SELECT * FROM fn_report_top_products($1, $2, 10)', [from, to]),
    query(
      `SELECT c.name AS category, c.department, SUM(oi.line_total) AS sales, SUM(oi.quantity) AS quantity
         FROM order_items oi JOIN orders o ON o.id = oi.order_id
         JOIN product_categories pc ON pc.product_id = oi.product_id JOIN categories c ON c.id = pc.category_id
        WHERE o.status = 'delivered' AND ${range}
        GROUP BY c.id ORDER BY sales DESC LIMIT 10`,
      [from, to],
    ),
    query(
      `SELECT o.payment_method, COUNT(*)::int AS orders, SUM(o.total) AS amount,
              COUNT(*) FILTER (WHERE o.payment_status = 'paid')::int AS paid_orders
         FROM orders o WHERE o.status = 'delivered' AND ${range} GROUP BY o.payment_method ORDER BY amount DESC`,
      [from, to],
    ),
    query(
      `SELECT COALESCE(o.slot_label, 'Other') AS slot, o.delivery_type, COUNT(*)::int AS orders
         FROM orders o WHERE o.status NOT IN ('cancelled','rejected') AND ${range}
        GROUP BY 1, 2 ORDER BY orders DESC`,
      [from, to],
    ),
    query(
      `SELECT d::date AS day,
              COUNT(o.id) FILTER (WHERE o.status = 'delivered')::int AS completed,
              COALESCE(SUM(o.total) FILTER (WHERE o.status = 'delivered'), 0) AS sales,
              COUNT(o.id) FILTER (WHERE o.status IN ('cancelled','rejected'))::int AS cancelled
         FROM generate_series($1::date, $2::date, interval '1 day') d
         LEFT JOIN orders o ON (o.created_at AT TIME ZONE 'Asia/Kolkata')::date = d::date
        GROUP BY d ORDER BY d`,
      [from, to],
    ),
    query(`SELECT o.status, COUNT(*)::int AS orders, SUM(o.total) AS amount FROM orders o WHERE ${range} GROUP BY o.status`, [from, to]),
    query('SELECT * FROM v_low_stock_today ORDER BY department, remaining, name'),
    query(
      `SELECT o.payment_status, COUNT(*)::int AS orders, SUM(o.total) AS amount FROM orders o
        WHERE o.payment_status IN ('refund_pending','refunded') AND ${range} GROUP BY o.payment_status`,
      [from, to],
    ),
  ]);

  const deptSales = await query(
    `SELECT oi.department, COUNT(DISTINCT o.id)::int AS orders, SUM(oi.quantity) AS quantity, SUM(oi.line_total) AS sales
       FROM order_items oi JOIN orders o ON o.id = oi.order_id
      WHERE o.status = 'delivered' AND ${range} GROUP BY oi.department`,
    [from, to],
  );

  res.json({
    from,
    to,
    summary: summary.rows[0],
    departments: deptSales.rows,
    top_products: top.rows,
    top_categories: categories.rows,
    payment_methods: payments.rows,
    busy_slots: slots.rows,
    daily: daily.rows,
    by_status: statuses.rows,
    refunds: refunds.rows,
    low_stock: lowStock.rows,
    definitions: {
      completed: 'Orders marked Delivered',
      gross_sales: 'Value of items in completed orders (before delivery charges)',
      net_sales: 'Completed order totals including delivery, minus refunds given on those orders',
      pending: 'Placed, accepted, preparing or out for delivery',
      date_basis: 'Order placed date in IST',
    },
  });
});

/** CSV export of orders for the range */
router.get('/reports/orders.csv', guard, async (req, res) => {
  const from = /^\d{4}-\d{2}-\d{2}$/.test(req.query.from || '') ? req.query.from : todayIST();
  const to = /^\d{4}-\d{2}-\d{2}$/.test(req.query.to || '') ? req.query.to : from;
  const { rows } = await query(
    `SELECT o.order_number, to_char(o.created_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD HH24:MI') AS placed_at, o.status,
            o.delivery_date, o.slot_label, o.subtotal, o.delivery_fee, o.total, o.payment_method, o.payment_status,
            o.has_flowers, o.has_fruits, o.address->>'area_name' AS area
       FROM orders o WHERE (o.created_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN $1 AND $2 ORDER BY o.created_at`,
    [from, to],
  );
  const cols = ['order_number', 'placed_at', 'status', 'delivery_date', 'slot_label', 'subtotal', 'delivery_fee', 'total', 'payment_method', 'payment_status', 'has_flowers', 'has_fruits', 'area'];
  const esc = (v) => {
    const s = v === null || v === undefined ? '' : String(v);
    const safe = /^[=+\-@]/.test(s) ? `'${s}` : s; // prevent spreadsheet formula injection
    return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  const csv = [cols.join(','), ...rows.map((r) => cols.map((c) => esc(r[c])).join(','))].join('\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="orders-${from}-to-${to}.csv"`);
  res.send(csv);
});

export default router;
