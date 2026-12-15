import { query } from '../db.js';

/**
 * Cash / UPI collections by delivery date (India time), for one city or all (franchiseId = null).
 * riders: one row per rider (fn_report_collections) · totals: the all-riders row
 * orders: every delivered order in the range with how it was paid · deposits: cash handed over in the range
 */
export async function loadCollections(franchiseId, from, to) {
  const [{ rows: riders }, { rows: orders }, { rows: deposits }] = await Promise.all([
    query('SELECT * FROM fn_report_collections($1, $2, $3)', [franchiseId, from, to]),
    query(
      `SELECT o.id, o.order_no, o.franchise_id, f.name AS franchise_name, o.agent_id, a.name AS agent_name, a.code AS agent_code,
              c.name AS customer_name, o.total, o.items_total, o.delivery_fee, o.agent_earning, o.payment_method, o.collected_via,
              o.delivered_at, o.upi_verified_at, v.name AS upi_verified_by_name
         FROM orders o
         JOIN franchises f ON f.id = o.franchise_id
         JOIN agents a ON a.id = o.agent_id
         JOIN customers c ON c.id = o.customer_id
         LEFT JOIN admins v ON v.id = o.upi_verified_by
        WHERE o.status = 'delivered' AND ($1::int IS NULL OR o.franchise_id = $1)
          AND (o.delivered_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN $2 AND $3
        ORDER BY o.delivered_at DESC`,
      [franchiseId, from, to]),
    query(
      `SELECT d.id, d.franchise_id, d.agent_id, a.name AS agent_name, d.amount, d.note, d.created_at, ad.name AS recorded_by_name
         FROM cash_deposits d JOIN agents a ON a.id = d.agent_id LEFT JOIN admins ad ON ad.id = d.recorded_by
        WHERE ($1::int IS NULL OR d.franchise_id = $1) AND (d.created_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN $2 AND $3
        ORDER BY d.created_at DESC`,
      [franchiseId, from, to]),
  ]);
  const KEYS = ['deliveries', 'order_value', 'delivery_fees', 'partner_pay', 'cash_orders', 'cash_amount', 'upi_orders', 'upi_amount',
    'upi_unverified_orders', 'upi_unverified_amount', 'handed_over', 'cash_in_hand'];
  const totals = Object.fromEntries(KEYS.map((k) => [k, round2(riders.reduce((s, r) => s + Number(r[k]), 0))]));
  return { from, to, riders, totals, orders, deposits };
}

const round2 = (x) => Math.round(x * 100) / 100;
