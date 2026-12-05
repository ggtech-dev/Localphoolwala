// Pooja price requests — the customer sends a list, the shop sends a price, the customer may bargain,
// the shop can make a price FINAL, and when one side accepts the other's price a normal order is placed.
//
// Rules (also explained to both sides on screen):
//   • the customer may make at most MAX_COUNTERS counter-offers; after that the shop's next price is final
//   • a counter-offer must be lower than the shop's price and at least 70 % of it   (fn_min_counter)
//   • a shop price is valid for 48 hours; unanswered talks expire, and so do talks whose pooja date passed
//   • the pooja needs the list's notice hours (24 h) when the request is sent
//   • money is computed in PostgreSQL (fn_offer_amount / fn_quotation_subtotal / fn_line_total)
import { z } from 'zod';
import { query, withTransaction } from '../db.js';
import { badRequest, notFound, conflict } from '../lib/errors.js';
import { broadcastAdmin } from '../lib/events.js';
import { alertPriceRequest } from './ownerAlerts.js';
import { todayIST } from '../lib/time.js';
import { getSettings } from '../lib/settings.js';
import { getDeliveryOptions } from './delivery.js';
import { addressSchema, addHistory, notifyCustomer } from './orders.js';

export const MAX_COUNTERS = 2;
const OFFER_HOURS = 48;
const OPEN = ['new', 'quoted', 'countered'];
const money = z.coerce.number().positive().max(10000000);
const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const rupees = (n) => `₹${Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

// ---------------------------------------------------------------------------
// Ready-made lists
// ---------------------------------------------------------------------------
const TEMPLATE_ITEMS_SQL = `
  SELECT COALESCE(json_agg(json_build_object(
           'product_id', p.id, 'slug', p.slug, 'name', p.name, 'name_te', p.name_te, 'department', p.department,
           'unit', p.unit, 'unit_label', p.unit_label, 'min_qty', p.min_qty, 'qty_step', p.qty_step,
           'quantity', (i->>'quantity')::numeric,
           'image_url', (SELECT url FROM product_images pi WHERE pi.product_id = p.id ORDER BY sort_order, id LIMIT 1))
         ORDER BY ord), '[]'::json)
    FROM jsonb_array_elements(t.items) WITH ORDINALITY AS x(i, ord)
    JOIN products p ON p.id = (i->>'product_id')::int AND p.deleted_at IS NULL AND p.is_active`;

export async function listTemplates({ activeOnly = true } = {}) {
  const { rows } = await query(
    `SELECT t.*, (${TEMPLATE_ITEMS_SQL}) AS products FROM pooja_templates t
      ${activeOnly ? 'WHERE t.is_active' : ''} ORDER BY t.sort_order, t.id`,
  );
  return rows;
}

// ---------------------------------------------------------------------------
// Loading
// ---------------------------------------------------------------------------
export async function expireOld() {
  await query('SELECT fn_expire_price_requests()');
}

export async function loadRequest(runner, id) {
  const { rows } = await runner.query(
    `SELECT r.*, c.name AS customer_name, c.phone AS customer_phone, t.name AS template_name, t.icon,
            o.order_number, fn_min_counter(r.current_amount) AS min_counter
       FROM price_requests r
       JOIN customers c ON c.id = r.customer_id
       LEFT JOIN pooja_templates t ON t.id = r.template_id
       LEFT JOIN orders o ON o.id = r.order_id
      WHERE r.id = $1`,
    [id],
  );
  const r = rows[0];
  if (!r) return null;
  const { rows: offers } = await runner.query(
    `SELECT f.*, a.name AS admin_name FROM price_offers f LEFT JOIN admin_users a ON a.id = f.admin_id
      WHERE f.request_id = $1 ORDER BY f.id`,
    [id],
  );
  return {
    ...r,
    offers,
    counters_left: Math.max(0, MAX_COUNTERS - r.counter_count),
    can_counter: r.status === 'quoted' && !r.is_final && r.counter_count < MAX_COUNTERS,
  };
}

/** What the customer may see (no admin names or internal notes) */
export function forCustomer(r) {
  const { seen_by_shop_at, ...rest } = r;
  return { ...rest, offers: r.offers.map(({ admin_id, admin_name, ...o }) => o) };
}

// ---------------------------------------------------------------------------
// Customer: send a request
// ---------------------------------------------------------------------------
export const requestSchema = z.object({
  template_id: z.coerce.number().int().positive().optional().nullable(),
  title: z.string().trim().min(3, 'Name the pooja').max(80),
  items: z.array(z.object({
    product_id: z.coerce.number().int().positive(),
    quantity: z.coerce.number().positive().max(1000),
  })).max(60).default([]),
  extras: z.array(z.object({
    name: z.string().trim().min(2).max(80),
    quantity: z.string().trim().max(40).optional().default(''),
  })).max(40).default([]),
  date: dateStr,
  slot_id: z.coerce.number().int().positive(),
  address: addressSchema,
  note: z.string().trim().max(1000).optional(),
}).refine((b) => b.items.length + b.extras.length > 0, { message: 'Add at least one item to your list' });

export const FROM_TOMORROW = 'Pooja orders are delivered from tomorrow onwards. Please pick tomorrow or a later day.';

export async function createRequest(customerId, b) {
  // Big poojas are prepared specially: delivery from tomorrow onwards, never the same day
  if (b.date <= todayIST()) throw badRequest(FROM_TOMORROW);
  const settings = await getSettings();
  let notice = 24;
  if (b.template_id) {
    const { rows } = await query('SELECT min_notice_hours FROM pooja_templates WHERE id = $1 AND is_active', [b.template_id]);
    if (!rows[0]) throw badRequest('This pooja list is no longer available');
    notice = rows[0].min_notice_hours;
  }
  // Same product twice → one line
  const qty = new Map();
  for (const it of b.items) qty.set(it.product_id, (qty.get(it.product_id) || 0) + it.quantity);
  const { rows: products } = await query(
    'SELECT id, name, name_te, unit, unit_label, department, min_qty FROM products WHERE id = ANY($1) AND deleted_at IS NULL AND is_active',
    [[...qty.keys()]],
  );
  if (products.length !== qty.size) throw badRequest('Some items in your list are no longer sold. Please remove them and try again.');
  const items = products.map((p) => {
    const q = Math.round(qty.get(p.id) * 1000) / 1000;
    if (q < Number(p.min_qty)) throw badRequest(`${p.name}: at least ${Number(p.min_qty)} ${p.unit}`);
    return { product_id: p.id, name: p.name, name_te: p.name_te, quantity: q, unit: p.unit, unit_label: p.unit_label, department: p.department };
  });

  const opts = await getDeliveryOptions({ query }, { pincode: b.address.pincode, date: b.date, settings, leadTimeHours: notice });
  if (!opts.area) throw badRequest(opts.reason || "Sorry, we don't deliver to this pincode yet.");
  const slot = opts.slots.find((s) => s.id === b.slot_id);
  if (!slot || !slot.available) throw conflict(slot?.reason ? `${slot.label}: ${slot.reason}` : 'Please choose an available time for the pooja');

  const r = await withTransaction(async (c) => {
    const { rows: [row] } = await c.query(
      `INSERT INTO price_requests (customer_id, template_id, title, pooja_date, slot_id, slot_label, window_start, window_end,
                                   area_id, address, items, extras, customer_note)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) RETURNING id, request_number`,
      [customerId, b.template_id || null, b.title, b.date, slot.id, slot.label, slot.window_start, slot.window_end, opts.area.id,
        JSON.stringify({ ...b.address, area_name: opts.area.name }), JSON.stringify(items), JSON.stringify(b.extras), b.note || null],
    );
    await notifyCustomer(c, customerId, null, `Price request ${row.request_number} sent`, 'The shop will send you a price soon.');
    return row;
  });
  broadcastAdmin('price.updated', { id: r.id, request_number: r.request_number, turn: 'shop', kind: 'new', title: b.title });
  alertPriceRequest(r.id, 'new');
  return loadRequest({ query }, r.id);
}

// ---------------------------------------------------------------------------
// Shared: lock a request, expire it if its time is over
// ---------------------------------------------------------------------------
async function lockOpen(c, id, customerId = null) {
  await c.query('SELECT fn_expire_price_requests()');
  const { rows } = await c.query(
    `SELECT * FROM price_requests WHERE id = $1 ${customerId ? 'AND customer_id = $2' : ''} FOR UPDATE`,
    customerId ? [id, customerId] : [id],
  );
  const r = rows[0];
  if (!r) throw notFound('Price request not found');
  if (r.status === 'expired') throw conflict(`This price request has expired (${r.close_reason || 'no answer in time'}). Please send a new one.`);
  if (!OPEN.includes(r.status)) throw conflict('This price request is already closed');
  return r;
}

const latestShopOffer = async (c, id) => (await c.query(`SELECT * FROM price_offers WHERE request_id = $1 AND side = 'shop' ORDER BY id DESC LIMIT 1`, [id])).rows[0];

// ---------------------------------------------------------------------------
// Customer actions
// ---------------------------------------------------------------------------
export async function customerCounter(customerId, id, { amount, message }) {
  await withTransaction(async (c) => {
    const r = await lockOpen(c, id, customerId);
    if (r.status !== 'quoted') throw conflict('Please wait for the shop to answer');
    if (r.is_final) throw conflict('This is the shop\'s final price — you can accept it or cancel');
    if (r.counter_count >= MAX_COUNTERS) throw conflict('You have used all your counter-offers');
    const { rows: [{ min }] } = await c.query('SELECT fn_min_counter($1) AS min', [r.current_amount]);
    if (amount >= Number(r.current_amount)) throw badRequest(`Your price must be lower than the shop's price (${rupees(r.current_amount)})`);
    if (amount < Number(min)) throw badRequest(`The lowest price you can offer is ${rupees(min)} (70 % of ${rupees(r.current_amount)})`);
    await c.query(`INSERT INTO price_offers (request_id, side, amount, message) VALUES ($1, 'customer', $2, $3)`, [id, amount, message || null]);
    await c.query(
      `UPDATE price_requests SET status = 'countered', customer_amount = $2, counter_count = counter_count + 1, expires_at = NULL, seen_by_shop_at = NULL WHERE id = $1`,
      [id, amount],
    );
  });
  broadcastAdmin('price.updated', { id, turn: 'shop', kind: 'counter', amount });
  alertPriceRequest(id, 'counter', amount);
  return loadRequest({ query }, id);
}

export async function customerCancel(customerId, id, reason) {
  await withTransaction(async (c) => {
    await lockOpen(c, id, customerId);
    await c.query(`UPDATE price_requests SET status = 'cancelled', close_reason = $2, expires_at = NULL WHERE id = $1`, [id, reason || 'Cancelled by customer']);
  });
  broadcastAdmin('price.updated', { id, turn: null, kind: 'cancelled' });
  return loadRequest({ query }, id);
}

/** Customer accepts the shop's current price → order (optionally at a new time if the old one is full) */
export async function customerAccept(customerId, id, change = {}) {
  const orderId = await withTransaction(async (c) => {
    const r = await lockOpen(c, id, customerId);
    if (r.status !== 'quoted') throw conflict('Please wait for the shop\'s price');
    const offer = await latestShopOffer(c, id);
    return placeAgreedOrder(c, r, offer, { ...change, actor: 'customer' });
  });
  broadcastAdmin('price.updated', { id, turn: null, kind: 'accepted', order_id: orderId });
  return loadRequest({ query }, id);
}

// ---------------------------------------------------------------------------
// Shop actions
// ---------------------------------------------------------------------------
export const quoteSchema = z.object({
  lines: z.array(z.object({
    product_id: z.coerce.number().int().positive().optional().nullable(),
    name: z.string().trim().min(1).max(120),
    quantity: z.coerce.number().positive().max(100000),
    unit: z.string().trim().max(20).optional().default('set'),
    unit_price: z.coerce.number().min(0).max(10000000),
  })).min(1, 'Add at least one line').max(80),
  extra_charge: z.coerce.number().min(0).max(1000000).default(0),
  amount: money.optional(),        // the price to send; empty = the full total
  final: z.boolean().default(false),
  message: z.string().trim().max(500).optional(),
});

export async function shopQuote(adminId, id, b) {
  const result = await withTransaction(async (c) => {
    const r = await lockOpen(c, id);
    if (r.status === 'quoted' && r.is_final) throw conflict('You already sent your FINAL price — the customer can only accept or cancel now');
    const { rows: [{ full }] } = await c.query('SELECT fn_offer_amount($1::jsonb, $2, 0) AS full', [JSON.stringify(b.lines), b.extra_charge]);
    const amount = b.amount ?? Number(full);
    if (amount > Number(full)) throw badRequest(`The price cannot be more than the items total (${rupees(full)}). Change the item prices instead.`);
    if (r.status === 'countered' && amount <= Number(r.customer_amount)) {
      throw badRequest(`The customer offered ${rupees(r.customer_amount)} — use "Accept ${rupees(r.customer_amount)}" instead`);
    }
    // After the customer's last counter-offer, the shop's next price is automatically final
    const isFinal = b.final || r.counter_count >= MAX_COUNTERS;
    const discount = Math.round((Number(full) - amount) * 100) / 100;
    await c.query(
      `INSERT INTO price_offers (request_id, side, amount, lines, extra_charge, discount, is_final, message, admin_id)
       VALUES ($1, 'shop', fn_offer_amount($2::jsonb, $3, $4), $2, $3, $4, $5, $6, $7)`,
      [id, JSON.stringify(b.lines), b.extra_charge, discount, isFinal, b.message || null, adminId],
    );
    await c.query(
      `UPDATE price_requests SET status = 'quoted', current_amount = $2, is_final = $3, expires_at = now() + make_interval(hours => $4),
              seen_by_shop_at = now() WHERE id = $1`,
      [id, amount, isFinal, OFFER_HOURS],
    );
    await notifyCustomer(c, r.customer_id, null,
      `${r.request_number}: ${isFinal ? 'final price' : 'price'} ${rupees(amount)}`,
      isFinal ? 'This is the shop\'s final price. Accept it to place the order.' : 'Accept it, or offer your price.');
    return { isFinal, amount };
  });
  broadcastAdmin('price.updated', { id, turn: 'customer', kind: 'quote' });
  return { ...(await loadRequest({ query }, id)), sent: result };
}

/** The shop agrees to the customer's counter-offer → order is placed at that price */
export async function shopAcceptCounter(adminId, id) {
  const orderId = await withTransaction(async (c) => {
    const r = await lockOpen(c, id);
    if (r.status !== 'countered') throw conflict('There is no counter-offer to accept');
    const last = await latestShopOffer(c, id);
    const { rows: [{ full }] } = await c.query('SELECT fn_offer_amount($1::jsonb, $2, 0) AS full', [JSON.stringify(last.lines), last.extra_charge]);
    const amount = Number(r.customer_amount);
    const { rows: [offer] } = await c.query(
      `INSERT INTO price_offers (request_id, side, amount, lines, extra_charge, discount, is_final, message, admin_id)
       VALUES ($1, 'shop', $2, $3, $4, $5, TRUE, 'Agreed', $6) RETURNING *`,
      [id, amount, JSON.stringify(last.lines), last.extra_charge, Math.round((Number(full) - amount) * 100) / 100, adminId],
    );
    await c.query(`UPDATE price_requests SET current_amount = $2, is_final = TRUE WHERE id = $1`, [id, amount]);
    return placeAgreedOrder(c, { ...r, current_amount: amount }, offer, { actor: 'admin', adminId });
  });
  broadcastAdmin('price.updated', { id, turn: null, kind: 'accepted', order_id: orderId });
  return loadRequest({ query }, id);
}

export async function shopDecline(id, reason) {
  await withTransaction(async (c) => {
    const r = await lockOpen(c, id);
    await c.query(`UPDATE price_requests SET status = 'declined', close_reason = $2, expires_at = NULL, seen_by_shop_at = now() WHERE id = $1`, [id, reason]);
    await notifyCustomer(c, r.customer_id, null, `${r.request_number}: the shop cannot take this order`, reason);
  });
  broadcastAdmin('price.updated', { id, turn: null, kind: 'declined' });
  return loadRequest({ query }, id);
}

// ---------------------------------------------------------------------------
// Agreed price → a normal order (shown in Orders and the Delivery queue)
// ---------------------------------------------------------------------------
async function placeAgreedOrder(c, r, offer, { date, slot_id, actor, adminId = null } = {}) {
  if (!offer?.lines?.length) throw conflict('The shop has not sent a price yet');
  const day = date || (typeof r.pooja_date === 'string' ? r.pooja_date : r.pooja_date.toISOString().slice(0, 10));
  if (day < todayIST()) throw conflict('The pooja date has passed');
  // Only a time change is allowed on the pooja day itself; moving to another day must be tomorrow or later
  const booked = typeof r.pooja_date === 'string' ? r.pooja_date : r.pooja_date.toISOString().slice(0, 10);
  if (date && date !== booked && date <= todayIST()) throw badRequest(FROM_TOMORROW);
  await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`orders:${day}`]);

  const settings = await getSettings(c);
  const opts = await getDeliveryOptions(c, { pincode: r.address.pincode, date: day, settings, leadTimeHours: 0 });
  if (!opts.area) throw badRequest(opts.reason);
  const slot = opts.slots.find((s) => s.id === (slot_id || r.slot_id));
  if (!slot || !slot.available) {
    throw conflict(`${slot?.label || 'The chosen time'} is no longer available on that day. Please pick another time.`, { code: 'slot_unavailable' });
  }

  // Reserve stock for catalogue items. The shop already agreed to supply them, so a shortfall is still booked
  // (others then see the item as sold out) and flagged on the order for the shop.
  const short = [];
  const productIds = offer.lines.filter((l) => l.product_id).map((l) => Number(l.product_id));
  const { rows: prods } = await c.query('SELECT id, department, track_stock FROM products WHERE id = ANY($1)', [productIds]);
  const dept = Object.fromEntries(prods.map((p) => [p.id, p.department]));
  for (const l of offer.lines.filter((x) => x.product_id && dept[x.product_id])) {
    const { rows: [{ ok }] } = await c.query('SELECT fn_reserve_stock($1, $2, $3) AS ok', [l.product_id, day, l.quantity]);
    if (!ok) {
      short.push(l.name);
      await c.query(
        `UPDATE inventory SET sold_qty = sold_qty + $3 WHERE product_id = $1 AND stock_date = $2
           AND EXISTS (SELECT 1 FROM products WHERE id = $1 AND track_stock)`,
        [l.product_id, day, l.quantity],
      );
    }
  }
  const departments = offer.lines.map((l) => dept[l.product_id] || 'flowers');
  const { rows: [{ subtotal }] } = await c.query('SELECT fn_quotation_subtotal($1::jsonb) AS subtotal', [JSON.stringify(offer.lines)]);

  const { rows: [order] } = await c.query(
    `INSERT INTO orders (order_number, customer_id, source, status, delivery_type, delivery_date, slot_id, slot_label, window_start, window_end,
                         area_id, address, substitution_preference, customer_note, admin_note, subtotal, discount_total, delivery_fee, total,
                         has_flowers, has_fruits, payment_method, acknowledged_at, acknowledged_by)
     VALUES (fn_next_order_number(), $1, 'price_request', 'accepted', 'slot', $2, $3, $4, $5, $6, $7, $8, 'contact', $9, $10, $11, $12, $13, $14,
             $15, $16, 'cod', now(), $17)
     RETURNING id, order_number`,
    [
      r.customer_id, day, slot.id, slot.label, slot.window_start, slot.window_end, opts.area.id,
      JSON.stringify({ ...r.address, area_name: opts.area.name }),
      [`🪔 ${r.title} — price agreed ${rupees(offer.amount)} (${r.request_number})`, r.customer_note].filter(Boolean).join(' · '),
      short.length ? `⚠ More than the day's stock: ${short.join(', ')} — arrange extra.` : null,
      subtotal, offer.discount, offer.extra_charge, offer.amount,
      departments.includes('flowers'), departments.includes('fruits'), adminId,
    ],
  );
  for (const l of offer.lines) {
    await c.query(
      `INSERT INTO order_items (order_id, product_id, department, product_name, unit, unit_price, quantity, line_total)
       VALUES ($1, $2, $3, $4, $5, $6, $7, fn_line_total($6, $7))`,
      [order.id, dept[l.product_id] ? l.product_id : null, dept[l.product_id] || 'flowers', l.name, l.unit || 'set', l.unit_price, l.quantity],
    );
  }
  const by = actor === 'admin' ? 'admin' : 'customer';
  await addHistory(c, order.id, 'placed', `Price agreed ${rupees(offer.amount)} in ${r.request_number}`, by, adminId);
  await addHistory(c, order.id, 'accepted', 'Order received — the shop will prepare it for your pooja', 'system');
  await c.query(`UPDATE price_requests SET status = 'accepted', order_id = $2, expires_at = NULL, seen_by_shop_at = now() WHERE id = $1`, [r.id, order.id]);
  await notifyCustomer(c, r.customer_id, order.id, `Order ${order.order_number} placed at ${rupees(offer.amount)}`,
    `${r.title} on ${day}, ${slot.label}. Pay cash on delivery.`);
  return order.id;
}
