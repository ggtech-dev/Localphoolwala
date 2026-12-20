import { Router } from 'express';
import { z } from 'zod';
import { query, one, tx } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { notFound, badRequest } from '../lib/errors.js';
import { parse, zPhone, zLat, zLng, zPincode, zText, zOptText, zId } from '../lib/util.js';
import { loadOrder, ORDER_LIST_SQL } from '../lib/orders.js';
import { loadPriceRequest, PR_LIST_SQL, expireTalks } from '../lib/priceRequests.js';

import { mountCustomerSubs } from './subscriptions.js';

export const customerRouter = Router();
customerRouter.use(requireAuth('customer'));

customerRouter.get('/me', (req, res) => res.json(req.user));

customerRouter.put('/me', async (req, res) => {
  const b = parse(z.object({ name: zText(80).min(2), email: z.string().trim().email().optional().or(z.literal('')) }), req.body);
  const row = await one('UPDATE customers SET name = $2, email = $3 WHERE id = $1 RETURNING id, name, phone, email', [req.user.id, b.name, b.email || null]);
  res.json(row);
});

// ---------------------------------------------------------------------------
// Addresses (each with a map pin)
// ---------------------------------------------------------------------------
const addressBody = z.object({
  label: zText(30).default('Home'),
  contact_name: zText(80).min(2, 'enter the receiver name'),
  contact_phone: zPhone,
  line1: zText(200).min(5, 'enter house no., street and area'),
  landmark: zOptText(120),
  city: zText(60).min(2),
  pincode: zPincode,
  lat: zLat,
  lng: zLng,
  is_default: z.boolean().optional(),
  area_id: z.coerce.number().int().positive().optional().nullable(),
  pin_exact: z.boolean().default(true),                  // false = the area's point (no phone location): the rider calls
  pin_accuracy_m: z.coerce.number().int().min(0).max(100000).optional().nullable(),
});
/** We deliver only inside our cities: a clear message instead of an address no shop can reach */
async function checkServed(b) {
  const r = await one('SELECT fn_franchise_for_point($1, $2) AS fid', [b.lat, b.lng]);
  if (!r?.fid) {
    const { rows } = await query(`SELECT name FROM franchises WHERE status = 'active' ORDER BY name`);
    throw badRequest(`We deliver only in ${rows.map((x) => x.name).join(' and ') || 'our cities'} for now. Choose your city and area.`);
  }
}

const ADDRESS_COLS = `id, label, contact_name, contact_phone, line1, landmark, city, pincode, lat, lng, is_default, area_id, pin_exact, pin_accuracy_m,
  (SELECT name FROM areas WHERE id = area_id) AS area_name,
  (SELECT name FROM franchises WHERE id = fn_franchise_for_point(lat, lng)) AS serviceable_city`;

customerRouter.get('/addresses', async (req, res) => {
  const { rows } = await query(
    `SELECT ${ADDRESS_COLS} FROM customer_addresses WHERE customer_id = $1 AND deleted_at IS NULL ORDER BY is_default DESC, id DESC`,
    [req.user.id],
  );
  res.json(rows);
});

customerRouter.post('/addresses', async (req, res) => {
  const b = parse(addressBody, req.body);
  await checkServed(b);
  const row = await tx(async (c) => {
    const { rows: [{ n }] } = await c.query('SELECT count(*)::int AS n FROM customer_addresses WHERE customer_id = $1 AND deleted_at IS NULL', [req.user.id]);
    const makeDefault = b.is_default || n === 0;
    if (makeDefault) await c.query('UPDATE customer_addresses SET is_default = FALSE WHERE customer_id = $1', [req.user.id]);
    const { rows } = await c.query(
      `INSERT INTO customer_addresses (customer_id, label, contact_name, contact_phone, line1, landmark, city, pincode, lat, lng, is_default, area_id, pin_exact, pin_accuracy_m)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING ${ADDRESS_COLS}`,
      [req.user.id, b.label, b.contact_name, b.contact_phone, b.line1, b.landmark, b.city, b.pincode, b.lat, b.lng, makeDefault, b.area_id ?? null, b.pin_exact, b.pin_accuracy_m ?? null],
    );
    return rows[0];
  });
  res.status(201).json(row);
});

customerRouter.put('/addresses/:id', async (req, res) => {
  const b = parse(addressBody, req.body);
  await checkServed(b);
  const row = await tx(async (c) => {
    if (b.is_default) await c.query('UPDATE customer_addresses SET is_default = FALSE WHERE customer_id = $1', [req.user.id]);
    const { rows } = await c.query(
      `UPDATE customer_addresses SET label=$3, contact_name=$4, contact_phone=$5, line1=$6, landmark=$7, city=$8, pincode=$9, lat=$10, lng=$11,
              is_default = COALESCE($12, is_default), area_id=$13, pin_exact=$14, pin_accuracy_m=$15
        WHERE id = $1 AND customer_id = $2 AND deleted_at IS NULL RETURNING ${ADDRESS_COLS}`,
      [Number(req.params.id) || 0, req.user.id, b.label, b.contact_name, b.contact_phone, b.line1, b.landmark, b.city, b.pincode, b.lat, b.lng, b.is_default ?? null, b.area_id ?? null, b.pin_exact, b.pin_accuracy_m ?? null],
    );
    return rows[0];
  });
  if (!row) throw notFound('Address not found');
  res.json(row);
});

customerRouter.delete('/addresses/:id', async (req, res) => {
  const r = await query('UPDATE customer_addresses SET deleted_at = now(), is_default = FALSE WHERE id = $1 AND customer_id = $2 AND deleted_at IS NULL', [Number(req.params.id) || 0, req.user.id]);
  if (!r.rowCount) throw notFound('Address not found');
  res.json({ ok: true });
});

// ---------------------------------------------------------------------------
// Cart quote and orders
// ---------------------------------------------------------------------------
const items = z.array(z.object({ product_id: zId, quantity: z.coerce.number().int().min(1).max(500) })).min(1, 'your cart is empty').max(50);

/** Price the cart exactly as the order will be priced (same database function). */
customerRouter.post('/quote', async (req, res) => {
  const b = parse(z.object({ shop_id: zId, items, address_id: zId.optional(), lat: zLat.optional(), lng: zLng.optional() }), req.body);
  let lat = b.lat, lng = b.lng;
  if (b.address_id) {
    const a = await one('SELECT lat, lng FROM customer_addresses WHERE id = $1 AND customer_id = $2 AND deleted_at IS NULL', [b.address_id, req.user.id]);
    if (!a) throw notFound('Address not found');
    ({ lat, lng } = a);
  }
  if (lat == null || lng == null) throw notFound('Choose a delivery address');
  const { quote } = await one('SELECT fn_quote($1, $2::jsonb, $3, $4) AS quote', [b.shop_id, JSON.stringify(b.items), lat, lng]);
  res.json(quote);
});

/** A basket from 1–3 shops (flowers + pooja + fruits): one bill, one rider. Same database function the order uses. */
const carts = z.array(z.object({ shop_id: zId, items })).min(1, 'your cart is empty').max(5);
customerRouter.post('/quote-cart', async (req, res) => {
  const b = parse(z.object({ carts, address_id: zId.optional(), lat: zLat.optional(), lng: zLng.optional() }), req.body);
  let lat = b.lat, lng = b.lng;
  if (b.address_id) {
    const a = await one('SELECT lat, lng FROM customer_addresses WHERE id = $1 AND customer_id = $2 AND deleted_at IS NULL', [b.address_id, req.user.id]);
    if (!a) throw notFound('Address not found');
    ({ lat, lng } = a);
  }
  if (lat == null || lng == null) throw notFound('Choose a delivery address');
  const { quote } = await one('SELECT fn_quote_cart($1::jsonb, $2, $3) AS quote', [JSON.stringify(b.carts), lat, lng]);
  res.json(quote);
});

// One shop: { shop_id, items }. Several shops: { carts: [{ shop_id, items }, ...] } → one combined order (returns its lead part).
customerRouter.post('/orders', async (req, res) => {
  const b = parse(z.object({
    shop_id: zId.optional(), items: items.optional(), carts: carts.optional(), address_id: zId,
    payment_method: z.enum(['cod', 'upi_on_delivery']),
    note: zOptText(300),
  }).refine((x) => x.carts || (x.shop_id && x.items), { message: 'your cart is empty' }), req.body);
  const list = b.carts || [{ shop_id: b.shop_id, items: b.items }];
  let id;
  if (list.length === 1) {
    ({ id } = await one('SELECT fn_place_order($1, $2, $3::jsonb, $4, $5, $6) AS id',
      [req.user.id, list[0].shop_id, JSON.stringify(list[0].items), b.address_id, b.payment_method, b.note]));
  } else {
    const { g } = await one('SELECT fn_place_group($1, $2::jsonb, $3, $4, $5) AS g',
      [req.user.id, JSON.stringify(list), b.address_id, b.payment_method, b.note]);
    id = g.lead_order_id;
  }
  res.status(201).json(await loadOrder(id, { role: 'customer', id: req.user.id }));
});

customerRouter.get('/orders', async (req, res) => {
  // a combined order shows once (its lead part) with the total and shops of the whole delivery
  const { rows } = await query(
    `SELECT * FROM (${ORDER_LIST_SQL} WHERE o.customer_id = $1) q
      WHERE q.group_id IS NULL OR q.id = q.group_lead_id
      ORDER BY q.placed_at DESC LIMIT 100`, [req.user.id]);
  const groupIds = rows.filter((r) => r.group_id).map((r) => r.group_id);
  const { rows: groups } = groupIds.length ? await query(
    `SELECT x.group_id, string_agg(s.shop_name, ' + ' ORDER BY x.id) AS shop_names,
            sum(x.total) FILTER (WHERE x.status NOT IN ('cancelled','rejected')) AS live_total, sum(x.total) AS full_total,
            sum(x.item_count) AS item_count
       FROM (SELECT o.*, (SELECT count(*) FROM order_items oi WHERE oi.order_id = o.id) AS item_count FROM orders o WHERE o.group_id = ANY($1)) x
       JOIN shops s ON s.id = x.shop_id GROUP BY x.group_id`, [groupIds]) : { rows: [] };
  const byGroup = Object.fromEntries(groups.map((g) => [g.group_id, g]));
  res.json(rows.map(({ shop_earning, agent_earning, commission_amount, platform_income, franchise_earning, hq_earning, ...r }) => {
    const g = r.group_id && byGroup[r.group_id];
    return g ? { ...r, shop_name: g.shop_names, total: g.live_total ?? g.full_total,   // all parts called off: show what the whole order was
       item_count: g.item_count } : r;
  }));
});

customerRouter.get('/orders/:id', async (req, res) => {
  res.json(await loadOrder(Number(req.params.id) || 0, { role: 'customer', id: req.user.id }));
});

customerRouter.post('/orders/:id/cancel', async (req, res) => {
  const b = parse(z.object({ reason: zText(200).min(3, 'tell us why') }), req.body);
  await query('SELECT fn_cancel_order($1, $2, $3, $4)', [Number(req.params.id) || 0, 'customer', req.user.id, b.reason]);
  res.json(await loadOrder(Number(req.params.id), { role: 'customer', id: req.user.id }));
});

customerRouter.post('/orders/:id/rate', async (req, res) => {
  const b = parse(z.object({
    shop_rating: z.coerce.number().int().min(1).max(5),
    agent_rating: z.coerce.number().int().min(1).max(5).optional().nullable(),
    comment: zOptText(500),
  }), req.body);
  await query('SELECT fn_rate_order($1, $2, $3, $4, $5)', [Number(req.params.id) || 0, req.user.id, b.shop_rating, b.agent_rating ?? null, b.comment]);
  res.json(await loadOrder(Number(req.params.id), { role: 'customer', id: req.user.id }));
});

// ---------------------------------------------------------------------------
// "Big pooja? Get your price": the customer sends a list, the city team replies with a price,
// the customer may bargain twice, then accepts (order placed) or cancels.
// ---------------------------------------------------------------------------
customerRouter.get('/price-requests', async (req, res) => {
  await expireTalks();
  const { rows } = await query(`${PR_LIST_SQL} WHERE r.customer_id = $1 ORDER BY r.created_at DESC LIMIT 50`, [req.user.id]);
  res.json(rows.map(({ customer_phone, shop_name, ...r }) => (r.status === 'accepted' ? { ...r, shop_name } : r)));
});

customerRouter.post('/price-requests', async (req, res) => {
  const b = parse(z.object({
    template_id: zId.optional().nullable(),
    title: zText(80).min(3, 'give your pooja a name'),
    pooja_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'choose the pooja date'),
    time_slot: zText(60).min(3, 'choose a time'),
    address_id: zId,
    items: z.array(z.object({ product_id: zId, quantity: z.coerce.number().int().min(1).max(5000) })).max(60).default([]),
    extras: z.array(z.object({ name: zText(80), quantity: zOptText(40) })).max(40).default([]),
    note: zOptText(500),
  }), req.body);
  const { id } = await one('SELECT fn_pr_create($1, $2, $3, $4::date, $5, $6, $7::jsonb, $8::jsonb, $9) AS id',
    [req.user.id, b.template_id ?? null, b.title, b.pooja_date, b.time_slot, b.address_id, JSON.stringify(b.items), JSON.stringify(b.extras), b.note]);
  res.status(201).json(await loadPriceRequest(id, { role: 'customer', id: req.user.id }));
});

customerRouter.get('/price-requests/:id', async (req, res) => {
  res.json(await loadPriceRequest(Number(req.params.id) || 0, { role: 'customer', id: req.user.id }));
});

customerRouter.post('/price-requests/:id/counter', async (req, res) => {
  const b = parse(z.object({ amount: z.coerce.number().positive('enter your price').max(10_000_000), message: zOptText(300) }), req.body);
  await query('SELECT fn_pr_counter($1, $2, $3, $4)', [Number(req.params.id) || 0, req.user.id, b.amount, b.message]);
  res.json(await loadPriceRequest(Number(req.params.id), { role: 'customer', id: req.user.id }));
});

customerRouter.post('/price-requests/:id/accept', async (req, res) => {
  await query('SELECT fn_pr_accept($1, $2)', [Number(req.params.id) || 0, req.user.id]);
  res.json(await loadPriceRequest(Number(req.params.id), { role: 'customer', id: req.user.id }));
});

customerRouter.post('/price-requests/:id/cancel', async (req, res) => {
  const b = parse(z.object({ reason: zOptText(200) }), req.body);
  await query('SELECT fn_pr_cancel($1, $2, $3)', [Number(req.params.id) || 0, req.user.id, b.reason]);
  res.json(await loadPriceRequest(Number(req.params.id), { role: 'customer', id: req.user.id }));
});

// Daily pooja flowers — monthly subscription (routes in ./subscriptions.js)
mountCustomerSubs(customerRouter);
