import { query, one } from '../db.js';
import { notFound } from './errors.js';

const SCOPE_COLUMN = { customer: 'customer_id', shop: 'shop_id', agent: 'agent_id', admin: 'franchise_id' };

/**
 * Full order for one viewer. viewer = { role, id } where id is the customer / shop / agent / franchise id (super: no id).
 * Each role sees only what it needs:
 *  - customer: everything about their order incl. the delivery OTP, partner name/phone/live location
 *  - shop: items, its own earning, customer's first name only, partner name/phone
 *  - agent: pickup + drop, customer name/phone, cash to collect, own earning (never the OTP)
 *  - admin/super: everything
 */
export async function loadOrder(orderId, viewer) {
  const col = SCOPE_COLUMN[viewer.role];
  const o = await one(
    `SELECT o.*, s.shop_name, s.phone AS shop_phone, s.address_line AS shop_address, s.landmark AS shop_landmark,
            s.lat AS shop_lat, s.lng AS shop_lng, (s.pin_at IS NOT NULL) AS shop_pin_exact, (SELECT a.name FROM areas a WHERE a.id = s.area_id) AS shop_area, (SELECT f2.name FROM franchises f2 WHERE f2.id = s.franchise_id) AS shop_city, s.code AS shop_code,
            c.name AS customer_name, c.phone AS customer_phone,
            a.name AS agent_name, a.phone AS agent_phone, a.vehicle_type AS agent_vehicle, a.vehicle_number AS agent_vehicle_number,
            a.lat AS agent_lat, a.lng AS agent_lng, a.location_at AS agent_location_at, a.code AS agent_code,
            f.name AS franchise_name, f.code AS franchise_code, f.upi_id AS city_upi_id, f.upi_name AS city_upi_name, f.upi_qr_url AS city_upi_qr_url,
            r.shop_rating, r.agent_rating, r.comment AS rating_comment
       FROM orders o
       JOIN shops s ON s.id = o.shop_id
       JOIN customers c ON c.id = o.customer_id
       JOIN franchises f ON f.id = o.franchise_id
       LEFT JOIN agents a ON a.id = o.agent_id
       LEFT JOIN order_ratings r ON r.order_id = o.id
      WHERE o.id = $1 ${col ? `AND o.${col} = $2` : ''}`,
    col ? [orderId, viewer.id] : [orderId],
  );
  if (!o) throw notFound('Order not found');

  const [{ rows: items }, { rows: events }] = await Promise.all([
    query('SELECT product_id, product_name, unit_label, unit_grams, unit_price, quantity, line_total FROM order_items WHERE order_id = $1 ORDER BY id', [orderId]),
    query('SELECT event, note, actor_type, created_at FROM order_events WHERE order_id = $1 ORDER BY created_at, id', [orderId]),
  ]);
  o.items = items;
  o.events = events;
  if (o.group_id) o.group = await loadGroup(o, viewer.role);

  if (viewer.role === 'admin' || viewer.role === 'super') {
    const { rows: offers } = await query(
      `SELECT d.agent_id, a.name AS agent_name, d.round, d.distance_km, d.status, d.offered_at, d.responded_at
         FROM dispatch_offers d JOIN agents a ON a.id = d.agent_id WHERE d.order_id = $1 ORDER BY d.offered_at, d.id`,
      [orderId],
    );
    o.offers = offers;
    return o;
  }
  return redact(o, viewer.role);
}

/**
 * A combined order (one checkout, several shops, one rider): the other parts and the totals of the whole delivery.
 *  - customer / agent / admin: every part with its shop, items and status (the rider collects from each shop)
 *  - shop: only how many shops and their names (it packs its own part; the rider also collects elsewhere)
 */
async function loadGroup(o, role) {
  const { rows: parts } = await query(
    `SELECT x.id, x.order_no, x.status, x.shop_id, x.items_total, x.delivery_fee, x.total, x.accepted_at, x.ready_at, x.picked_up_at,
            x.cancel_reason, (x.id = g.lead_order_id) AS is_lead,
            s.shop_name, s.shop_type, s.phone AS shop_phone, s.address_line AS shop_address, s.landmark AS shop_landmark, s.lat AS shop_lat, s.lng AS shop_lng, (s.pin_at IS NOT NULL) AS shop_pin_exact, (SELECT a.name FROM areas a WHERE a.id = s.area_id) AS shop_area, (SELECT f2.name FROM franchises f2 WHERE f2.id = s.franchise_id) AS shop_city,
            COALESCE((SELECT json_agg(json_build_object('product_id', oi.product_id, 'product_name', oi.product_name, 'unit_label', oi.unit_label, 'unit_grams', oi.unit_grams, 'quantity', oi.quantity,
                                                        'unit_price', oi.unit_price, 'line_total', oi.line_total) ORDER BY oi.id)
                        FROM order_items oi WHERE oi.order_id = x.id), '[]') AS items
       FROM orders x JOIN order_groups g ON g.id = x.group_id JOIN shops s ON s.id = x.shop_id
      WHERE x.group_id = $1 ORDER BY (x.id = g.lead_order_id) DESC, x.id`,
    [o.group_id],
  );
  const live = parts.filter((p) => !['cancelled', 'rejected'].includes(p.status));
  const sum = (k) => Math.round(live.reduce((s, p) => s + Number(p[k]), 0) * 100) / 100;
  const group = {
    id: o.group_id, size: parts.length, live_count: live.length,
    lead_order_id: parts.find((p) => p.is_lead)?.id ?? null,
    items_total: sum('items_total'), delivery_fee: sum('delivery_fee'), total: sum('total'),
  };
  if (role === 'shop') return { id: group.id, size: group.size, live_count: group.live_count, shops: parts.map((p) => p.shop_name) };   // a shop never sees another shop's bill
  return { ...group, parts };
}

const SHOP_HIDE = ['delivery_otp', 'customer_phone', 'address', 'drop_lat', 'drop_lng', 'agent_earning', 'platform_income', 'franchise_earning', 'hq_earning', 'franchise_share_pct', 'agent_lat', 'agent_lng'];
const AGENT_HIDE = ['delivery_otp', 'commission_amount', 'commission_pct', 'shop_earning', 'platform_income', 'franchise_earning', 'hq_earning', 'franchise_share_pct'];
const CUSTOMER_HIDE = ['commission_amount', 'commission_pct', 'shop_earning', 'agent_earning', 'platform_income', 'franchise_earning', 'hq_earning', 'franchise_share_pct', 'customer_phone'];

export function redact(o, role) {
  const hide = role === 'shop' ? SHOP_HIDE : role === 'agent' ? AGENT_HIDE : role === 'customer' ? CUSTOMER_HIDE : [];
  const out = { ...o };
  for (const k of hide) delete out[k];
  if (role === 'shop') out.customer_name = (o.customer_name || '').split(' ')[0];
  if (role === 'customer' && !['accepted', 'ready', 'picked_up'].includes(o.status)) {
    // live partner location only while the order is on its way
    delete out.agent_lat; delete out.agent_lng; delete out.agent_location_at;
  }
  if (role === 'customer' && ['delivered', 'cancelled', 'rejected'].includes(o.status)) delete out.delivery_otp;
  return out;
}

/** Compact list rows */
export const ORDER_LIST_SQL = `
  SELECT o.id, o.order_no, o.status, o.dispatch_status, o.placed_at, o.accepted_at, o.delivered_at, o.items_total, o.delivery_fee, o.total,
         o.payment_method, o.payment_status, o.collected_via, o.upi_verified_at, o.distance_km, o.franchise_id, o.shop_id, o.agent_id, o.customer_id,
         o.shop_earning, o.agent_earning, o.commission_amount, o.platform_income, o.franchise_earning, o.hq_earning, o.cancel_reason, o.cancelled_by,
         o.source, o.price_request_id, o.discount, o.scheduled_for, o.scheduled_slot, o.group_id,
         CASE WHEN o.group_id IS NOT NULL THEN (SELECT count(*) FROM orders gx WHERE gx.group_id = o.group_id) END AS group_size,
         CASE WHEN o.group_id IS NOT NULL THEN (SELECT lead_order_id FROM order_groups gg WHERE gg.id = o.group_id) END AS group_lead_id,
         s.shop_name, a.name AS agent_name, a.phone AS agent_phone, c.name AS customer_name, f.code AS franchise_code,
         (SELECT count(*) FROM order_items oi WHERE oi.order_id = o.id) AS item_count,
         (SELECT string_agg(oi.product_name, ', ' ORDER BY oi.id) FROM order_items oi WHERE oi.order_id = o.id) AS item_names
    FROM orders o
    JOIN shops s ON s.id = o.shop_id
    JOIN customers c ON c.id = o.customer_id
    JOIN franchises f ON f.id = o.franchise_id
    LEFT JOIN agents a ON a.id = o.agent_id`;

/** SQL: this order is waiting for a rider (a combined order waits on its lead part, once no shop is still deciding) */
export const NEEDS_RIDER = (a = 'o') => `(${a}.status IN ('accepted','ready') AND ${a}.agent_id IS NULL
  AND (${a}.group_id IS NULL OR (${a}.id = (SELECT lead_order_id FROM order_groups WHERE id = ${a}.group_id)
       AND NOT EXISTS (SELECT 1 FROM orders px WHERE px.group_id = ${a}.group_id AND px.status = 'placed'))))`;

export const OPEN_STATUSES = ['placed', 'accepted', 'ready', 'picked_up'];
