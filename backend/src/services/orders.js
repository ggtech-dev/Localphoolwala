import { z } from 'zod';
import { query, withTransaction } from '../db.js';
import { PRODUCT_SELECT, computeAvailability, isFruitsEnabled, toPublicProduct } from './catalog.js';
import { getDeliveryOptions } from './delivery.js';
import { getSettings } from '../lib/settings.js';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import { todayIST } from '../lib/time.js';

// ---------------------------------------------------------------------------
// Labels shown in timelines / notifications
// ---------------------------------------------------------------------------
/** 0.25 kg → "250 g", 2 kg → "2 kg", 3 pieces → "3" */
function fmtQty(q, unit) {
  if (unit === 'kg') return q < 1 ? `${Math.round(q * 1000)} g` : `${Number(q.toFixed(2))} kg`;
  return String(Number(q.toFixed(2)));
}

export const STATUS_LABELS = {
  placed: 'Order Placed',
  accepted: 'Order Received',
  preparing: 'Order Preparing',
  out_for_delivery: 'Out for Delivery',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
  rejected: 'Rejected by store',
  refund_pending: 'Refund Pending',
  refunded: 'Refunded',
  partial_refund: 'Part refund given',
  payment_received: 'Payment received',
  payment_submitted: 'Payment reference submitted',
  substitution_proposed: 'Substitute suggested',
  substitution_approved: 'Substitute approved',
  substitution_declined: 'Substitute declined',
};

export const FLOW = ['placed', 'accepted', 'preparing', 'out_for_delivery', 'delivered'];
export const OPEN_STATUSES = ['placed', 'accepted', 'preparing', 'out_for_delivery'];

// ---------------------------------------------------------------------------
// Validation schemas
// ---------------------------------------------------------------------------
const phone = z.string().trim().regex(/^(\+91[\s-]?)?[6-9]\d{9}$/, 'Enter a valid 10-digit Indian mobile number');
const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');

export const cartItemSchema = z.object({
  product_id: z.coerce.number().int().positive(),
  quantity: z.coerce.number().positive().max(1000),
  options: z.record(z.string(), z.coerce.number().int().positive()).optional().default({}),
});

export const addressSchema = z.object({
  contact_name: z.string().trim().min(2, 'Name is required').max(80),
  contact_phone: phone,
  line1: z.string().trim().min(3, 'House / street is required').max(200),
  line2: z.string().trim().max(200).optional().nullable(),
  landmark: z.string().trim().max(120).optional().nullable(),
  city: z.string().trim().min(2).max(80),
  pincode: z.string().trim().regex(/^\d{6}$/, 'Pincode must be 6 digits'),
  label: z.string().trim().max(30).optional().nullable(),
  // Exact location from the customer's phone (optional): shown to the shop with a Navigate button
  latitude: z.coerce.number().min(-90).max(90).optional().nullable(),
  longitude: z.coerce.number().min(-180).max(180).optional().nullable(),
  location_accuracy_m: z.coerce.number().int().min(0).max(100000).optional().nullable(),
}).refine((a) => (a.latitude == null) === (a.longitude == null), {
  message: 'Location is incomplete. Tap "Use my current location" again.',
  path: ['latitude'],
});

export const placeOrderSchema = z.object({
  items: z.array(cartItemSchema).min(1, 'Your cart is empty').max(50),
  delivery: z.object({
    type: z.enum(['asap', 'slot']),
    date: dateStr,
    slot_id: z.coerce.number().int().positive().optional().nullable(),
  }),
  address: addressSchema,
  save_address: z.boolean().optional().default(false),
  gift: z
    .object({
      enabled: z.boolean(),
      sender_name: z.string().trim().max(80).optional().nullable(),
      recipient_name: z.string().trim().max(80).optional().nullable(),
      recipient_phone: z.string().trim().optional().nullable(),
      message: z.string().trim().max(300, 'Gift message is limited to 300 characters').optional().nullable(),
      card_language: z.enum(['en', 'te']).optional().default('en'),
      hide_price: z.boolean().optional().default(true),
    })
    .optional(),
  substitution_preference: z.enum(['similar', 'contact']).default('contact'),
  note: z.string().trim().max(500).optional().nullable(),
  payment_method: z.string().min(2),
  payment_reference: z.string().trim().max(60).optional().nullable(),
});

// ---------------------------------------------------------------------------
// Pricing (shared by cart quote and order placement)
// ---------------------------------------------------------------------------
/**
 * Re-price cart items from the database (client prices are never trusted).
 * All arithmetic (quantity rules, unit price + options, line totals, subtotal) is done by the
 * PostgreSQL functions in migrations/004_pricing_functions.sql; here we only pick the option rows
 * and collect availability problems. Returns lines, problems and totals as NUMERIC strings.
 */
export async function priceCart(runner, rawItems, date) {
  const ids = [...new Set(rawItems.map((i) => i.product_id))];
  // Sequential: runner may be a single transaction client (no parallel queries on one client)
  const { rows } = await runner.query(`${PRODUCT_SELECT} WHERE p.id = ANY($2::int[])`, [date, ids]);
  const { rows: optionRows } = await runner.query('SELECT * FROM product_options WHERE product_id = ANY($1::int[]) ORDER BY sort_order, id', [ids]);
  const fruitsEnabled = await isFruitsEnabled(runner);
  const products = new Map(rows.map((r) => [r.id, r]));

  const lines = [];
  const problems = [];
  const qtyByProduct = new Map();
  let maxLeadHours = 0;

  // 1. Pick one option per group (customer's choice, else default, else first)
  const candidates = [];
  for (const item of rawItems) {
    const p = products.get(item.product_id);
    if (!p || p.deleted_at) {
      problems.push({ product_id: item.product_id, message: 'This product is no longer sold' });
      continue;
    }
    const groups = new Map();
    for (const o of optionRows.filter((o) => o.product_id === p.id)) {
      if (!groups.has(o.group_name)) groups.set(o.group_name, []);
      groups.get(o.group_name).push(o);
    }
    const chosen = [];
    let badOption = false;
    for (const [group, choices] of groups) {
      const wanted = item.options?.[group];
      let pick = wanted ? choices.find((c) => c.id === Number(wanted)) : null;
      if (wanted && !pick) badOption = true;
      pick = pick || choices.find((c) => c.is_default) || choices[0];
      chosen.push({ group, option_id: pick.id, name: pick.name, price_delta: pick.price_delta });
    }
    if (badOption) {
      problems.push({ product_id: p.id, message: `${p.name}: one of the chosen options is no longer offered` });
      continue;
    }
    candidates.push({ p, chosen, quantity: String(item.quantity) });
  }

  // 2. PostgreSQL prices every line in one call
  const toPrice = candidates.map((c) => ({ product_id: c.p.id, quantity: c.quantity, option_ids: c.chosen.map((o) => o.option_id) }));
  const { rows: priced } = toPrice.length
    ? await runner.query('SELECT * FROM fn_price_lines($1::jsonb)', [JSON.stringify(toPrice)])
    : { rows: [] };

  const orderItems = [];
  for (const row of priced) {
    const { p, chosen, quantity } = candidates[row.idx];
    if (!row.qty_ok) {
      problems.push({ product_id: p.id, message: `${p.name}: choose a quantity between ${fmtQty(Number(p.min_qty), p.unit)} and ${fmtQty(Number(p.max_qty), p.unit)} (steps of ${fmtQty(Number(p.qty_step), p.unit)})` });
      continue;
    }
    const qty = Number(row.quantity);
    const avail = computeAvailability(p, date, fruitsEnabled);
    lines.push({
      product_id: p.id,
      slug: p.slug,
      name: p.name,
      name_te: p.name_te,
      department: p.department,
      unit: p.unit,
      unit_label: p.unit_label,
      image_url: p.image_url,
      quantity: qty,
      min_qty: Number(p.min_qty),
      qty_step: Number(p.qty_step),
      max_qty: Number(p.max_qty),
      options: chosen,
      unit_price: row.unit_price,
      line_total: row.line_total,
      lead_time_hours: p.lead_time_hours,
      available: avail.available,
      reason: avail.reason || null,
      _row: p,
    });
    orderItems.push(toPrice[row.idx]);
    if (!avail.available) {
      problems.push({ product_id: p.id, message: `${p.name}: ${avail.reason}` });
    }
    // Sum in thousandths so 0.05 + 0.1 stays 0.15 (no float drift into the stock check)
    qtyByProduct.set(p.id, Math.round(((qtyByProduct.get(p.id) || 0) + qty) * 1000) / 1000);
    maxLeadHours = Math.max(maxLeadHours, p.lead_time_hours);
  }

  // 3. Subtotal of the priceable lines (PostgreSQL)
  const { rows: [totals] } = await runner.query('SELECT subtotal FROM fn_cart_totals($1::jsonb, NULL, FALSE)', [JSON.stringify(orderItems)]);

  // Combined quantity of the same product (different options) must fit the stock left
  for (const [pid, qty] of qtyByProduct) {
    const p = products.get(pid);
    const a = computeAvailability(p, date, fruitsEnabled);
    if (a.available && a.remaining !== null && a.remaining !== undefined && qty > a.remaining) {
      problems.push({ product_id: pid, message: `${p.name}: only ${a.remaining} ${p.unit} left for this date` });
    }
  }

  // Suggest available substitutes for problem items (customer decides; never substituted silently)
  const problemIds = [...new Set(problems.map((x) => x.product_id))];
  if (problemIds.length) {
    const { rows: subs } = await runner.query(
      `${PRODUCT_SELECT} JOIN product_substitutes ps ON ps.substitute_id = p.id
        WHERE ps.product_id = ANY($2::int[]) AND p.deleted_at IS NULL`.replace('SELECT p.id,', 'SELECT ps.product_id AS for_product, p.id,'),
      [date, problemIds],
    );
    for (const prob of problems) {
      prob.substitutes = subs
        .filter((s) => s.for_product === prob.product_id)
        .map((s) => toPublicProduct(s, date, fruitsEnabled))
        .filter((s) => s.availability.available);
    }
  }

  return {
    lines,
    problems,
    qtyByProduct,
    orderItems,
    subtotal: totals.subtotal,
    maxLeadHours,
    hasFlowers: lines.some((l) => l.department === 'flowers'),
    hasFruits: lines.some((l) => l.department === 'fruits' || l._row.includes_fruits),
  };
}

export function stripInternal(lines) {
  return lines.map(({ _row, ...rest }) => rest);
}

// ---------------------------------------------------------------------------
// Place order — one transaction: delivery capacity + stock + order rows
// ---------------------------------------------------------------------------
export async function placeOrder(customerId, input) {
  const data = input;
  const date = data.delivery.date;

  if (data.gift?.enabled) {
    if (!data.gift.recipient_name || data.gift.recipient_name.length < 2) throw badRequest('Recipient name is required for a gift');
    if (!/^(\+91[\s-]?)?[6-9]\d{9}$/.test(data.gift.recipient_phone || '')) throw badRequest("Enter the recipient's 10-digit mobile number");
  }

  const result = await withTransaction(async (client) => {
    // Serialise orders for the same delivery date so slot/day capacity can't be oversold.
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`orders:${date}`]);

    const settings = await getSettings(client);
    const method = settings.payments[data.payment_method];
    if (!method || !method.enabled) throw badRequest('Please choose an available payment method');

    const priced = await priceCart(client, data.items, date);
    if (priced.problems.length) {
      throw conflict('Some items in your cart are not available for this date', { problems: priced.problems });
    }

    const opts = await getDeliveryOptions(client, {
      pincode: data.address.pincode,
      date,
      settings,
      leadTimeHours: priced.maxLeadHours,
    });
    if (!opts.area) throw badRequest(opts.reason);

    let slot = null;
    let windowStart;
    let windowEnd;
    let slotLabel;
    if (data.delivery.type === 'asap') {
      if (!opts.asap.available) throw conflict(opts.asap.reason || 'Express delivery is not available right now');
      windowStart = new Date();
      windowEnd = new Date(opts.asap.eta_at);
      slotLabel = `Express (about ${opts.asap.eta_minutes} min)`;
    } else {
      slot = opts.slots.find((s) => s.id === data.delivery.slot_id);
      if (!slot || !slot.available) throw conflict('That delivery slot is no longer available. Please pick another time.');
      windowStart = new Date(slot.window_start);
      windowEnd = new Date(slot.window_end);
      slotLabel = slot.label;
    }

    // Reserve stock (DB function locks each inventory row)
    for (const [pid, qty] of priced.qtyByProduct) {
      const { rows } = await client.query('SELECT fn_reserve_stock($1, $2, $3) AS ok', [pid, date, qty]);
      if (!rows[0].ok) {
        const line = priced.lines.find((l) => l.product_id === pid);
        throw conflict(`${line?.name || 'An item'} just sold out for this date. Please update your cart.`);
      }
    }

    // Delivery fee, total and minimum-order check: PostgreSQL (fn_cart_totals → fn_delivery_fee)
    const { rows: [totals] } = await client.query(
      'SELECT * FROM fn_cart_totals($1::jsonb, $2, $3)',
      [JSON.stringify(priced.orderItems), opts.area.id, data.delivery.type === 'asap'],
    );
    if (totals.below_minimum) {
      throw badRequest(`Minimum order for ${opts.area.name} is ₹${Number(totals.min_order_amount)}`);
    }

    // First-order offer: free delivery once per mobile number. Lock the customer so two orders sent
    // at the same moment cannot both get it.
    await client.query('SELECT id FROM customers WHERE id = $1 FOR UPDATE', [customerId]);
    const { rows: [offer] } = await client.query('SELECT fn_first_order_free($1) AS free', [customerId]);
    const firstOrderFree = offer.free === true;
    const deliveryFee = firstOrderFree ? 0 : totals.delivery_fee;
    const orderTotal = firstOrderFree ? totals.subtotal : totals.total;

    const paymentStatus = data.payment_method === 'upi' && data.payment_reference ? 'awaiting_verification' : 'pending';

    const { rows: [order] } = await client.query(
      `INSERT INTO orders (order_number, customer_id, delivery_type, delivery_date, slot_id, slot_label,
                           window_start, window_end, area_id, address, substitution_preference, customer_note,
                           subtotal, discount_total, delivery_fee, total, has_flowers, has_fruits,
                           payment_method, payment_status, payment_reference, first_order_offer)
       VALUES (fn_next_order_number(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 0, $13, $14, $15, $16, $17, $18, $19, $20)
       RETURNING id, order_number`,
      [
        customerId, data.delivery.type, date, slot?.id || null, slotLabel, windowStart, windowEnd, opts.area.id,
        JSON.stringify({ ...data.address, area_name: opts.area.name }), data.substitution_preference, data.note || null,
        totals.subtotal, deliveryFee, orderTotal, priced.hasFlowers, priced.hasFruits,
        data.payment_method, paymentStatus, data.payment_reference || null, firstOrderFree,
      ],
    );

    for (const l of priced.lines) {
      await client.query(
        `INSERT INTO order_items (order_id, product_id, department, product_name, unit, unit_label, unit_price, quantity, options, line_total)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [order.id, l.product_id, l.department, l.name, l.unit, l.unit_label, l.unit_price, l.quantity, JSON.stringify(l.options), l.line_total],
      );
    }

    if (data.gift?.enabled) {
      await client.query(
        `INSERT INTO order_gifts (order_id, sender_name, recipient_name, recipient_phone, message, card_language, hide_price)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [order.id, data.gift.sender_name || null, data.gift.recipient_name, data.gift.recipient_phone,
          data.gift.message || null, data.gift.card_language, data.gift.hide_price],
      );
    }

    await addHistory(client, order.id, 'placed', firstOrderFree ? 'We have received your order — first order, delivery free 🎉' : 'We have received your order', 'customer');
    if (paymentStatus === 'awaiting_verification') {
      await addHistory(client, order.id, 'payment_submitted', `UPI reference ${data.payment_reference}`, 'customer');
    }
    await notifyCustomer(client, customerId, order.id, `Order ${order.order_number} placed`, 'We will confirm it shortly.');

    if (data.save_address) {
      const a = data.address;
      const exists = await client.query(
        'SELECT 1 FROM addresses WHERE customer_id = $1 AND line1 = $2 AND pincode = $3 AND contact_phone = $4',
        [customerId, a.line1, a.pincode, a.contact_phone],
      );
      if (!exists.rows.length) {
        await client.query(
          `INSERT INTO addresses (customer_id, label, contact_name, contact_phone, line1, line2, landmark, city, pincode, latitude, longitude, location_accuracy_m)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
          [customerId, a.label || (data.gift?.enabled ? 'Gift' : 'Home'), a.contact_name, a.contact_phone, a.line1, a.line2 || null, a.landmark || null, a.city, a.pincode,
            a.latitude ?? null, a.longitude ?? null, a.location_accuracy_m ?? null],
        );
      }
    }
    await client.query(`UPDATE carts SET items = '[]', updated_at = now() WHERE customer_id = $1`, [customerId]);

    return order;
  });
  // Admin alert is sent by the DB trigger (pg_notify 'new_order') → see services/realtime.js
  return result;
}

// ---------------------------------------------------------------------------
// History, notifications, status changes
// ---------------------------------------------------------------------------
export async function addHistory(client, orderId, status, note, actor = 'system', adminId = null) {
  await client.query(
    'INSERT INTO order_status_history (order_id, status, note, actor, admin_id) VALUES ($1, $2, $3, $4, $5)',
    [orderId, status, note || null, actor, adminId],
  );
}

export async function notifyCustomer(client, customerId, orderId, title, body) {
  if (!customerId) return;
  await client.query(
    'INSERT INTO customer_notifications (customer_id, order_id, title, body) VALUES ($1, $2, $3, $4)',
    [customerId, orderId, title, body || null],
  );
}

const CUSTOMER_MESSAGES = {
  accepted: 'The shop has received your order.',
  preparing: 'Our florists are preparing your order.',
  out_for_delivery: 'Your order is on the way!',
  delivered: 'Your order has been delivered. Thank you!',
  cancelled: 'Your order has been cancelled.',
  rejected: 'Sorry, we could not take this order.',
};

/** Validated status change. Cancelling/rejecting gives the stock back and flags refunds. */
export async function changeOrderStatus(client, orderId, newStatus, { note, actor = 'admin', adminId = null } = {}) {
  const { rows } = await client.query('SELECT * FROM orders WHERE id = $1 FOR UPDATE', [orderId]);
  const order = rows[0];
  if (!order) throw notFound('Order not found');
  const cur = order.status;
  if (cur === newStatus) return order;
  if (['delivered', 'cancelled', 'rejected'].includes(cur)) throw conflict(`This order is already ${STATUS_LABELS[cur].toLowerCase()}`);

  if (newStatus === 'rejected' && cur !== 'placed') throw conflict('Only new orders can be rejected. Cancel it instead.');
  if (FLOW.includes(newStatus) && FLOW.indexOf(newStatus) < FLOW.indexOf(cur)) {
    throw conflict(`Cannot move an order back from ${STATUS_LABELS[cur]} to ${STATUS_LABELS[newStatus]}`);
  }
  if (!FLOW.includes(newStatus) && !['cancelled', 'rejected'].includes(newStatus)) throw badRequest('Unknown status');

  const sets = ['status = $2'];
  const params = [orderId, newStatus];
  if (['cancelled', 'rejected'].includes(newStatus)) {
    await client.query('CALL sp_release_order_stock($1)', [orderId]);
    params.push(note || null);
    sets.push(`cancel_reason = $${params.length}`);
  }
  if (newStatus !== 'placed' && !order.acknowledged_at) {
    sets.push('acknowledged_at = now()');
    if (adminId) {
      params.push(adminId);
      sets.push(`acknowledged_by = $${params.length}`);
    }
  }
  await client.query(`UPDATE orders SET ${sets.join(', ')} WHERE id = $1`, params);
  await addHistory(client, orderId, newStatus, note, actor, adminId);

  if (['cancelled', 'rejected'].includes(newStatus) && ['paid', 'awaiting_verification'].includes(order.payment_status)) {
    if (order.payment_status === 'paid') {
      await client.query(`UPDATE orders SET payment_status = 'refund_pending' WHERE id = $1`, [orderId]);
      await addHistory(client, orderId, 'refund_pending', `Refund of ₹${order.total} will be processed`, 'system');
    }
  }

  if (actor !== 'customer' || newStatus === 'cancelled') {
    await notifyCustomer(client, order.customer_id, orderId, `${order.order_number}: ${STATUS_LABELS[newStatus]}`, note || CUSTOMER_MESSAGES[newStatus]);
  }
  return { ...order, status: newStatus };
}

// ---------------------------------------------------------------------------
// Read an order with everything needed for the timeline / detail pages
// ---------------------------------------------------------------------------
export async function loadOrder(runner, orderId) {
  const { rows } = await runner.query(
    `SELECT o.*, c.name AS customer_name, c.phone AS customer_phone
       FROM orders o LEFT JOIN customers c ON c.id = o.customer_id WHERE o.id = $1`,
    [orderId],
  );
  const order = rows[0];
  if (!order) return null;
  const [items, gift, history, payments, review] = await Promise.all([
    runner.query(
      `SELECT oi.*, p.slug,
              (SELECT url FROM product_images pi WHERE pi.product_id = oi.product_id ORDER BY sort_order, id LIMIT 1) AS image_url
         FROM order_items oi LEFT JOIN products p ON p.id = oi.product_id WHERE oi.order_id = $1 ORDER BY oi.id`,
      [orderId],
    ),
    runner.query('SELECT * FROM order_gifts WHERE order_id = $1', [orderId]),
    runner.query(
      `SELECT h.id, h.status, h.note, h.actor, h.created_at, a.name AS admin_name
         FROM order_status_history h LEFT JOIN admin_users a ON a.id = h.admin_id
        WHERE h.order_id = $1 ORDER BY h.created_at, h.id`,
      [orderId],
    ),
    runner.query('SELECT * FROM payments WHERE order_id = $1 ORDER BY created_at', [orderId]),
    runner.query('SELECT * FROM order_reviews WHERE order_id = $1', [orderId]),
  ]);
  return {
    ...order,
    items: items.rows,
    gift: gift.rows[0] || null,
    history: history.rows.map((h) => ({ ...h, label: STATUS_LABELS[h.status] || h.status })),
    payments: payments.rows,
    review: review.rows[0] || null,
  };
}

export { todayIST };
