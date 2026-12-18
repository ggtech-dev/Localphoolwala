import { query, one } from '../db.js';
import { notFound } from './errors.js';

/**
 * Daily pooja flowers — monthly subscription (see migrations/012_subscriptions.sql).
 * The customer deals with the LocalPhoolwala city team: the shop's name and its money per pack
 * are team-only; the customer sees the shop once the plan is active.
 */
export const SUB_LIST_SQL = `
  SELECT s.id, s.sub_no, s.franchise_id, s.title, s.days_of_week, s.time_slot, s.months, s.start_date, s.end_date, s.status,
         s.deliveries_planned, s.estimate, s.price, s.shop_pack_price, s.call_me, s.called_at, s.pay_method, s.pay_ref, s.paid_claimed_at,
         s.activated_at, s.refund_amount, s.close_reason, s.closed_at, s.created_at, s.updated_at, s.renewed_from,
         jsonb_array_length(s.items) AS item_count, s.address->>'line1' AS address_line,
         c.name AS customer_name, c.phone AS customer_phone, sh.shop_name, a.name AS agent_name,
         f.code AS franchise_code, f.name AS franchise_name, p.slug AS pack_slug, p.icon,
         (SELECT count(*) FROM subscription_deliveries d WHERE d.subscription_id = s.id AND d.status = 'delivered')::int AS delivered_count,
         (SELECT count(*) FROM subscription_deliveries d WHERE d.subscription_id = s.id AND d.status IN ('planned','packed'))::int AS left_count,
         (SELECT min(day) FROM subscription_deliveries d WHERE d.subscription_id = s.id AND d.status IN ('planned','packed')) AS next_day
    FROM subscriptions s
    JOIN customers c ON c.id = s.customer_id
    JOIN franchises f ON f.id = s.franchise_id
    LEFT JOIN shops sh ON sh.id = s.shop_id
    LEFT JOIN agents a ON a.id = s.agent_id
    LEFT JOIN subscription_packs p ON p.id = s.pack_id`;

/** Team-only fields a customer never receives */
const TEAM_ONLY = ['shop_pack_price', 'customer_phone', 'franchise_id', 'quoted_by', 'activated_by', 'shop_id', 'agent_id'];

/** Catalogue categories whose flowers can go into a daily pack */
export const SUB_CATEGORIES = ['daily-pooja', 'loose-flowers', 'pooja-leaves', 'god-seasonal-flowers', 'garlands'];

export const tickSubs = () => query('SELECT fn_sub_tick()');

export function forCustomerList(r) {
  const out = { ...r };
  for (const k of TEAM_ONLY) delete out[k];
  if (!['active', 'completed', 'stopped'].includes(r.status)) { delete out.shop_name; delete out.agent_name; }
  return out;
}

/** One subscription with its deliveries; viewer = { role: 'customer'|'admin'|'super', id } (admin id = franchise id) */
export async function loadSubscription(id, viewer) {
  await tickSubs();
  const scope = viewer.role === 'customer' ? 's.customer_id' : viewer.role === 'admin' ? 's.franchise_id' : null;
  const s = await one(
    `SELECT s.*, c.name AS customer_name, c.phone AS customer_phone, sh.shop_name, sh.phone AS shop_phone,
            a.name AS agent_name, a.phone AS agent_phone, f.code AS franchise_code, f.name AS franchise_name,
            f.upi_id AS city_upi_id, f.upi_name AS city_upi_name, p.slug AS pack_slug, p.icon, p.name AS pack_name,
            qa.name AS quoted_by_name, aa.name AS activated_by_name, rf.sub_no AS renewed_from_no,
            (SELECT x.id FROM subscriptions x WHERE x.renewed_from = s.id AND x.status NOT IN ('cancelled','declined') ORDER BY x.id DESC LIMIT 1) AS renewed_to,
            fn_sub_day_price(s.franchise_id, s.items) AS day_price_now
       FROM subscriptions s
       JOIN customers c ON c.id = s.customer_id
       JOIN franchises f ON f.id = s.franchise_id
       LEFT JOIN shops sh ON sh.id = s.shop_id
       LEFT JOIN agents a ON a.id = s.agent_id
       LEFT JOIN subscription_packs p ON p.id = s.pack_id
       LEFT JOIN admins qa ON qa.id = s.quoted_by
       LEFT JOIN admins aa ON aa.id = s.activated_by
       LEFT JOIN subscriptions rf ON rf.id = s.renewed_from
      WHERE s.id = $1 ${scope ? `AND ${scope} = $2` : ''}`,
    scope ? [id, viewer.id] : [id],
  );
  if (!s) throw notFound('Subscription not found');

  const { rows: deliveries } = await query(
    `SELECT d.id, d.day, d.status, d.packed_at, d.delivered_at, d.skipped_at, d.note, d.shop_amount, d.shop_id, d.agent_id,
            sh.shop_name, a.name AS agent_name, fn_sub_can_change(d.day) AS can_change
       FROM subscription_deliveries d LEFT JOIN shops sh ON sh.id = d.shop_id LEFT JOIN agents a ON a.id = d.agent_id
      WHERE d.subscription_id = $1 ORDER BY d.day`, [id]);
  const n = (st) => deliveries.filter((d) => st.includes(d.status)).length;
  s.counts = { delivered: n(['delivered']), left: n(['planned', 'packed']), skipped: n(['skipped']), missed: n(['missed']), cancelled: n(['cancelled']) };
  s.next_day = deliveries.find((d) => ['planned', 'packed'].includes(d.status))?.day ?? null;

  const { rows: images } = await query('SELECT id, image_url FROM products WHERE id = ANY($1::int[])', [s.items.map((i) => i.product_id)]);
  const img = Object.fromEntries(images.map((r) => [r.id, r.image_url]));
  s.items = s.items.map((i) => ({ ...i, image_url: img[i.product_id] ?? null }));

  if (viewer.role === 'customer') {
    const shown = ['active', 'completed', 'stopped'].includes(s.status);
    for (const k of [...TEAM_ONLY, 'shop_phone', 'quoted_by_name', 'activated_by_name', 'day_price_now']) delete s[k];
    if (!shown) { delete s.shop_name; delete s.agent_name; delete s.agent_phone; }
    if (s.status !== 'quoted') { delete s.city_upi_id; delete s.city_upi_name; }
    s.deliveries = deliveries.map(({ shop_amount, shop_id, agent_id, shop_name, agent_name, ...d }) => d);
    s.can_cancel = ['requested', 'quoted'].includes(s.status);
    s.can_pay = s.status === 'quoted';
    s.can_renew = ['active', 'completed'].includes(s.status) && !s.renewed_to;
    return s;
  }

  s.deliveries = deliveries;
  if (viewer.role === 'super') return s;

  // team view: flower shops of the city, nearest first, with their price for ONE pack of this list
  const ids = s.items.map((i) => i.product_id);
  const { rows: shops } = await query(
    `SELECT sh.id, sh.shop_name, sh.owner_name, sh.phone, sh.address_line, round(fn_distance_km(sh.lat, sh.lng, $2, $3)::numeric, 1) AS distance_km,
            (SELECT count(*) FROM shop_products sp WHERE sp.shop_id = sh.id AND sp.product_id = ANY($4::int[]) AND sp.review_status = 'approved')::int AS has_items,
            (SELECT sum(sp.price * (i->>'quantity')::int) FROM jsonb_array_elements($5::jsonb) i
               JOIN shop_products sp ON sp.shop_id = sh.id AND sp.product_id = (i->>'product_id')::int AND sp.review_status = 'approved') AS pack_price,
            (SELECT count(*) FROM subscription_deliveries d WHERE d.shop_id = sh.id AND d.day = fn_ist_today() + 1 AND d.status IN ('planned','packed'))::int AS packs_tomorrow
       FROM shops sh WHERE sh.franchise_id = $1 AND sh.status = 'approved' AND sh.shop_type = 'flowers'
      ORDER BY distance_km, sh.id`,
    [s.franchise_id, s.drop_lat, s.drop_lng, ids, JSON.stringify(s.items)],
  );
  const { rows: agents } = await query(
    `SELECT a.id, a.name, a.phone, a.is_online, round(fn_distance_km(a.lat, a.lng, $2, $3)::numeric, 1) AS distance_km,
            (SELECT count(*) FROM subscription_deliveries d WHERE d.agent_id = a.id AND d.day = fn_ist_today() + 1 AND d.status IN ('planned','packed'))::int AS drops_tomorrow
       FROM agents a WHERE a.franchise_id = $1 AND a.status = 'approved' ORDER BY distance_km NULLS LAST, a.id`,
    [s.franchise_id, s.drop_lat, s.drop_lng]);
  const { rows: prices } = await query('SELECT id, suggested_price FROM products WHERE id = ANY($1::int[])', [ids]);
  s.shops = shops;
  s.agents = agents;
  s.suggested_prices = Object.fromEntries(prices.map((p) => [p.id, p.suggested_price]));
  return s;
}

/** Packs and helpers the customer page needs for a city (franchise may be null → catalogue prices) */
export async function packsFor(franchiseId) {
  const { rows: packs } = await query(
    `SELECT p.id, p.slug, p.name, p.name_te, p.description, p.icon, p.sort_order,
            (SELECT jsonb_agg(jsonb_build_object('product_id', pr.id, 'quantity', (i->>'quantity')::int, 'name', pr.name, 'name_te', pr.name_te,
                                                 'unit_label', pr.unit_label, 'unit_grams', pr.unit_grams, 'image_url', pr.image_url) ORDER BY o)
               FROM jsonb_array_elements(p.items) WITH ORDINALITY AS x(i, o) JOIN products pr ON pr.id = (i->>'product_id')::int) AS items,
            ceil(fn_sub_day_price($1, p.items)) AS day_price,
            fn_sub_estimate($1, p.items, 30, 1) AS month_price
       FROM subscription_packs p WHERE p.is_active ORDER BY p.sort_order, p.id`, [franchiseId]);
  // flowers the customer can put in their own pack: the everyday pooja kinds (no bouquets / wedding / decoration items)
  const { rows: products } = await query(
    `SELECT pr.id, pr.slug, pr.name, pr.name_te, pr.unit_label, pr.unit_grams, pr.sell_unit, pr.image_url,
            ceil(fn_sub_day_price($1, jsonb_build_array(jsonb_build_object('product_id', pr.id, 'quantity', 1)))) AS price
       FROM products pr WHERE pr.is_active AND pr.department = 'flowers'
        AND EXISTS (SELECT 1 FROM product_categories pc JOIN categories c ON c.id = pc.category_id
                     WHERE pc.product_id = pr.id AND c.slug = ANY($2::text[]))
      ORDER BY pr.sort_order, pr.id`, [franchiseId, SUB_CATEGORIES]);
  const { slots } = await one('SELECT fn_sub_slots() AS slots');
  return { packs, products, slots, discount_pct: 5, from_month: packs.length ? Math.min(...packs.map((p) => Number(p.month_price))) : null };
}
