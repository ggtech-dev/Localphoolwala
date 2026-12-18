import { query, one } from '../db.js';
import { notFound } from './errors.js';

/**
 * "Get your price" talks between a customer and the city team.
 * Customers never see which shop the team is talking to until the order is placed,
 * nor the team's notes; the team sees everything for its own city.
 */
export const PR_LIST_SQL = `
  SELECT r.id, r.request_no, r.franchise_id, r.title, r.pooja_date, r.time_slot, r.status, r.current_amount, r.customer_amount,
         r.is_final, r.counter_count, r.expires_at, r.order_id, r.close_reason, r.created_at, r.updated_at,
         jsonb_array_length(r.items) + jsonb_array_length(r.extras) AS line_count,
         c.name AS customer_name, c.phone AS customer_phone, s.shop_name, f.code AS franchise_code, f.name AS franchise_name,
         t.slug AS template_slug, t.icon, o.order_no, o.status AS order_status, o.agent_id AS order_agent_id
    FROM price_requests r
    JOIN customers c ON c.id = r.customer_id
    JOIN franchises f ON f.id = r.franchise_id
    LEFT JOIN shops s ON s.id = r.shop_id
    LEFT JOIN pooja_templates t ON t.id = r.template_id
    LEFT JOIN orders o ON o.id = r.order_id`;

/** Close talks whose time is over before anybody looks at them */
export const expireTalks = () => query('SELECT fn_pr_expire()');

export async function loadPriceRequest(id, viewer) {
  await expireTalks();
  const scope = viewer.role === 'customer' ? 'r.customer_id' : viewer.role === 'admin' ? 'r.franchise_id' : null;
  const r = await one(
    `SELECT r.*, c.name AS customer_name, c.phone AS customer_phone, s.shop_name, s.phone AS shop_phone,
            f.code AS franchise_code, f.name AS franchise_name, f.delivery_fee AS flat_fee, f.delivery_fee_slabs,
            t.slug AS template_slug, t.icon, o.order_no, o.status AS order_status, o.agent_id AS order_agent_id,
            fn_pr_min_counter(r.current_amount) AS min_counter
       FROM price_requests r
       JOIN customers c ON c.id = r.customer_id
       JOIN franchises f ON f.id = r.franchise_id
       LEFT JOIN shops s ON s.id = r.shop_id
       LEFT JOIN pooja_templates t ON t.id = r.template_id
       LEFT JOIN orders o ON o.id = r.order_id
      WHERE r.id = $1 ${scope ? `AND ${scope} = $2` : ''}`,
    scope ? [id, viewer.id] : [id],
  );
  if (!r) throw notFound('Price request not found');
  const { rows: offers } = await query(
    `SELECT po.id, po.side, po.amount, po.lines, po.delivery_fee, po.discount, po.is_final, po.message, po.created_at,
            s.shop_name, ad.name AS admin_name
       FROM price_offers po LEFT JOIN shops s ON s.id = po.shop_id LEFT JOIN admins ad ON ad.id = po.admin_id
      WHERE po.request_id = $1 ORDER BY po.id`,
    [id],
  );
  r.offers = offers;
  r.can_counter = r.status === 'quoted' && !r.is_final && r.counter_count < 2;
  r.counters_left = 2 - r.counter_count;

  if (viewer.role === 'customer') {
    // the customer deals with the LocalPhoolwala team; the shop is named once the order is placed
    const shown = r.status === 'accepted';
    for (const k of ['customer_phone', 'shop_phone', 'flat_fee', 'delivery_fee_slabs', 'franchise_id']) delete r[k];
    if (!shown) delete r.shop_name;
    r.offers = offers.map(({ admin_name, shop_name, ...o }) => (shown ? { ...o, shop_name } : o));
    return r;
  }

  // team view: the city's shops to call, nearest to the customer first, with their app prices for these items
  const ids = r.items.map((i) => i.product_id);
  const { rows: shops } = await query(
    `SELECT s.id, s.shop_name, s.shop_type, s.owner_name, s.phone, s.address_line, s.landmark, fn_shop_accepting(s.id) AS open_now,
            round(fn_distance_km(s.lat, s.lng, $2, $3)::numeric, 1) AS distance_km,
            (SELECT COALESCE(jsonb_object_agg(sp.product_id, sp.price), '{}') FROM shop_products sp
              WHERE sp.shop_id = s.id AND sp.product_id = ANY($4::int[]) AND sp.is_available AND sp.review_status = 'approved') AS prices
       FROM shops s WHERE s.franchise_id = $1 AND s.status = 'approved'
      ORDER BY (s.shop_type <> 'flowers'), distance_km, s.id`,
    [r.franchise_id, r.drop_lat, r.drop_lng, ids],
  );
  r.shops = shops;
  const { rows: products } = await query(
    `SELECT id, suggested_price FROM products WHERE id = ANY($1::int[])`, [ids]);
  r.suggested_prices = Object.fromEntries(products.map((p) => [p.id, p.suggested_price]));
  return r;
}
