import { Router } from 'express';
import { z } from 'zod';
import { query, one, tx } from '../db.js';
import { requireAuth, requireManager } from '../middleware/auth.js';
import { notFound, badRequest, conflict } from '../lib/errors.js';
import { parse, zId, zText, zOptText, dateRange, todayIST, audit, publicProfile } from '../lib/util.js';
import { loadOrder, ORDER_LIST_SQL, NEEDS_RIDER } from '../lib/orders.js';
import { loadPriceRequest, PR_LIST_SQL, expireTalks } from '../lib/priceRequests.js';
import { loadCollections } from '../lib/collections.js';
import { upload, saveUpload } from '../lib/uploads.js';

import { mountAdminSubs } from './subscriptions.js';

export const adminRouter = Router();
adminRouter.use(requireAuth('admin'));

const fid = (req) => req.user.franchise_id;
const act = (req) => ({ franchiseId: fid(req), actorType: 'admin', actorId: req.user.id });
// a shop's item that is live but not yet looked at by the city admin (new item, new price, new photo, or fixed after being hidden)
const TO_CHECK = `(sp.submitted_at IS NOT NULL AND (sp.reviewed_at IS NULL OR sp.reviewed_at < sp.submitted_at) AND sp.review_status = 'approved')`;

adminRouter.get('/me', async (req, res) => {
  const f = await one('SELECT * FROM franchises WHERE id = $1', [fid(req)]);
  const { rows: history } = await query(
    `SELECT h.field, h.old_value, h.new_value, h.old_text, h.new_text, h.changed_at, s.name AS changed_by FROM franchise_fee_history h
       LEFT JOIN super_admins s ON s.id = h.changed_by WHERE h.franchise_id = $1 ORDER BY h.changed_at DESC LIMIT 20`, [fid(req)]);
  const upiRequest = await one(
    `SELECT r.*, s.name AS reviewed_by_name FROM franchise_upi_requests r LEFT JOIN super_admins s ON s.id = r.reviewed_by
      WHERE r.franchise_id = $1 ORDER BY r.requested_at DESC LIMIT 1`, [fid(req)]);
  res.json({ user: req.user, franchise: f, fee_history: history, upi_request: upiRequest });
});

// ---------------------------------------------------------------------------
// City UPI: the manager asks head office to set / change the UPI ID (and the scanner photo);
// riders see it only after head office approves (customer money goes to this account).
// ---------------------------------------------------------------------------
export const zUpiId = z.string().trim().regex(/^[A-Za-z0-9._-]{2,64}@[A-Za-z0-9.-]{2,64}$/, 'enter a UPI ID like name@bank');
export const UPI_QR_URL = /^\/uploads\/public\/[0-9a-f-]{36}\.(jpg|png|webp)$/;
adminRouter.post('/upi-request/scanner', requireManager, upload.single('file'), async (req, res) => {
  res.status(201).json({ url: saveUpload(req.file, 'public') });
});
adminRouter.post('/upi-request', requireManager, async (req, res) => {
  const b = parse(z.object({
    upi_id: zUpiId, upi_name: zText(80).min(2, 'enter the account name customers will see'),
    qr_url: z.string().regex(UPI_QR_URL, 'upload the scanner photo again').optional().nullable().or(z.literal('')),
    note: zOptText(300),
  }), req.body);
  const row = await tx(async (c) => {
    // a new request replaces one that is still waiting
    await c.query(`UPDATE franchise_upi_requests SET status = 'cancelled', reviewed_at = now() WHERE franchise_id = $1 AND status = 'pending'`, [fid(req)]);
    const { rows: [r] } = await c.query(
      `INSERT INTO franchise_upi_requests (franchise_id, upi_id, upi_name, qr_url, note, requested_by) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
      [fid(req), b.upi_id, b.upi_name, b.qr_url || null, b.note || null, req.user.id]);
    return r;
  });
  await audit({ ...act(req), action: 'upi_change_requested', entity: 'franchise', entityId: fid(req), details: { upi_id: b.upi_id, upi_name: b.upi_name, scanner: !!b.qr_url } });
  res.status(201).json(row);
});
adminRouter.delete('/upi-request', requireManager, async (req, res) => {
  const r = await one(`UPDATE franchise_upi_requests SET status = 'cancelled', reviewed_at = now() WHERE franchise_id = $1 AND status = 'pending' RETURNING id`, [fid(req)]);
  if (!r) throw notFound('No request is waiting');
  await audit({ ...act(req), action: 'upi_change_cancelled', entity: 'franchise', entityId: fid(req) });
  res.json({ ok: true });
});

// ---------------------------------------------------------------------------
// Dashboard: today's numbers, alerts and a live map
// ---------------------------------------------------------------------------
adminRouter.get('/dashboard', async (req, res) => {
  await expireTalks();
  const today = todayIST();
  const [{ s }, { rows: week }, counts, { rows: shops }, { rows: agents }, { rows: active }] = await Promise.all([
    one('SELECT fn_report_summary($1, NULL, NULL, $2, $2) AS s', [fid(req), today]),
    query('SELECT day, orders, delivered, gross_sales, platform_income, franchise_earnings FROM fn_report_daily($1, NULL, NULL, $2, $3)', [fid(req), todayIST(-6), today]),
    one(`SELECT
           (SELECT count(*) FROM shops WHERE franchise_id = $1 AND status = 'pending') AS shops_pending,
           (SELECT count(*) FROM agents WHERE franchise_id = $1 AND status = 'pending') AS agents_pending,
           (SELECT count(*) FROM shops WHERE franchise_id = $1 AND status = 'approved') AS shops_approved,
           (SELECT count(*) FROM shops s WHERE franchise_id = $1 AND fn_shop_accepting(s.id)) AS shops_open,
           (SELECT count(*) FROM agents WHERE franchise_id = $1 AND status = 'approved') AS agents_approved,
           (SELECT count(*) FROM agents WHERE franchise_id = $1 AND status = 'approved' AND is_online) AS agents_online,
           (SELECT count(*) FROM orders WHERE franchise_id = $1 AND status IN ('placed','accepted','ready','picked_up')) AS orders_open,
           (SELECT count(*) FROM orders WHERE franchise_id = $1 AND status = 'placed') AS orders_waiting_shop,
           (SELECT count(*) FROM orders o WHERE o.franchise_id = $1 AND ${NEEDS_RIDER('o')}) AS orders_need_partner,
           (SELECT count(*) FROM orders WHERE franchise_id = $1 AND status = 'delivered' AND collected_via = 'upi' AND upi_verified_at IS NULL) AS upi_unverified,
           (SELECT count(*) FROM orders WHERE franchise_id = $1 AND dispatch_status = 'no_agent' AND status IN ('accepted','ready')) AS orders_no_partner,
           ((SELECT count(*) FROM product_requests WHERE franchise_id = $1 AND status = 'requested')
            + (SELECT count(*) FROM shop_products sp JOIN shops s ON s.id = sp.shop_id
                WHERE s.franchise_id = $1 AND s.status <> 'rejected' AND ${TO_CHECK})) AS item_requests_waiting,
           (SELECT count(*) FROM price_requests WHERE franchise_id = $1 AND status IN ('new','countered')) AS price_requests_waiting,
           (SELECT count(*) FROM subscriptions WHERE franchise_id = $1 AND status IN ('requested','payment_review')) AS subscriptions_waiting,
           (SELECT count(*) FROM subscriptions WHERE franchise_id = $1 AND status = 'active') AS subscriptions_active,
           (SELECT count(*) FROM subscription_deliveries d JOIN subscriptions s ON s.id = d.subscription_id
             WHERE s.franchise_id = $1 AND d.day = fn_ist_today() AND d.status IN ('planned','packed')) AS subscription_drops_left`, [fid(req)]),
    query(`SELECT id, shop_name, lat, lng, fn_shop_accepting(id) AS accepting FROM shops WHERE franchise_id = $1 AND status = 'approved'`, [fid(req)]),
    query(`SELECT a.id, a.name, a.lat, a.lng, a.location_at,
                  EXISTS (SELECT 1 FROM orders o WHERE o.agent_id = a.id AND o.status IN ('accepted','ready','picked_up')) AS busy
             FROM agents a WHERE a.franchise_id = $1 AND a.status = 'approved' AND a.is_online AND a.lat IS NOT NULL`, [fid(req)]),
    query(`${ORDER_LIST_SQL} WHERE o.franchise_id = $1 AND o.status IN ('placed','accepted','ready','picked_up') ORDER BY o.placed_at`, [fid(req)]),
  ]);
  res.json({ today: s, week, counts, map: { shops, agents }, active_orders: active });
});

// ---------------------------------------------------------------------------
// Orders
// ---------------------------------------------------------------------------
adminRouter.get('/orders', async (req, res) => {
  const { from, to } = dateRange({ from: req.query.from || todayIST(-29), to: req.query.to });
  const status = String(req.query.status || 'all');
  const params = [fid(req), from, to];
  let where = `o.franchise_id = $1 AND (o.placed_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN $2 AND $3`;
  if (status === 'open') where += ` AND o.status IN ('placed','accepted','ready','picked_up')`;
  else if (status === 'need_partner') where += ` AND ${NEEDS_RIDER('o')}`;
  else if (['placed', 'accepted', 'ready', 'picked_up', 'delivered', 'cancelled', 'rejected'].includes(status)) {
    params.push(status); where += ` AND o.status = $${params.length}`;
  }
  if (req.query.shop_id) { params.push(Number(req.query.shop_id)); where += ` AND o.shop_id = $${params.length}`; }
  if (req.query.agent_id) { params.push(Number(req.query.agent_id)); where += ` AND o.agent_id = $${params.length}`; }
  if (req.query.q) {
    params.push(`%${String(req.query.q).trim()}%`);
    where += ` AND (o.order_no ILIKE $${params.length} OR c.name ILIKE $${params.length} OR c.phone ILIKE $${params.length} OR s.shop_name ILIKE $${params.length})`;
  }
  const { rows } = await query(`${ORDER_LIST_SQL} WHERE ${where} ORDER BY o.placed_at DESC LIMIT 500`, params);
  res.json(rows);
});

adminRouter.get('/orders/:id', async (req, res) => {
  const o = await loadOrder(Number(req.params.id) || 0, { role: 'admin', id: fid(req) });
  // free partners for manual assignment, nearest to the shop first
  const { rows: free } = await query(
    `SELECT a.id, a.name, a.phone, a.is_online, fn_distance_km(a.lat, a.lng, $2, $3) AS distance_km
       FROM agents a WHERE a.franchise_id = $1 AND a.status = 'approved'
        AND NOT EXISTS (SELECT 1 FROM orders x WHERE x.agent_id = a.id AND x.status IN ('accepted','ready','picked_up'))
      ORDER BY a.is_online DESC, distance_km NULLS LAST LIMIT 20`,
    [fid(req), o.shop_lat, o.shop_lng],
  );
  res.json({ ...o, free_partners: free });
});

adminRouter.post('/orders/:id/cancel', async (req, res) => {
  const b = parse(z.object({ reason: zText(200).min(3, 'give a reason') }), req.body);
  await query('SELECT fn_cancel_order($1, $2, $3, $4)', [Number(req.params.id) || 0, 'admin', req.user.id, b.reason]);
  await audit({ ...act(req), action: 'cancelled', entity: 'order', entityId: Number(req.params.id), details: { reason: b.reason } });
  res.json(await loadOrder(Number(req.params.id), { role: 'admin', id: fid(req) }));
});

adminRouter.post('/orders/:id/assign', async (req, res) => {
  const b = parse(z.object({ agent_id: zId }), req.body);
  await query('SELECT fn_admin_assign_agent($1, $2, $3)', [Number(req.params.id) || 0, b.agent_id, req.user.id]);
  await audit({ ...act(req), action: 'assigned_partner', entity: 'order', entityId: Number(req.params.id), details: { agent_id: b.agent_id } });
  res.json(await loadOrder(Number(req.params.id), { role: 'admin', id: fid(req) }));
});

adminRouter.post('/orders/:id/redispatch', async (req, res) => {
  const o = await one('SELECT id FROM orders WHERE id = $1 AND franchise_id = $2', [Number(req.params.id) || 0, fid(req)]);
  if (!o) throw notFound('Order not found');
  const { sent } = await one('SELECT fn_dispatch($1) AS sent', [o.id]);
  res.json({ offers_sent: sent, order: await loadOrder(o.id, { role: 'admin', id: fid(req) }) });
});

// ---------------------------------------------------------------------------
// Shops and delivery partners: onboarding review
// ---------------------------------------------------------------------------
const REVIEW = z.object({ action: z.enum(['approve', 'reject', 'suspend', 'reactivate']), reason: zOptText(300) });
const NEXT = {
  approve: { from: ['pending', 'rejected'], to: 'approved' },
  reject: { from: ['pending'], to: 'rejected', needsReason: true },
  suspend: { from: ['approved'], to: 'suspended', needsReason: true },
  reactivate: { from: ['suspended'], to: 'approved' },
};

async function review(req, table, entity) {
  const b = parse(REVIEW, req.body);
  const rule = NEXT[b.action];
  if (rule.needsReason && !b.reason) throw badRequest('Please give a reason');
  const id = Number(req.params.id) || 0;
  return tx(async (c) => {
    const { rows: [row] } = await c.query(`SELECT * FROM ${table} WHERE id = $1 AND franchise_id = $2 FOR UPDATE`, [id, fid(req)]);
    if (!row) throw notFound(`${entity === 'shop' ? 'Shop' : 'Partner'} not found`);
    if (!rule.from.includes(row.status)) throw conflict(`Cannot ${b.action} — status is ${row.status}`);
    if (entity === 'agent' && b.action === 'suspend') {
      const { rows: busy } = await c.query(`SELECT 1 FROM orders WHERE agent_id = $1 AND status IN ('accepted','ready','picked_up')`, [id]);
      if (busy.length) throw conflict('This partner is on a delivery. Suspend after it is finished.');
    }
    const extra = b.action === 'suspend' ? (entity === 'shop' ? ', is_open = FALSE' : ', is_online = FALSE') : '';
    const { rows: [updated] } = await c.query(
      `UPDATE ${table} SET status = $2, status_reason = $3, reviewed_by = $4, reviewed_at = now(), updated_at = now() ${extra} WHERE id = $1 RETURNING *`,
      [id, rule.to, b.reason, req.user.id],
    );
    if (entity === 'agent' && b.action === 'suspend') {
      await c.query(`UPDATE dispatch_offers SET status = 'withdrawn', responded_at = now() WHERE agent_id = $1 AND status = 'offered'`, [id]);
    }
    await c.query(
      `INSERT INTO audit_log (franchise_id, actor_type, actor_id, action, entity, entity_id, details) VALUES ($1,'admin',$2,$3,$4,$5,$6)`,
      [fid(req), req.user.id, b.action, entity, id, { reason: b.reason, from: row.status, to: rule.to }],
    );
    return publicProfile(updated);
  });
}

adminRouter.get('/shops', async (req, res) => {
  const status = String(req.query.status || 'all');
  const { from, to } = dateRange({ from: todayIST(-29) });
  const { rows } = await query(
    `SELECT s.id, s.code, s.shop_name, s.shop_type, s.owner_name, s.phone, s.address_line, s.pincode, s.status, s.status_reason, s.is_open, s.created_at, s.reviewed_at,
            s.photo_url, s.lat, s.lng, fn_shop_accepting(s.id) AS accepting, s.area_id, (SELECT a.name FROM areas a WHERE a.id = s.area_id) AS area_name, s.pin_at,
            (SELECT count(*) FROM shop_products sp WHERE sp.shop_id = s.id) AS menu_items,
            r.orders AS orders_30d, r.delivered AS delivered_30d, r.items_total AS sales_30d, r.rating, r.balance_due
       FROM shops s JOIN fn_report_shops($1, $2, $3) r ON r.shop_id = s.id
      WHERE s.franchise_id = $1 AND ($4 = 'all' OR s.status = $4)
      ORDER BY (s.status = 'pending') DESC, s.created_at DESC`,
    [fid(req), from, to, status],
  );
  res.json(rows);
});

// ---------------------------------------------------------------------------
// Areas: the list shops pick from when they sign up (no map). Position = where customers' distance is measured from.
// ---------------------------------------------------------------------------
const AREA = z.object({
  name: zText(80).min(2, 'enter the area name'),
  name_te: zOptText(80),
  pincode: z.string().trim().regex(/^[1-9]\d{5}$/, 'enter a 6-digit pincode').optional().or(z.literal('')),
  lat: z.coerce.number().min(-90).max(90),
  lng: z.coerce.number().min(-180).max(180),
  is_active: z.boolean().optional(),
});
async function checkInCity(req, lat, lng) {
  const f = await one('SELECT fn_distance_km(center_lat, center_lng, $2, $3) AS d, service_radius_km FROM franchises WHERE id = $1', [fid(req), lat, lng]);
  if (Number(f.d) > Number(f.service_radius_km)) throw badRequest(`This point is ${Number(f.d).toFixed(1)} km from the city centre — outside the city service area (${Number(f.service_radius_km)} km)`);
}

adminRouter.get('/areas', async (req, res) => {
  const { rows } = await query(
    `SELECT a.*, (SELECT count(*)::int FROM shops s WHERE s.area_id = a.id) AS shops
       FROM areas a WHERE a.franchise_id = $1 ORDER BY a.is_active DESC, a.sort_order, a.name`, [fid(req)]);
  const city = await one('SELECT name, center_lat, center_lng, service_radius_km FROM franchises WHERE id = $1', [fid(req)]);
  res.json({ city, areas: rows });
});

adminRouter.post('/areas', async (req, res) => {
  const b = parse(AREA, req.body);
  await checkInCity(req, b.lat, b.lng);
  const dup = await one('SELECT id FROM areas WHERE franchise_id = $1 AND lower(trim(name)) = lower(trim($2))', [fid(req), b.name]);
  if (dup) throw conflict('An area with this name is already in the list');
  const row = await one(
    `INSERT INTO areas (franchise_id, name, name_te, pincode, lat, lng, sort_order)
     VALUES ($1, $2, $3, $4, $5, $6, COALESCE((SELECT max(sort_order) FROM areas WHERE franchise_id = $1), 0) + 10) RETURNING *`,
    [fid(req), b.name, b.name_te, b.pincode || null, b.lat, b.lng]);
  await audit({ ...act(req), action: 'area_added', entity: 'area', entityId: row.id, details: { name: row.name } });
  res.status(201).json(row);
});

adminRouter.put('/areas/:id', async (req, res) => {
  const b = parse(AREA, req.body);
  await checkInCity(req, b.lat, b.lng);
  const dup = await one('SELECT id FROM areas WHERE franchise_id = $1 AND lower(trim(name)) = lower(trim($2)) AND id <> $3', [fid(req), b.name, Number(req.params.id) || 0]);
  if (dup) throw conflict('An area with this name is already in the list');
  const row = await tx(async (c) => {
    const { rows: [a] } = await c.query(
      `UPDATE areas SET name = $3, name_te = $4, pincode = $5, lat = $6, lng = $7, is_active = COALESCE($8, is_active), updated_at = now()
        WHERE id = $1 AND franchise_id = $2 RETURNING *`,
      [Number(req.params.id) || 0, fid(req), b.name, b.name_te, b.pincode || null, b.lat, b.lng, b.is_active ?? null]);
    if (!a) throw notFound('Area not found');
    // shops of this area move with it
    await c.query('UPDATE shops SET lat = $2, lng = $3, updated_at = now() WHERE area_id = $1 AND pin_at IS NULL', [a.id, a.lat, a.lng]);
    return a;
  });
  await audit({ ...act(req), action: 'area_updated', entity: 'area', entityId: row.id, details: { name: row.name, is_active: row.is_active } });
  res.json(row);
});

/** Put a shop in an area (fixes a shop whose map pin was wrong) */
adminRouter.put('/shops/:id/area', async (req, res) => {
  const b = parse(z.object({ area_id: zId }), req.body);
  const a = await one('SELECT * FROM areas WHERE id = $1 AND franchise_id = $2', [b.area_id, fid(req)]);
  if (!a) throw notFound('Area not found');
  // a shop that saved its exact GPS position keeps it; otherwise it moves to the area
  const row = await one(`UPDATE shops SET area_id = $2, lat = CASE WHEN pin_at IS NULL THEN $3 ELSE lat END, lng = CASE WHEN pin_at IS NULL THEN $4 ELSE lng END, updated_at = now()
                          WHERE id = $1 AND franchise_id = $5 RETURNING id, area_id, lat, lng, pin_at`,
    [Number(req.params.id) || 0, a.id, a.lat, a.lng, fid(req)]);
  if (!row) throw notFound('Shop not found');
  await audit({ ...act(req), action: 'shop_area_set', entity: 'shop', entityId: row.id, details: { area: a.name } });
  res.json({ ...row, area_name: a.name });
});

/** Warn a shop about one item photo (damaged flowers, blurry, wrong flower…). Hidden from customers until replaced. */
adminRouter.post('/shops/:id/products/:productId/photo-warning', async (req, res) => {
  const b = parse(z.object({ note: z.string().trim().min(3, 'Write what is wrong with the photo').max(300) }), req.body);
  const row = await one(
    `UPDATE shop_products sp SET photo_warning = $3, photo_warned_at = now(), photo_warned_by = $4
       FROM shops s WHERE s.id = sp.shop_id AND s.franchise_id = $5 AND sp.shop_id = $1 AND sp.product_id = $2 AND sp.photo_url IS NOT NULL
     RETURNING sp.*`,
    [Number(req.params.id) || 0, Number(req.params.productId) || 0, b.note, req.user.id, fid(req)],
  );
  if (!row) throw notFound('Photo not found');
  await audit({ ...act(req), action: 'photo_warned', entity: 'shop', entityId: row.shop_id, details: { product_id: row.product_id, reason: b.note } });
  res.json(row);
});

adminRouter.delete('/shops/:id/products/:productId/photo-warning', async (req, res) => {
  const row = await one(
    `UPDATE shop_products sp SET photo_warning = NULL, photo_warned_at = NULL, photo_warned_by = NULL
       FROM shops s WHERE s.id = sp.shop_id AND s.franchise_id = $3 AND sp.shop_id = $1 AND sp.product_id = $2 RETURNING sp.*`,
    [Number(req.params.id) || 0, Number(req.params.productId) || 0, fid(req)],
  );
  if (!row) throw notFound('Photo not found');
  await audit({ ...act(req), action: 'photo_warning_cleared', entity: 'shop', entityId: row.shop_id, details: { product_id: row.product_id } });
  res.json(row);
});

adminRouter.get('/shops/:id', async (req, res) => {
  const s = await one('SELECT * FROM shops WHERE id = $1 AND franchise_id = $2', [Number(req.params.id) || 0, fid(req)]);
  if (!s) throw notFound('Shop not found');
  const { rows: menu } = await query(
    `SELECT pr.id AS product_id, pr.name, pr.unit_label, pr.image_url, sp.price, sp.stock_qty, sp.is_available,
            sp.photo_url, sp.photo_at, sp.photo_warning, sp.photo_warned_at, wa.name AS photo_warned_by_name
       FROM shop_products sp JOIN products pr ON pr.id = sp.product_id LEFT JOIN admins wa ON wa.id = sp.photo_warned_by
      WHERE sp.shop_id = $1 ORDER BY (sp.photo_url IS NULL), sp.photo_at DESC NULLS LAST, pr.sort_order`, [s.id]);
  const { rows: log } = await query(
    `SELECT l.action, l.details, l.created_at, a.name AS by_name FROM audit_log l LEFT JOIN admins a ON a.id = l.actor_id AND l.actor_type = 'admin'
      WHERE l.entity = 'shop' AND l.entity_id = $1 ORDER BY l.created_at DESC`, [s.id]);
  res.json({ ...publicProfile(s), menu, log });
});

adminRouter.post('/shops/:id/review', requireManager, async (req, res) => res.json(await review(req, 'shops', 'shop')));

/** Remove a shop / partner that has no orders or payments (e.g. the "(Test)" accounts once real ones join) — fn_admin_remove_account */
const removeAccount = (kind) => async (req, res) => {
  const b = parse(z.object({ reason: zText(200).min(3, 'give a reason') }), req.body ?? {});
  await query('SELECT fn_admin_remove_account($1, $2, $3, $4)', [kind, Number(req.params.id) || 0, req.user.id, b.reason]);
  res.json({ ok: true });
};
adminRouter.delete('/shops/:id', requireManager, removeAccount('shop'));
adminRouter.delete('/agents/:id', requireManager, removeAccount('agent'));

adminRouter.get('/agents', async (req, res) => {
  const status = String(req.query.status || 'all');
  const { from, to } = dateRange({ from: todayIST(-29) });
  const { rows } = await query(
    `SELECT a.id, a.code, a.name, a.phone, a.vehicle_type, a.vehicle_number, a.status, a.status_reason, a.is_online, a.location_at, a.created_at, a.photo_url,
            EXISTS (SELECT 1 FROM orders o WHERE o.agent_id = a.id AND o.status IN ('accepted','ready','picked_up')) AS busy,
            r.deliveries AS deliveries_30d, r.earnings AS earnings_30d, r.rating, r.cash_in_hand, r.balance_due
       FROM agents a JOIN fn_report_agents($1, $2, $3) r ON r.agent_id = a.id
      WHERE a.franchise_id = $1 AND ($4 = 'all' OR a.status = $4)
      ORDER BY (a.status = 'pending') DESC, a.is_online DESC, a.created_at DESC`,
    [fid(req), from, to, status],
  );
  res.json(rows);
});

adminRouter.get('/agents/:id', async (req, res) => {
  const a = await one('SELECT * FROM agents WHERE id = $1 AND franchise_id = $2', [Number(req.params.id) || 0, fid(req)]);
  if (!a) throw notFound('Partner not found');
  const { rows: log } = await query(
    `SELECT l.action, l.details, l.created_at, ad.name AS by_name FROM audit_log l LEFT JOIN admins ad ON ad.id = l.actor_id AND l.actor_type = 'admin'
      WHERE l.entity = 'agent' AND l.entity_id = $1 ORDER BY l.created_at DESC`, [a.id]);
  res.json({ ...publicProfile(a), log });
});

adminRouter.post('/agents/:id/review', requireManager, async (req, res) => res.json(await review(req, 'agents', 'agent')));

// ---------------------------------------------------------------------------
// Customers who ordered in this city
// ---------------------------------------------------------------------------
adminRouter.get('/customers', async (req, res) => {
  const q = req.query.q ? `%${String(req.query.q).trim()}%` : null;
  const { rows } = await query(
    `SELECT c.id, c.name, c.phone, c.created_at, count(o.id) AS orders,
            count(o.id) FILTER (WHERE o.status = 'delivered') AS delivered,
            COALESCE(sum(o.total) FILTER (WHERE o.status = 'delivered'), 0) AS spent, max(o.placed_at) AS last_order_at
       FROM customers c JOIN orders o ON o.customer_id = c.id AND o.franchise_id = $1
      WHERE ($2::text IS NULL OR c.name ILIKE $2 OR c.phone ILIKE $2)
      GROUP BY c.id ORDER BY max(o.placed_at) DESC LIMIT 500`,
    [fid(req), q],
  );
  res.json(rows);
});

// ---------------------------------------------------------------------------
// Reports
// ---------------------------------------------------------------------------
adminRouter.get('/reports', async (req, res) => {
  const { from, to } = dateRange(req.query);
  const [{ s }, { rows: daily }, { rows: shops }, { rows: agents }, { rows: top }] = await Promise.all([
    one('SELECT fn_report_summary($1, NULL, NULL, $2, $3) AS s', [fid(req), from, to]),
    query('SELECT * FROM fn_report_daily($1, NULL, NULL, $2, $3)', [fid(req), from, to]),
    query('SELECT * FROM fn_report_shops($1, $2, $3)', [fid(req), from, to]),
    query('SELECT * FROM fn_report_agents($1, $2, $3)', [fid(req), from, to]),
    query('SELECT * FROM fn_report_top_products($1, NULL, $2, $3, 15)', [fid(req), from, to]),
  ]);
  res.json({ summary: s, daily, shops, agents, top_products: top });
});

// ---------------------------------------------------------------------------
// Settlements: cash deposits from partners, payouts to shops and partners
// ---------------------------------------------------------------------------
adminRouter.get('/settlements', async (req, res) => {
  const { from, to } = dateRange(req.query);
  const [{ rows: shops }, { rows: agents }, { rows: payouts }, { rows: deposits }] = await Promise.all([
    query(`SELECT shop_id, code, shop_name, status, earned_all_time, paid_all_time, balance_due FROM fn_report_shops($1, $2, $3) ORDER BY balance_due DESC`, [fid(req), from, to]),
    query(`SELECT agent_id, code, name, status, cash_collected_all_time, cash_deposited_all_time, cash_in_hand, earned_all_time, paid_all_time, balance_due
             FROM fn_report_agents($1, $2, $3) ORDER BY cash_in_hand DESC, balance_due DESC`, [fid(req), from, to]),
    query(`SELECT p.*, CASE WHEN p.party_type = 'shop' THEN s.shop_name ELSE a.name END AS party_name, ad.name AS recorded_by_name
             FROM payouts p LEFT JOIN shops s ON p.party_type = 'shop' AND s.id = p.party_id LEFT JOIN agents a ON p.party_type = 'agent' AND a.id = p.party_id
             LEFT JOIN admins ad ON ad.id = p.recorded_by
            WHERE p.franchise_id = $1 ORDER BY p.created_at DESC LIMIT 200`, [fid(req)]),
    query(`SELECT d.*, a.name AS agent_name, ad.name AS recorded_by_name FROM cash_deposits d JOIN agents a ON a.id = d.agent_id LEFT JOIN admins ad ON ad.id = d.recorded_by
            WHERE d.franchise_id = $1 ORDER BY d.created_at DESC LIMIT 200`, [fid(req)]),
  ]);
  res.json({ shops, agents, payouts, deposits });
});

adminRouter.post('/cash-deposits', requireManager, async (req, res) => {
  const b = parse(z.object({ agent_id: zId, amount: z.coerce.number().positive().multipleOf(0.01), note: zOptText(200) }), req.body);
  const row = await tx(async (c) => {
    const { rows: [a] } = await c.query('SELECT id FROM agents WHERE id = $1 AND franchise_id = $2 FOR UPDATE', [b.agent_id, fid(req)]);
    if (!a) throw notFound('Partner not found');
    // only CASH sits with the rider; UPI goes straight to the city account
    const { rows: [bal] } = await c.query('SELECT fn_agent_cash_in_hand($1) AS cash_in_hand', [b.agent_id]);
    if (b.amount > Number(bal.cash_in_hand)) throw badRequest(`Partner holds only ₹${bal.cash_in_hand} in cash`);
    const { rows: [d] } = await c.query(
      `INSERT INTO cash_deposits (franchise_id, agent_id, amount, note, recorded_by) VALUES ($1,$2,$3,$4,$5) RETURNING *`,
      [fid(req), b.agent_id, b.amount, b.note, req.user.id]);
    return d;
  });
  await audit({ ...act(req), action: 'cash_deposit', entity: 'agent', entityId: b.agent_id, details: { amount: b.amount } });
  res.status(201).json(row);
});

// Cash / UPI collected by riders, by delivery date
adminRouter.get('/collections', async (req, res) => {
  const { from, to } = dateRange({ from: req.query.from || todayIST(), to: req.query.to });
  res.json(await loadCollections(fid(req), from, to));
});

// Manager ticks a UPI payment as seen in the city's bank statement (or un-ticks it)
adminRouter.post('/orders/:id/upi-verify', requireManager, async (req, res) => {
  const b = parse(z.object({ verified: z.boolean().default(true) }), req.body ?? {});
  const id = Number(req.params.id) || 0;
  await query('SELECT fn_admin_verify_upi($1, $2, $3)', [id, req.user.id, b.verified]);
  await audit({ ...act(req), action: b.verified ? 'upi_verified' : 'upi_unverified', entity: 'order', entityId: id });
  const o = await one('SELECT id, order_no, collected_via, upi_verified_at, upi_verified_by FROM orders WHERE id = $1', [id]);
  res.json(o);
});

adminRouter.post('/payouts', requireManager, async (req, res) => {
  const b = parse(z.object({
    party_type: z.enum(['shop', 'agent']), party_id: zId,
    amount: z.coerce.number().positive().multipleOf(0.01),
    method: z.enum(['bank', 'upi', 'cash']).default('bank'),
    reference: zOptText(80), note: zOptText(200),
  }), req.body);
  const table = b.party_type === 'shop' ? 'shops' : 'agents';
  const col = b.party_type === 'shop' ? 'shop_earning' : 'agent_earning';
  const idCol = b.party_type === 'shop' ? 'shop_id' : 'agent_id';
  const row = await tx(async (c) => {
    const { rows: [p] } = await c.query(`SELECT id FROM ${table} WHERE id = $1 AND franchise_id = $2 FOR UPDATE`, [b.party_id, fid(req)]);
    if (!p) throw notFound('Not found');
    const { rows: [bal] } = await c.query(
      `SELECT (SELECT COALESCE(sum(${col}), 0) FROM orders WHERE ${idCol} = $1 AND status = 'delivered')
            - (SELECT COALESCE(sum(amount), 0) FROM payouts WHERE party_type = $2 AND party_id = $1) AS due`, [b.party_id, b.party_type]);
    if (b.amount > Number(bal.due)) throw badRequest(`Only ₹${bal.due} is due`);
    const { rows: [x] } = await c.query(
      `INSERT INTO payouts (franchise_id, party_type, party_id, amount, method, reference, note, recorded_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [fid(req), b.party_type, b.party_id, b.amount, b.method, b.reference, b.note, req.user.id]);
    return x;
  });
  await audit({ ...act(req), action: 'payout', entity: b.party_type, entityId: b.party_id, details: { amount: b.amount, method: b.method, reference: b.reference } });
  res.status(201).json(row);
});

adminRouter.get('/audit', async (req, res) => {
  const { rows } = await query(
    `SELECT l.*, ad.name AS admin_name FROM audit_log l LEFT JOIN admins ad ON l.actor_type = 'admin' AND ad.id = l.actor_id
      WHERE l.franchise_id = $1 ORDER BY l.created_at DESC LIMIT 300`, [fid(req)]);
  res.json(rows);
});

// ---------------------------------------------------------------------------
// "Get your price" (pooja lists): the team calls shops, sends a price, the customer may bargain twice.
//   tab = waiting (team must answer) · customer (waiting for the customer) · ordered · closed · all
// ---------------------------------------------------------------------------
const PR_TABS = {
  waiting: `r.status IN ('new','countered')`,
  customer: `r.status = 'quoted'`,
  ordered: `r.status = 'accepted'`,
  closed: `r.status IN ('cancelled','declined','expired')`,
  all: 'TRUE',
};

adminRouter.get('/price-requests', async (req, res) => {
  await expireTalks();
  const tab = PR_TABS[req.query.tab] ? String(req.query.tab) : 'waiting';
  const [{ rows }, counts] = await Promise.all([
    query(`${PR_LIST_SQL} WHERE r.franchise_id = $1 AND ${PR_TABS[tab]}
            ORDER BY CASE r.status WHEN 'countered' THEN 0 WHEN 'new' THEN 1 ELSE 2 END, r.pooja_date, r.created_at DESC LIMIT 300`, [fid(req)]),
    one(`SELECT count(*) FILTER (WHERE status IN ('new','countered')) AS waiting, count(*) FILTER (WHERE status = 'quoted') AS customer,
                count(*) FILTER (WHERE status = 'accepted') AS ordered, count(*) FILTER (WHERE status IN ('cancelled','declined','expired')) AS closed,
                count(*) AS all
           FROM price_requests WHERE franchise_id = $1`, [fid(req)]),
  ]);
  res.json({ tab, counts, requests: rows });
});

adminRouter.get('/price-requests/:id', async (req, res) => {
  res.json(await loadPriceRequest(Number(req.params.id) || 0, { role: 'admin', id: fid(req) }));
});

/** Delivery charge the city's slabs give for this flowers amount (a hint for the price form) */
adminRouter.get('/delivery-fee', async (req, res) => {
  const items = Math.max(0, Number(req.query.items_total) || 0);
  const r = await one('SELECT fn_delivery_fee(delivery_fee_slabs, delivery_fee, $2) AS fee FROM franchises WHERE id = $1', [fid(req), items]);
  res.json({ items_total: items, delivery_fee: Number(r.fee) });
});

const prLine = z.object({
  product_id: zId.optional().nullable(),
  name: zText(120).min(2, 'every line needs a name'),
  quantity: z.coerce.number().int('use whole numbers').min(1).max(100000),
  unit_label: zOptText(40),
  unit_price: z.coerce.number().positive('every line needs a price').max(1_000_000),
});

adminRouter.post('/price-requests/:id/quote', async (req, res) => {
  const b = parse(z.object({
    shop_id: zId,
    lines: z.array(prLine).min(1, 'add at least one line').max(80),
    delivery_fee: z.coerce.number().min(0).max(5000),
    amount: z.coerce.number().positive().max(10_000_000).optional().nullable(),
    final: z.boolean().default(false),
    message: zOptText(300),
  }), req.body);
  const id = Number(req.params.id) || 0;
  await query('SELECT fn_pr_quote($1, $2, $3, $4::jsonb, $5, $6, $7, $8)',
    [id, req.user.id, b.shop_id, JSON.stringify(b.lines), b.delivery_fee, b.amount ?? null, b.final, b.message]);
  const r = await loadPriceRequest(id, { role: 'admin', id: fid(req) });
  await audit({ ...act(req), action: r.is_final ? 'price_final_sent' : 'price_sent', entity: 'price_request', entityId: id,
    details: { amount: r.current_amount, shop_id: b.shop_id } });
  res.json(r);
});

adminRouter.post('/price-requests/:id/accept-counter', async (req, res) => {
  const id = Number(req.params.id) || 0;
  await query('SELECT fn_pr_accept_counter($1, $2)', [id, req.user.id]);
  const r = await loadPriceRequest(id, { role: 'admin', id: fid(req) });
  await audit({ ...act(req), action: 'counter_accepted', entity: 'price_request', entityId: id, details: { amount: r.current_amount, order_id: r.order_id } });
  res.json(r);
});

adminRouter.post('/price-requests/:id/decline', async (req, res) => {
  const b = parse(z.object({ reason: zText(200).min(3, 'give a reason') }), req.body);
  const id = Number(req.params.id) || 0;
  await query('SELECT fn_pr_decline($1, $2, $3)', [id, req.user.id, b.reason]);
  await audit({ ...act(req), action: 'price_request_declined', entity: 'price_request', entityId: id, details: { reason: b.reason } });
  res.json(await loadPriceRequest(id, { role: 'admin', id: fid(req) }));
});

// ---------------------------------------------------------------------------
// New pooja items asked for by pooja stores: approve (the item joins the common list) or reject with a reason
// ---------------------------------------------------------------------------
const REQ_SQL = `
  SELECT r.*, s.shop_name, s.shop_type, s.code AS shop_code, s.phone AS shop_phone, c.name AS category_name, ad.name AS reviewed_by_name,
         p.name AS product_name,
         COALESCE((SELECT json_agg(json_build_object('id', x.id, 'name', x.name, 'unit_label', x.unit_label, 'mrp', x.mrp, 'image_url', x.image_url) ORDER BY x.name)
                     FROM (SELECT pr.* FROM products pr
                            WHERE pr.department = s.shop_type AND pr.is_active AND r.status = 'requested'
                              AND lower(pr.name) LIKE '%' || lower(split_part(regexp_replace(trim(r.name), '[^A-Za-z0-9 ]', '', 'g'), ' ', 1)) || '%'
                            LIMIT 4) x), '[]') AS similar
    FROM product_requests r
    JOIN shops s ON s.id = r.shop_id
    LEFT JOIN categories c ON c.id = r.category_id
    LEFT JOIN admins ad ON ad.id = r.reviewed_by
    LEFT JOIN products p ON p.id = r.product_id`;

adminRouter.get('/item-requests', async (req, res) => {
  const status = ['requested', 'approved', 'rejected'].includes(req.query.status) ? req.query.status : null;
  const { rows } = await query(
    `${REQ_SQL} WHERE r.franchise_id = $1 AND ($2::text IS NULL OR r.status = $2)
      ORDER BY (r.status = 'requested') DESC, CASE WHEN r.status = 'requested' THEN r.created_at END, r.reviewed_at DESC NULLS LAST LIMIT 200`,
    [fid(req), status],
  );
  const { rows: categories } = await query(`SELECT id, name, name_te, icon, department FROM categories ORDER BY department, sort_order, id`);
  res.json({ requests: rows, categories });
});

adminRouter.post('/item-requests/:id/approve', async (req, res) => {
  const b = parse(z.object({
    name: zOptText(80), name_te: zOptText(80), category_id: zId.optional().nullable(),
    mrp: z.coerce.number().positive().max(100000).optional().nullable(),
    product_id: zId.optional().nullable(),          // "this is really <existing item>": put that one on the store's menu
  }), req.body ?? {});
  const id = Number(req.params.id) || 0;
  const { pid } = await one('SELECT fn_approve_product_request($1, $2, $3, $4, $5, $6, $7) AS pid',
    [id, req.user.id, b.name || null, b.name_te || null, b.category_id ?? null, b.mrp ?? null, b.product_id ?? null]);
  await audit({ ...act(req), action: 'item_request_approved', entity: 'product_request', entityId: id, details: { product_id: pid, existing: Boolean(b.product_id) } });
  res.json(await one(`${REQ_SQL} WHERE r.id = $1`, [id]));
});

adminRouter.post('/item-requests/:id/reject', async (req, res) => {
  const b = parse(z.object({ reason: zText(200).min(3, 'give a reason') }), req.body);
  const id = Number(req.params.id) || 0;
  await query('SELECT fn_reject_product_request($1, $2, $3)', [id, req.user.id, b.reason]);
  await audit({ ...act(req), action: 'item_request_rejected', entity: 'product_request', entityId: id, details: { reason: b.reason } });
  res.json(await one(`${REQ_SQL} WHERE r.id = $1`, [id]));
});

// ---------------------------------------------------------------------------
// Shop menu items waiting for the city admin: a new item at the shop's own price / photo, or a new photo.
// Approve → customers see it. Reject → it stays off and the shop sees the note (it can change and send again).
// ---------------------------------------------------------------------------
adminRouter.get('/item-approvals', async (req, res) => {
  const { rows } = await query(
    `SELECT sp.shop_id, sp.product_id, sp.price, sp.stock_qty, sp.is_available, sp.photo_url, sp.photo_at, sp.review_status, sp.photo_status, sp.submitted_at, sp.reviewed_at, sp.updated_at,
            s.shop_name, s.code AS shop_code, s.phone AS shop_phone, s.shop_type, s.status AS shop_status,
            pr.name, pr.name_te, pr.unit_label, pr.unit_grams, pr.image_url, pr.suggested_price, pr.mrp,
            (SELECT round(avg(x.price), 2) FROM shop_products x JOIN shops xs ON xs.id = x.shop_id
              WHERE x.product_id = sp.product_id AND x.review_status = 'approved' AND xs.franchise_id = s.franchise_id AND x.shop_id <> sp.shop_id) AS city_avg_price,
            (SELECT count(*)::int FROM shop_products x JOIN shops xs ON xs.id = x.shop_id
              WHERE x.product_id = sp.product_id AND x.review_status = 'approved' AND xs.franchise_id = s.franchise_id AND x.shop_id <> sp.shop_id) AS city_shops
       FROM shop_products sp JOIN shops s ON s.id = sp.shop_id JOIN products pr ON pr.id = sp.product_id
      WHERE s.franchise_id = $1 AND s.status <> 'rejected' AND ${TO_CHECK}
      ORDER BY COALESCE(sp.submitted_at, sp.updated_at), s.shop_name, pr.name LIMIT 300`,
    [fid(req)],
  );
  res.json(rows);
});

adminRouter.post('/item-approvals/:shopId/:productId', async (req, res) => {
  const b = parse(z.object({
    action: z.enum(['approve', 'hide', 'remove_photo', 'reject']),   // approve = "looks fine"; reject = old name of hide
    note: zOptText(300),
  }), req.body);
  const shopId = Number(req.params.shopId) || 0, productId = Number(req.params.productId) || 0;
  const cur = await one(
    `SELECT sp.* FROM shop_products sp JOIN shops s ON s.id = sp.shop_id WHERE sp.shop_id = $1 AND sp.product_id = $2 AND s.franchise_id = $3`,
    [shopId, productId, fid(req)]);
  if (!cur) throw notFound('Item not found');
  let row;
  if (b.action === 'approve') {
    row = await one(
      `UPDATE shop_products SET review_status = 'approved', photo_status = 'approved', review_note = NULL,
              reviewed_at = now(), reviewed_by = $3, updated_at = now() WHERE shop_id = $1 AND product_id = $2 RETURNING *`,
      [shopId, productId, req.user.id]);   // the admin never changes a shop's price: hide it with a note and the shop fixes it
  } else {
    if (!b.note) throw badRequest('Write what the shop should fix');
    // hide the item from customers, or only remove the shop's photo (the item stays on sale)
    row = b.action === 'remove_photo'
      ? await one(`UPDATE shop_products SET photo_url = NULL, photo_at = NULL, photo_status = 'approved', review_note = $3, reviewed_at = now(), reviewed_by = $4, updated_at = now()
                    WHERE shop_id = $1 AND product_id = $2 RETURNING *`, [shopId, productId, b.note, req.user.id])
      : await one(`UPDATE shop_products SET review_status = 'rejected', photo_status = 'approved', review_note = $3, reviewed_at = now(), reviewed_by = $4, updated_at = now()
                    WHERE shop_id = $1 AND product_id = $2 RETURNING *`, [shopId, productId, b.note, req.user.id]);
  }
  await audit({ ...act(req), action: { approve: 'shop_item_checked', remove_photo: 'shop_item_photo_removed' }[b.action] || 'shop_item_hidden', entity: 'shop', entityId: shopId,
    details: { product_id: productId, price: row.price, note: b.note || undefined } });
  res.json(row);
});

// Daily pooja flowers — monthly subscription (routes in ./subscriptions.js)
mountAdminSubs(adminRouter);
