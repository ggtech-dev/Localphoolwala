import { Router } from 'express';
import { z } from 'zod';
import { query, one } from '../db.js';
import { requireAuth, requireApproved } from '../middleware/auth.js';
import { notFound, badRequest } from '../lib/errors.js';
import { parse, zId, zText, zOptText, zLat, zLng, zPincode, dateRange, publicProfile } from '../lib/util.js';
import { loadOrder, ORDER_LIST_SQL } from '../lib/orders.js';
import { upload, saveUpload } from '../lib/uploads.js';

import { mountShopSubs } from './subscriptions.js';
import { mountPush } from '../lib/push.js';

export const shopRouter = Router();
const zFree = (max) => z.preprocess((v) => (v == null ? '' : String(v)), z.string().trim().max(max)).transform((v) => v || null);
shopRouter.use(requireAuth('shop'));
mountPush(shopRouter, 'shop');

// ---------------------------------------------------------------------------
// Profile (available while pending, so the owner can finish documents)
// ---------------------------------------------------------------------------
shopRouter.get('/me', async (req, res) => {
  const f = await one('SELECT delivery_fee, delivery_fee_slabs, commission_pct, min_order_amount FROM franchises WHERE id = $1', [req.user.franchise_id]);
  const { accepting } = await one('SELECT fn_shop_accepting($1) AS accepting', [req.user.id]);
  res.json({ ...publicProfile(req.user), accepting, terms: f });
});

shopRouter.put('/me', async (req, res) => {
  const b = parse(z.object({
    // no format rules: the city admin checks the details (user decision Dec 18, 2026)
    shop_name: zText(100).min(1, 'enter the shop name'), owner_name: zFree(80),
    email: zFree(120),
    address_line: zFree(200), landmark: zFree(120), pincode: zFree(20),
    area_id: zId,
    opens_at: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/), closes_at: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/),
    prep_minutes: z.coerce.number().int().min(1).max(240),
    gstin: zFree(40), trade_licence_no: zFree(60),
    bank_account_name: zFree(100), bank_account_no: zFree(40), bank_ifsc: zFree(30), upi_id: zFree(100),
  }), req.body);
  // the shop's position is its area's (areas are kept by the city admin)
  const area = await one('SELECT id, lat, lng FROM areas WHERE id = $1 AND franchise_id = $2 AND (is_active OR id = $3)', [b.area_id, req.user.franchise_id, req.user.area_id ?? 0]);
  if (!area) throw badRequest('Please choose your area from the list');
  b.lat = area.lat; b.lng = area.lng;
  const row = await one(
    `UPDATE shops SET shop_name=$2, owner_name=$3, email=$4, address_line=$5, landmark=$6, pincode=$7, lat=CASE WHEN pin_at IS NULL THEN $8 ELSE lat END, lng=CASE WHEN pin_at IS NULL THEN $9 ELSE lng END, opens_at=$10, closes_at=$11,
            prep_minutes=$12, gstin=$13, trade_licence_no=$14, bank_account_name=$15, bank_account_no=$16, bank_ifsc=$17, upi_id=$18, area_id=$19, updated_at=now()
      WHERE id = $1 RETURNING *`,
    [req.user.id, b.shop_name, b.owner_name || '', b.email || null, b.address_line || '', b.landmark, b.pincode, b.lat, b.lng, b.opens_at, b.closes_at,
     b.prep_minutes, b.gstin, b.trade_licence_no, b.bank_account_name, b.bank_account_no || null, b.bank_ifsc || null, b.upi_id, area.id],
  );
  res.json(publicProfile(row));
});

/** "I am at my shop" — save the phone's GPS as the exact shop position (for riders' Navigate) */
shopRouter.post('/me/pin', async (req, res) => {
  const b = parse(z.object({ lat: zLat, lng: zLng, accuracy: z.coerce.number().min(0).max(100000) }), req.body);
  if (b.accuracy > 150) throw badRequest(`Your phone's location is not exact yet (±${Math.round(b.accuracy)} m). Go outside the shop door, turn on GPS / high accuracy, wait a few seconds and try again.`);
  const f = await one('SELECT fn_distance_km(center_lat, center_lng, $2, $3) AS d, service_radius_km, name FROM franchises WHERE id = $1', [req.user.franchise_id, b.lat, b.lng]);
  if (Number(f.d) > Number(f.service_radius_km)) throw badRequest(`This location is ${Number(f.d).toFixed(1)} km from ${f.name} — outside the city. Save it while you are standing in your shop.`);
  if (req.user.area_id) {
    const a = await one('SELECT name, fn_distance_km(lat, lng, $2, $3) AS d FROM areas WHERE id = $1', [req.user.area_id, b.lat, b.lng]);
    if (a && Number(a.d) > 4) throw badRequest(`This location is ${Number(a.d).toFixed(1)} km from ${a.name}. Save it while you are standing in your shop, or ask the city team to change your area.`);
  }
  const row = await one('UPDATE shops SET lat = $2, lng = $3, pin_at = now(), pin_accuracy_m = $4, updated_at = now() WHERE id = $1 RETURNING *',
    [req.user.id, b.lat, b.lng, Math.round(b.accuracy)]);
  res.json(publicProfile(row));
});

/** Areas of the shop's city (for the profile dropdown) */
shopRouter.get('/areas', async (req, res) => {
  const { rows } = await query('SELECT id, name, name_te, pincode FROM areas WHERE franchise_id = $1 AND (is_active OR id = $2) ORDER BY sort_order, name', [req.user.franchise_id, req.user.area_id ?? 0]);
  res.json(rows);
});

/** Upload shop photo (public) or a document (private): kind = photo | licence | id_proof | bank_proof */
shopRouter.post('/me/files/:kind', upload.single('file'), async (req, res) => {
  const kind = req.params.kind;
  if (!['photo', 'licence', 'id_proof', 'bank_proof'].includes(kind)) throw badRequest('Unknown document type');
  const url = saveUpload(req.file, kind === 'photo' ? 'public' : 'private');
  const row = kind === 'photo'
    ? await one('UPDATE shops SET photo_url = $2, updated_at = now() WHERE id = $1 RETURNING *', [req.user.id, url])
    : await one(`UPDATE shops SET documents = documents || jsonb_build_object($2::text, $3::text), updated_at = now() WHERE id = $1 RETURNING *`, [req.user.id, kind, url]);
  res.json(publicProfile(row));
});

/** Open / close for orders */
shopRouter.post('/me/open', requireApproved, async (req, res) => {
  const b = parse(z.object({ is_open: z.boolean() }), req.body);
  await query('UPDATE shops SET is_open = $2, updated_at = now() WHERE id = $1', [req.user.id, b.is_open]);
  const { accepting } = await one('SELECT fn_shop_accepting($1) AS accepting', [req.user.id]);
  res.json({ is_open: b.is_open, accepting });
});

// ---------------------------------------------------------------------------
// Menu: the master catalogue with this shop's price and stock.
// A flower shop sees only flowers, a fruits shop only fruits, a pooja store only pooja items (shops.shop_type, chosen at sign-up).
// ---------------------------------------------------------------------------
shopRouter.get('/catalog', async (req, res) => {
  const type = req.user.shop_type || 'flowers';
  const { rows } = await query(
    // the shop sees the item names only: no company price / MRP (the shop sets its own price, the city admin checks it)
    `SELECT pr.id, pr.name, pr.name_te, pr.sell_unit, pr.unit_label, pr.unit_grams, pr.image_url, pr.max_qty, pr.department,
            (SELECT array_agg(pc.category_id) FROM product_categories pc WHERE pc.product_id = pr.id) AS category_ids,
            sp.price, sp.stock_qty, sp.is_available, sp.updated_at, sp.photo_url, sp.photo_at, sp.photo_warning, sp.photo_warned_at, (sp.shop_id IS NOT NULL) AS listed,
            sp.review_status, sp.review_note, sp.submitted_at, sp.photo_status
       FROM products pr LEFT JOIN shop_products sp ON sp.product_id = pr.id AND sp.shop_id = $1
      WHERE pr.is_active AND pr.department = $2
      ORDER BY (sp.shop_id IS NULL), pr.sort_order, pr.id`,
    [req.user.id, type],
  );
  const { rows: categories } = await query('SELECT id, name, name_te, icon FROM categories WHERE is_visible AND department = $1 ORDER BY sort_order, id', [type]);
  res.json({ shop_type: type, products: rows, categories });
});

shopRouter.put('/catalog/:productId', async (req, res) => {
  const b = parse(z.object({
    price: z.coerce.number().positive('enter your price').max(100000).transform((v) => Math.round(v * 100) / 100),
    stock_qty: z.coerce.number().int().min(0).max(100000),
    is_available: z.boolean().default(true),
  }), req.body);
  const pid = Number(req.params.productId) || 0;
  const p = await one('SELECT id FROM products WHERE id = $1 AND is_active', [pid]);
  if (!p) throw notFound('Product not found');
  // live straight away ("open by default"); a new item, a new price or an item the city admin hid and the shop fixed
  // goes on the city admin's "to check" list (submitted_at newer than reviewed_at). Stock / on-off changes are not listed.
  const row = await one(
    `INSERT INTO shop_products (shop_id, product_id, price, stock_qty, is_available, review_status, submitted_at) VALUES ($1,$2,$3,$4,$5,'approved',now())
     ON CONFLICT (shop_id, product_id) DO UPDATE SET price = EXCLUDED.price, stock_qty = EXCLUDED.stock_qty, is_available = EXCLUDED.is_available, updated_at = now(),
       submitted_at = CASE WHEN shop_products.review_status <> 'approved' OR shop_products.price IS DISTINCT FROM EXCLUDED.price THEN now() ELSE shop_products.submitted_at END,
       review_note = CASE WHEN shop_products.review_status <> 'approved' THEN NULL ELSE shop_products.review_note END,
       review_status = 'approved'
     RETURNING *`,
    [req.user.id, pid, b.price, b.stock_qty, b.is_available],
  );
  res.json(row);
});

/** The shop's own photo of an item on its menu (customers see it on the product page) */
shopRouter.post('/catalog/:productId/photo', upload.single('file'), async (req, res) => {
  const pid = Number(req.params.productId) || 0;
  const listed = await one('SELECT 1 FROM shop_products WHERE shop_id = $1 AND product_id = $2', [req.user.id, pid]);
  if (!listed) throw notFound('Add this item to your menu first, then add its photo');
  const url = saveUpload(req.file, 'public');
  // live straight away; the city admin sees it on the "to check" list and can remove it with a note
  const row = await one(`UPDATE shop_products SET photo_url = $3, photo_at = now(), photo_status = 'approved', updated_at = now(), submitted_at = now(), review_note = NULL,
                            review_status = 'approved'
                          WHERE shop_id = $1 AND product_id = $2 RETURNING *`, [req.user.id, pid, url]);
  res.json(row);
});

shopRouter.delete('/catalog/:productId/photo', async (req, res) => {
  const row = await one(`UPDATE shop_products SET photo_url = NULL, photo_at = NULL, photo_status = 'approved', updated_at = now() WHERE shop_id = $1 AND product_id = $2 RETURNING *`, [req.user.id, Number(req.params.productId) || 0]);
  if (!row) throw notFound('Item not on your menu');
  res.json(row);
});

shopRouter.delete('/catalog/:productId', async (req, res) => {
  await query('DELETE FROM shop_products WHERE shop_id = $1 AND product_id = $2', [req.user.id, Number(req.params.productId) || 0]);
  res.json({ ok: true });
});

// ---------------------------------------------------------------------------
// Pooja stores: ask for an item that is not in the list. It shows to customers only after the city team approves it.
// multipart form: name, name_te, category_id, sell_unit, unit_label, mrp, price, stock_qty, note + optional photo "file"
// ---------------------------------------------------------------------------
shopRouter.get('/item-requests', async (req, res) => {
  const { rows } = await query(
    `SELECT r.id, r.name, r.name_te, r.category_id, c.name AS category_name, r.sell_unit, r.unit_label, r.mrp, r.price, r.stock_qty,
            r.photo_url, r.note, r.status, r.reason, r.product_id, r.created_at, r.reviewed_at
       FROM product_requests r LEFT JOIN categories c ON c.id = r.category_id
      WHERE r.shop_id = $1 ORDER BY (r.status = 'requested') DESC, r.created_at DESC LIMIT 100`,
    [req.user.id],
  );
  res.json(rows);
});

shopRouter.post('/item-requests', upload.single('file'), async (req, res) => {
  const b = parse(z.object({
    name: zText(80).min(2, 'give the item a name'),
    name_te: zOptText(80),
    category_id: z.coerce.number().int().positive().optional().nullable(),
    sell_unit: z.enum(['piece', 'pack', 'box', 'set', 'bunch', 'dozen']).default('piece'),
    unit_label: zText(40).optional().default(''),
    mrp: z.preprocess((v) => (v === '' || v == null ? undefined : v), z.coerce.number().positive().max(100000).optional()),
    price: z.coerce.number().positive('enter your price').max(100000),
    stock_qty: z.coerce.number().int().min(0).max(100000).default(10),
    note: zOptText(300),
  }), req.body ?? {});
  const photo = req.file ? saveUpload(req.file, 'public') : null;
  const { id } = await one('SELECT fn_request_product($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) AS id',
    [req.user.id, b.name, b.name_te || null, b.category_id || null, b.sell_unit, b.unit_label || null, b.mrp ?? null, b.price, b.stock_qty, photo, b.note || null]);
  res.status(201).json(await one('SELECT * FROM product_requests WHERE id = $1', [id]));
});

// ---------------------------------------------------------------------------
// Orders
// ---------------------------------------------------------------------------
const SHOP_LIST_HIDE = ['agent_earning', 'platform_income', 'franchise_earning', 'hq_earning', 'customer_id'];
const shopRow = (r) => { const o = { ...r }; for (const k of SHOP_LIST_HIDE) delete o[k]; o.customer_name = (r.customer_name || '').split(' ')[0]; return o; };

shopRouter.get('/orders', requireApproved, async (req, res) => {
  const tab = String(req.query.tab || 'active');
  const where = {
    new: `o.status = 'placed'`,
    active: `o.status IN ('placed','accepted','ready','picked_up')`,
    preparing: `o.status = 'accepted'`,
    ready: `o.status = 'ready'`,
    history: `o.status IN ('delivered','cancelled','rejected')`,
  }[tab] || 'TRUE';
  const { rows } = await query(
    `${ORDER_LIST_SQL} WHERE o.shop_id = $1 AND ${where} ORDER BY ${tab === 'history' ? 'o.placed_at DESC' : 'o.placed_at'} LIMIT 200`,
    [req.user.id],
  );
  res.json(rows.map(shopRow));
});

shopRouter.get('/orders/:id', async (req, res) => {
  res.json(await loadOrder(Number(req.params.id) || 0, { role: 'shop', id: req.user.id }));
});

shopRouter.post('/orders/:id/accept', requireApproved, async (req, res) => {
  await query('SELECT fn_shop_accept($1, $2)', [Number(req.params.id) || 0, req.user.id]);
  res.json(await loadOrder(Number(req.params.id), { role: 'shop', id: req.user.id }));
});

shopRouter.post('/orders/:id/reject', requireApproved, async (req, res) => {
  const b = parse(z.object({ reason: zText(200).min(3, 'give a reason') }), req.body);
  await query('SELECT fn_shop_reject($1, $2, $3)', [Number(req.params.id) || 0, req.user.id, b.reason]);
  res.json(await loadOrder(Number(req.params.id), { role: 'shop', id: req.user.id }));
});

shopRouter.post('/orders/:id/ready', requireApproved, async (req, res) => {
  await query('SELECT fn_shop_ready($1, $2)', [Number(req.params.id) || 0, req.user.id]);
  res.json(await loadOrder(Number(req.params.id), { role: 'shop', id: req.user.id }));
});

// ---------------------------------------------------------------------------
// Reports and settlements
// ---------------------------------------------------------------------------
shopRouter.get('/reports', async (req, res) => {
  const { from, to } = dateRange(req.query);
  const [{ s }, { rows: daily }, { rows: top }, bal, { rows: payouts }] = await Promise.all([
    one('SELECT fn_report_summary(NULL, $1, NULL, $2, $3) AS s', [req.user.id, from, to]),
    query('SELECT day, orders, delivered, cancelled, gross_sales, commission, shop_earnings FROM fn_report_daily(NULL, $1, NULL, $2, $3)', [req.user.id, from, to]),
    query('SELECT * FROM fn_report_top_products(NULL, $1, $2, $3, 10)', [req.user.id, from, to]),
    one(`SELECT earned_all_time, paid_all_time, balance_due FROM fn_report_shops($1, $2, $3) WHERE shop_id = $4`, [req.user.franchise_id, from, to, req.user.id]),
    query(`SELECT id, amount, method, reference, note, created_at FROM payouts WHERE party_type = 'shop' AND party_id = $1 ORDER BY created_at DESC LIMIT 50`, [req.user.id]),
  ]);
  // Shops see their own side of the money only
  const summary = {
    from, to, orders: s.orders, delivered: s.delivered, cancelled: s.cancelled, rejected: s.rejected, in_progress: s.in_progress,
    items_total: s.items_total, commission: s.commission, shop_earnings: s.shop_earnings, avg_delivery_minutes: s.avg_delivery_minutes,
    completion_rate_pct: s.completion_rate_pct,
  };
  res.json({ summary, daily, top_products: top, settlement: bal, payouts });
});

// Daily pooja flowers — monthly subscription (routes in ./subscriptions.js)
mountShopSubs(shopRouter);
