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
            s.lat AS shop_lat, s.lng AS shop_lng, s.code AS shop_code,
            c.name AS customer_name, c.phone AS customer_phone,
            a.name AS agent_name, a.phone AS agent_phone, a.vehicle_type AS agent_vehicle, a.vehicle_number AS agent_vehicle_number,
            a.lat AS agent_lat, a.lng AS agent_lng, a.location_at AS agent_location_at, a.code AS agent_code,
            f.name AS franchise_name, f.code AS franchise_code, f.upi_id AS city_upi_id, f.upi_name AS city_upi_name,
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
         o.source, o.price_request_id, o.discount, o.scheduled_for, o.scheduled_slot,
         s.shop_name, a.name AS agent_name, c.name AS customer_name, f.code AS franchise_code,
         (SELECT count(*) FROM order_items oi WHERE oi.order_id = o.id) AS item_count,
         (SELECT string_agg(oi.product_name, ', ' ORDER BY oi.id) FROM order_items oi WHERE oi.order_id = o.id) AS item_names
    FROM orders o
    JOIN shops s ON s.id = o.shop_id
    JOIN customers c ON c.id = o.customer_id
    JOIN franchises f ON f.id = o.franchise_id
    LEFT JOIN agents a ON a.id = o.agent_id`;

export const OPEN_STATUSES = ['placed', 'accepted', 'ready', 'picked_up'];
