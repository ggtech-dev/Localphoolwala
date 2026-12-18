import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { query, one, tx } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { notFound, badRequest } from '../lib/errors.js';
import { parse, zId, zText, zOptText, zLat, zLng, zPassword, zPhone, dateRange, todayIST, audit, publicProfile } from '../lib/util.js';
import { loadOrder, ORDER_LIST_SQL } from '../lib/orders.js';
import { loadCollections } from '../lib/collections.js';
import { upload, saveUpload } from '../lib/uploads.js';

import { mountSuperSubs } from './subscriptions.js';

export const superRouter = Router();
superRouter.use(requireAuth('super'));

const act = (req, franchiseId = null) => ({ franchiseId, actorType: 'super', actorId: req.user.id });
const optFid = (q) => (q.franchise_id ? Number(q.franchise_id) || null : null);

superRouter.get('/me', (req, res) => res.json(req.user));

// ---------------------------------------------------------------------------
// Dashboard across all cities
// ---------------------------------------------------------------------------
superRouter.get('/dashboard', async (req, res) => {
  const { from, to } = dateRange({ from: req.query.from || todayIST(-29), to: req.query.to });
  const today = todayIST();
  const [{ t }, { r }, { rows: daily }, { rows: franchises }, counts] = await Promise.all([
    one('SELECT fn_report_summary(NULL, NULL, NULL, $1, $1) AS t', [today]),
    one('SELECT fn_report_summary(NULL, NULL, NULL, $1, $2) AS r', [from, to]),
    query('SELECT * FROM fn_report_daily(NULL, NULL, NULL, $1, $2)', [from, to]),
    query('SELECT * FROM fn_report_franchises($1, $2)', [from, to]),
    one(`SELECT (SELECT count(*) FROM franchises WHERE status = 'active') AS franchises_active,
                (SELECT count(*) FROM shops WHERE status = 'approved') AS shops_approved,
                (SELECT count(*) FROM shops WHERE status = 'pending') AS shops_pending,
                (SELECT count(*) FROM agents WHERE status = 'approved') AS agents_approved,
                (SELECT count(*) FROM agents WHERE status = 'approved' AND is_online) AS agents_online,
                (SELECT count(*) FROM customers) AS customers,
                (SELECT count(*) FROM orders WHERE status IN ('placed','accepted','ready','picked_up')) AS orders_open`),
  ]);
  res.json({ today: t, range: r, daily, franchises, counts });
});

// ---------------------------------------------------------------------------
// City UPI change requests from city managers: approve → riders show the new UPI (and scanner) at the door
// ---------------------------------------------------------------------------
superRouter.post('/upi-requests/:id/review', async (req, res) => {
  const b = parse(z.object({ action: z.enum(['approve', 'reject']), reason: zOptText(300) }), req.body);
  if (b.action === 'reject' && (!b.reason || b.reason.length < 3)) throw badRequest('Write why, so the city manager can fix it');
  const id = Number(req.params.id) || 0;
  const r = await tx(async (c) => {
    const { rows: [u] } = await c.query(`SELECT * FROM franchise_upi_requests WHERE id = $1 AND status = 'pending' FOR UPDATE`, [id]);
    if (!u) throw notFound('This request is no longer waiting');
    await c.query(`UPDATE franchise_upi_requests SET status = $2, reason = $3, reviewed_by = $4, reviewed_at = now() WHERE id = $1`,
      [id, b.action === 'approve' ? 'approved' : 'rejected', b.action === 'reject' ? b.reason : null, req.user.id]);
    if (b.action === 'approve') {
      await c.query(`UPDATE franchises SET upi_id = $2, upi_name = $3, upi_qr_url = $4 WHERE id = $1`, [u.franchise_id, u.upi_id, u.upi_name, u.qr_url]);
    }
    return u;
  });
  await audit({ ...act(req, r.franchise_id), action: b.action === 'approve' ? 'upi_change_approved' : 'upi_change_rejected', entity: 'franchise', entityId: r.franchise_id,
    details: { request_id: id, upi_id: r.upi_id, upi_name: r.upi_name, scanner: !!r.qr_url, reason: b.reason || undefined } });
  res.json({ ok: true });
});

// ---------------------------------------------------------------------------
// Franchises (cities) and their money settings
// ---------------------------------------------------------------------------
const franchiseBody = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z]{2,5}$/, '2–5 capital letters, e.g. SDP'),
  name: zText(80).min(2), district: zText(80).min(2), state: zText(60).default('Telangana'),
  center_lat: zLat, center_lng: zLng,
  service_radius_km: z.coerce.number().positive().max(100),
  shop_radius_km: z.coerce.number().positive().max(50),
  agent_radius_km: z.coerce.number().positive().max(50),
  delivery_fee: z.coerce.number().min(0).max(1000).multipleOf(0.01),
  agent_payout: z.coerce.number().min(0).max(1000).multipleOf(0.01),
  commission_pct: z.coerce.number().min(0).max(100).multipleOf(0.01),
  franchise_share_pct: z.coerce.number().min(0).max(100).multipleOf(0.01),
  min_order_amount: z.coerce.number().min(0).max(100000).multipleOf(0.01),
  delivery_fee_to: z.enum(['franchise', 'shared']).default('shared'),
  // delivery charge by flowers total: [{ up_to: 250, fee: 29 }, …, { up_to: null, fee: 69 }]; empty = flat delivery_fee
  delivery_fee_slabs: z.array(z.object({
    up_to: z.coerce.number().positive().max(1000000).multipleOf(0.01).nullable(),
    fee: z.coerce.number().min(0).max(1000).multipleOf(0.01),
  })).max(10).default([]).superRefine((slabs, ctx) => {
    if (!slabs.length) return;
    slabs.forEach((sl, i) => {
      const last = i === slabs.length - 1;
      if (last && sl.up_to !== null) ctx.addIssue({ code: 'custom', message: 'the last slab must be "above" (no upper limit)' });
      if (!last && sl.up_to === null) ctx.addIssue({ code: 'custom', message: 'only the last slab can be "above"' });
      if (!last && i > 0 && sl.up_to <= slabs[i - 1].up_to) ctx.addIssue({ code: 'custom', message: 'slab limits must go up: ₹250, ₹500, ₹1000 …' });
    });
  }),
  upi_id: z.string().trim().regex(/^[A-Za-z0-9._-]{2,64}@[A-Za-z0-9.-]{2,64}$/, 'enter a UPI ID like name@bank').optional().nullable().or(z.literal('')),
  upi_name: zOptText(80),
  owner_name: zOptText(80), owner_phone: z.string().trim().regex(/^[6-9]\d{9}$/, 'enter a 10-digit mobile number').optional().or(z.literal('')),
  agreement_start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal('')),
  status: z.enum(['active', 'paused']).default('active'),
});

superRouter.get('/franchises', async (req, res) => {
  const { from, to } = dateRange({ from: req.query.from || todayIST(-29), to: req.query.to });
  const { rows } = await query(
    `SELECT f.*, r.shops_approved, r.shops_pending, r.agents_approved, r.agents_online, r.orders, r.delivered, r.gross_sales, r.platform_income,
            r.franchise_earnings, r.hq_earnings, (SELECT count(*) FROM admins a WHERE a.franchise_id = f.id AND a.is_active) AS admins
            , (SELECT row_to_json(q) FROM (SELECT u.id, u.upi_id, u.upi_name, u.qr_url, u.note, u.requested_at, a.name AS requested_by_name
                 FROM franchise_upi_requests u LEFT JOIN admins a ON a.id = u.requested_by
                WHERE u.franchise_id = f.id AND u.status = 'pending') q) AS upi_request
       FROM franchises f JOIN fn_report_franchises($1, $2) r ON r.franchise_id = f.id ORDER BY f.name`, [from, to]);
  res.json(rows);
});

superRouter.get('/franchises/:id', async (req, res) => {
  const f = await one('SELECT * FROM franchises WHERE id = $1', [Number(req.params.id) || 0]);
  if (!f) throw notFound('Franchise not found');
  const { rows: history } = await query(
    `SELECT h.*, s.name AS changed_by_name FROM franchise_fee_history h LEFT JOIN super_admins s ON s.id = h.changed_by
      WHERE h.franchise_id = $1 ORDER BY h.changed_at DESC LIMIT 100`, [f.id]);
  const { rows: admins } = await query('SELECT id, email, name, phone, role, is_active, last_login_at, created_at FROM admins WHERE franchise_id = $1 ORDER BY name', [f.id]);
  res.json({ ...f, fee_history: history, admins });
});

superRouter.post('/franchises', async (req, res) => {
  const b = parse(franchiseBody, req.body);
  const row = await one(
    `INSERT INTO franchises (code, name, district, state, center_lat, center_lng, service_radius_km, shop_radius_km, agent_radius_km,
                             delivery_fee, agent_payout, commission_pct, franchise_share_pct, min_order_amount, owner_name, owner_phone, agreement_start, status,
                             delivery_fee_to, upi_id, upi_name, delivery_fee_slabs)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22) RETURNING *`,
    [b.code, b.name, b.district, b.state, b.center_lat, b.center_lng, b.service_radius_km, b.shop_radius_km, b.agent_radius_km,
     b.delivery_fee, b.agent_payout, b.commission_pct, b.franchise_share_pct, b.min_order_amount, b.owner_name, b.owner_phone || null, b.agreement_start || null, b.status,
     b.delivery_fee_to, b.upi_id || null, b.upi_name || null, JSON.stringify(b.delivery_fee_slabs)],
  );
  await audit({ ...act(req, row.id), action: 'created', entity: 'franchise', entityId: row.id, details: b });
  res.status(201).json(row);
});

superRouter.put('/franchises/:id', async (req, res) => {
  const b = parse(franchiseBody, req.body);
  const id = Number(req.params.id) || 0;
  const row = await tx(async (c) => {
    // tells the fee-history trigger who made the change
    await c.query(`SELECT set_config('phoolwala.actor_super_id', $1, true)`, [String(req.user.id)]);
    const { rows: [r] } = await c.query(
      `UPDATE franchises SET code=$2, name=$3, district=$4, state=$5, center_lat=$6, center_lng=$7, service_radius_km=$8, shop_radius_km=$9, agent_radius_km=$10,
              delivery_fee=$11, agent_payout=$12, commission_pct=$13, franchise_share_pct=$14, min_order_amount=$15, owner_name=$16, owner_phone=$17,
              agreement_start=$18, status=$19, delivery_fee_to=$20, upi_id=$21, upi_name=$22, delivery_fee_slabs=$23,
              upi_qr_url = CASE WHEN upi_id IS NOT DISTINCT FROM $21 THEN upi_qr_url END
        WHERE id = $1 RETURNING *`,
      [id, b.code, b.name, b.district, b.state, b.center_lat, b.center_lng, b.service_radius_km, b.shop_radius_km, b.agent_radius_km,
       b.delivery_fee, b.agent_payout, b.commission_pct, b.franchise_share_pct, b.min_order_amount, b.owner_name, b.owner_phone || null, b.agreement_start || null, b.status,
       b.delivery_fee_to, b.upi_id || null, b.upi_name || null, JSON.stringify(b.delivery_fee_slabs)],
    );
    return r;
  });
  if (!row) throw notFound('Franchise not found');
  await audit({ ...act(req, id), action: 'updated', entity: 'franchise', entityId: id, details: b });
  res.json(row);
});

// ---------------------------------------------------------------------------
// Franchise admin accounts
// ---------------------------------------------------------------------------
superRouter.get('/admins', async (req, res) => {
  const { rows } = await query(
    `SELECT a.id, a.franchise_id, f.name AS franchise_name, a.email, a.name, a.phone, a.role, a.is_active, a.last_login_at, a.created_at
       FROM admins a JOIN franchises f ON f.id = a.franchise_id WHERE ($1::int IS NULL OR a.franchise_id = $1) ORDER BY f.name, a.name`, [optFid(req.query)]);
  res.json(rows);
});

superRouter.post('/admins', async (req, res) => {
  const b = parse(z.object({
    franchise_id: zId, email: z.string().trim().toLowerCase().email(), name: zText(80).min(2),
    phone: zPhone.optional().or(z.literal('')), role: z.enum(['manager', 'staff']), password: zPassword,
  }), req.body);
  if (!(await one('SELECT 1 FROM franchises WHERE id = $1', [b.franchise_id]))) throw badRequest('Choose a franchise');
  const row = await one(
    `INSERT INTO admins (franchise_id, email, name, phone, role, password_hash, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7)
     RETURNING id, franchise_id, email, name, phone, role, is_active, created_at`,
    [b.franchise_id, b.email, b.name, b.phone || null, b.role, await bcrypt.hash(b.password, 10), req.user.id]);
  await audit({ ...act(req, b.franchise_id), action: 'created', entity: 'admin', entityId: row.id, details: { email: b.email, role: b.role } });
  res.status(201).json(row);
});

superRouter.put('/admins/:id', async (req, res) => {
  const b = parse(z.object({ name: zText(80).min(2), phone: zPhone.optional().or(z.literal('')), role: z.enum(['manager', 'staff']), is_active: z.boolean() }), req.body);
  const row = await one(
    `UPDATE admins SET name=$2, phone=$3, role=$4, is_active=$5 WHERE id = $1 RETURNING id, franchise_id, email, name, phone, role, is_active`,
    [Number(req.params.id) || 0, b.name, b.phone || null, b.role, b.is_active]);
  if (!row) throw notFound('Admin not found');
  await audit({ ...act(req, row.franchise_id), action: 'updated', entity: 'admin', entityId: row.id, details: b });
  res.json(row);
});

superRouter.post('/admins/:id/reset-password', async (req, res) => {
  const b = parse(z.object({ password: zPassword }), req.body);
  const row = await one('UPDATE admins SET password_hash = $2 WHERE id = $1 RETURNING id, franchise_id', [Number(req.params.id) || 0, await bcrypt.hash(b.password, 10)]);
  if (!row) throw notFound('Admin not found');
  await audit({ ...act(req, row.franchise_id), action: 'reset_password', entity: 'admin', entityId: row.id });
  res.json({ ok: true });
});

// ---------------------------------------------------------------------------
// Master catalogue
// ---------------------------------------------------------------------------
superRouter.get('/catalog', async (_req, res) => {
  const { rows: categories } = await query(
    `SELECT c.*, (SELECT count(*) FROM product_categories pc WHERE pc.category_id = c.id) AS product_count FROM categories c ORDER BY c.sort_order, c.id`);
  const { rows: products } = await query(
    `SELECT p.*, (SELECT array_agg(pc.category_id) FROM product_categories pc WHERE pc.product_id = p.id) AS category_ids,
            (SELECT count(*) FROM shop_products sp WHERE sp.product_id = p.id) AS shops_listing,
            (SELECT round(avg(sp.price), 2) FROM shop_products sp WHERE sp.product_id = p.id) AS avg_shop_price
       FROM products p ORDER BY p.sort_order, p.id`);
  res.json({ categories, products });
});

const categoryBody = z.object({
  slug: z.string().trim().toLowerCase().regex(/^[a-z0-9-]{2,60}$/, 'use lowercase letters, numbers and dashes'),
  name: zText(80).min(2), name_te: zOptText(80), description: zOptText(300), icon: zOptText(8),
  sort_order: z.coerce.number().int().min(0).max(9999).default(0), is_visible: z.boolean().default(true),
  department: z.enum(['flowers', 'fruits', 'pooja']).default('flowers'),
});

superRouter.post('/categories', async (req, res) => {
  const b = parse(categoryBody, req.body);
  const row = await one(`INSERT INTO categories (slug, name, name_te, description, icon, sort_order, is_visible, department) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
    [b.slug, b.name, b.name_te, b.description, b.icon, b.sort_order, b.is_visible, b.department]);
  res.status(201).json(row);
});

superRouter.put('/categories/:id', async (req, res) => {
  const b = parse(categoryBody, req.body);
  const id = Number(req.params.id) || 0;
  const other = await one(`SELECT count(*)::int AS n FROM product_categories pc JOIN products p ON p.id = pc.product_id WHERE pc.category_id = $1 AND p.department <> $2`, [id, b.department]);
  if (other.n) throw badRequest(`This category has ${other.n} item(s) of the other kind. Move them first, then change the kind (flowers / fruits / pooja).`);
  const row = await one(`UPDATE categories SET slug=$2, name=$3, name_te=$4, description=$5, icon=$6, sort_order=$7, is_visible=$8, department=$9 WHERE id = $1 RETURNING *`,
    [id, b.slug, b.name, b.name_te, b.description, b.icon, b.sort_order, b.is_visible, b.department]);
  if (!row) throw notFound('Category not found');
  res.json(row);
});

const productBody = z.object({
  slug: z.string().trim().toLowerCase().regex(/^[a-z0-9-]{2,80}$/, 'use lowercase letters, numbers and dashes'),
  name: zText(100).min(2), name_te: zOptText(100), description: zOptText(500),
  department: z.enum(['flowers', 'fruits', 'pooja']).default('flowers'),
  sell_unit: z.enum(['piece', 'bunch', 'garland', 'string', 'set', 'pack', 'basket', 'box', 'weight', 'dozen', 'tray']),
  unit_label: zText(60).min(1, 'say what one unit is, e.g. "12 stems" or "50 g"'),
  unit_grams: z.coerce.number().int().positive().max(10000).optional().nullable(),
  suggested_price: z.coerce.number().min(0).max(100000).optional().nullable(),
  mrp: z.coerce.number().positive().max(100000).optional().nullable(),   // highest price a shop may ask (pooja items)
  max_qty: z.coerce.number().int().min(1).max(500).default(50),
  sort_order: z.coerce.number().int().min(0).max(9999).default(0),
  is_active: z.boolean().default(true),
  category_ids: z.array(zId).min(1, 'choose at least one category'),
});

async function saveProduct(c, id, b) {
  if ((b.sell_unit === 'weight') !== Boolean(b.unit_grams)) throw badRequest('Weight items need grams per unit; other items must not have grams');
  if (id) {
    // A flower cannot become a fruit (or back) while shops of the old kind have it on their menu
    const moved = await c.query(`SELECT count(*)::int AS n FROM shop_products sp JOIN shops s ON s.id = sp.shop_id WHERE sp.product_id = $1 AND s.shop_type <> $2`, [id, b.department]);
    if (moved.rows[0].n) throw badRequest(`${moved.rows[0].n} shop(s) of the other kind sell this item. It cannot move to another kind (flowers / fruits / pooja).`);
  }
  const params = [b.slug, b.name, b.name_te, b.description, b.sell_unit, b.unit_label, b.sell_unit === 'weight' ? b.unit_grams : null,
                  b.suggested_price ?? null, b.max_qty, b.sort_order, b.is_active, b.department, b.mrp ?? null];
  if (b.mrp != null && b.suggested_price != null && b.suggested_price > b.mrp) throw badRequest('The suggested price cannot be more than the MRP');
  const { rows: [p] } = id
    ? await c.query(`UPDATE products SET slug=$2, name=$3, name_te=$4, description=$5, sell_unit=$6, unit_label=$7, unit_grams=$8, suggested_price=$9,
                            max_qty=$10, sort_order=$11, is_active=$12, department=$13, mrp=$14, updated_at=now() WHERE id = $1 RETURNING *`, [id, ...params])
    : await c.query(`INSERT INTO products (slug, name, name_te, description, sell_unit, unit_label, unit_grams, suggested_price, max_qty, sort_order, is_active, department, mrp)
                     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING *`, params);
  if (!p) throw notFound('Product not found');
  await c.query('DELETE FROM product_categories WHERE product_id = $1', [p.id]);
  await c.query('INSERT INTO product_categories (product_id, category_id) SELECT $1, unnest($2::int[])', [p.id, b.category_ids]);
  return { ...p, category_ids: b.category_ids };
}

superRouter.post('/products', async (req, res) => {
  const b = parse(productBody, req.body);
  res.status(201).json(await tx((c) => saveProduct(c, null, b)));
});

superRouter.put('/products/:id', async (req, res) => {
  const b = parse(productBody, req.body);
  res.json(await tx((c) => saveProduct(c, Number(req.params.id) || 0, b)));
});

superRouter.post('/products/:id/image', upload.single('file'), async (req, res) => {
  const url = saveUpload(req.file, 'public');
  const row = await one('UPDATE products SET image_url = $2, updated_at = now() WHERE id = $1 RETURNING *', [Number(req.params.id) || 0, url]);
  if (!row) throw notFound('Product not found');
  res.json(row);
});

superRouter.post('/categories/:id/image', upload.single('file'), async (req, res) => {
  const url = saveUpload(req.file, 'public');
  const row = await one('UPDATE categories SET image_url = $2 WHERE id = $1 RETURNING *', [Number(req.params.id) || 0, url]);
  if (!row) throw notFound('Category not found');
  res.json(row);
});

// ---------------------------------------------------------------------------
// Orders, shops and partners in every city (read; cancel orders if needed)
// ---------------------------------------------------------------------------
superRouter.get('/orders', async (req, res) => {
  const { from, to } = dateRange({ from: req.query.from || todayIST(-29), to: req.query.to });
  const params = [from, to, optFid(req.query)];
  let where = `(o.placed_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN $1 AND $2 AND ($3::int IS NULL OR o.franchise_id = $3)`;
  const status = String(req.query.status || 'all');
  if (status === 'open') where += ` AND o.status IN ('placed','accepted','ready','picked_up')`;
  else if (['placed', 'accepted', 'ready', 'picked_up', 'delivered', 'cancelled', 'rejected'].includes(status)) { params.push(status); where += ` AND o.status = $${params.length}`; }
  if (req.query.q) { params.push(`%${String(req.query.q).trim()}%`); where += ` AND (o.order_no ILIKE $${params.length} OR c.name ILIKE $${params.length} OR s.shop_name ILIKE $${params.length})`; }
  const { rows } = await query(`${ORDER_LIST_SQL} WHERE ${where} ORDER BY o.placed_at DESC LIMIT 500`, params);
  res.json(rows);
});

superRouter.get('/orders/:id', async (req, res) => res.json(await loadOrder(Number(req.params.id) || 0, { role: 'super' })));

superRouter.post('/orders/:id/cancel', async (req, res) => {
  const b = parse(z.object({ reason: zText(200).min(3) }), req.body);
  await query('SELECT fn_cancel_order($1, $2, $3, $4)', [Number(req.params.id) || 0, 'super', req.user.id, b.reason]);
  const o = await loadOrder(Number(req.params.id), { role: 'super' });
  await audit({ ...act(req, o.franchise_id), action: 'cancelled', entity: 'order', entityId: o.id, details: { reason: b.reason } });
  res.json(o);
});

superRouter.get('/shops', async (req, res) => {
  const { from, to } = dateRange({ from: req.query.from || todayIST(-29), to: req.query.to });
  const { rows } = await query(
    `SELECT r.*, s.shop_type, s.owner_name, s.phone, s.address_line, s.created_at, f.name AS franchise_name
       FROM fn_report_shops($1, $2, $3) r JOIN shops s ON s.id = r.shop_id JOIN franchises f ON f.id = s.franchise_id ORDER BY f.name, r.items_total DESC`,
    [optFid(req.query), from, to]);
  res.json(rows);
});

superRouter.get('/agents', async (req, res) => {
  const { from, to } = dateRange({ from: req.query.from || todayIST(-29), to: req.query.to });
  const { rows } = await query(
    `SELECT r.*, a.vehicle_type, a.vehicle_number, a.created_at, f.name AS franchise_name
       FROM fn_report_agents($1, $2, $3) r JOIN agents a ON a.id = r.agent_id JOIN franchises f ON f.id = a.franchise_id ORDER BY f.name, r.deliveries DESC`,
    [optFid(req.query), from, to]);
  res.json(rows);
});

// ---------------------------------------------------------------------------
// Reports (all cities, or one)
// ---------------------------------------------------------------------------
superRouter.get('/reports', async (req, res) => {
  const { from, to } = dateRange(req.query);
  const f = optFid(req.query);
  const [{ s }, { rows: daily }, { rows: franchises }, { rows: top }, { rows: shops }, { rows: agents }] = await Promise.all([
    one('SELECT fn_report_summary($1, NULL, NULL, $2, $3) AS s', [f, from, to]),
    query('SELECT * FROM fn_report_daily($1, NULL, NULL, $2, $3)', [f, from, to]),
    query('SELECT * FROM fn_report_franchises($1, $2)', [from, to]),
    query('SELECT * FROM fn_report_top_products($1, NULL, $2, $3, 15)', [f, from, to]),
    query('SELECT * FROM fn_report_shops($1, $2, $3)', [f, from, to]),
    query('SELECT * FROM fn_report_agents($1, $2, $3)', [f, from, to]),
  ]);
  res.json({ summary: s, daily, franchises: f ? franchises.filter((x) => x.franchise_id === f) : franchises, top_products: top, shops, agents });
});

// Cash / UPI collected by riders, all cities or one, by delivery date
superRouter.get('/collections', async (req, res) => {
  const { from, to } = dateRange({ from: req.query.from || todayIST(), to: req.query.to });
  res.json(await loadCollections(optFid(req.query), from, to));
});

// ---------------------------------------------------------------------------
// Platform settings and audit
// ---------------------------------------------------------------------------
superRouter.get('/settings', async (_req, res) => {
  const { rows } = await query('SELECT key, value, description, updated_at FROM platform_settings ORDER BY key');
  res.json(rows);
});

const SETTING_RULES = {
  shop_accept_timeout_minutes: z.coerce.number().int().min(2).max(120),
  agent_offer_seconds: z.coerce.number().int().min(15).max(600),
  agent_offer_batch_size: z.coerce.number().int().min(1).max(20),
  agent_location_fresh_minutes: z.coerce.number().int().min(1).max(120),
  agent_speed_kmph: z.coerce.number().int().min(5).max(80),
  support_phone: z.string().trim().min(6).max(20),
};

superRouter.put('/settings/:key', async (req, res) => {
  const rule = SETTING_RULES[req.params.key];
  if (!rule) throw notFound('Unknown setting');
  const value = parse(z.object({ value: rule }), req.body).value;
  const row = await one('UPDATE platform_settings SET value = $2, updated_at = now() WHERE key = $1 RETURNING key, value, description, updated_at', [req.params.key, JSON.stringify(value)]);
  await audit({ ...act(req), action: 'updated', entity: 'setting', details: { key: req.params.key, value } });
  res.json(row);
});

superRouter.get('/audit', async (req, res) => {
  const { rows } = await query(
    `SELECT l.*, f.name AS franchise_name,
            CASE l.actor_type WHEN 'admin' THEN (SELECT name FROM admins WHERE id = l.actor_id)
                              WHEN 'super' THEN (SELECT name FROM super_admins WHERE id = l.actor_id)
                              WHEN 'shop' THEN (SELECT shop_name FROM shops WHERE id = l.actor_id)
                              WHEN 'agent' THEN (SELECT name FROM agents WHERE id = l.actor_id) END AS actor_name
       FROM audit_log l LEFT JOIN franchises f ON f.id = l.franchise_id
      WHERE ($1::int IS NULL OR l.franchise_id = $1) ORDER BY l.created_at DESC LIMIT 500`, [optFid(req.query)]);
  res.json(rows);
});

superRouter.get('/shops/:id', async (req, res) => {
  const s = await one('SELECT s.*, f.name AS franchise_name FROM shops s JOIN franchises f ON f.id = s.franchise_id WHERE s.id = $1', [Number(req.params.id) || 0]);
  if (!s) throw notFound('Shop not found');
  res.json(publicProfile(s));
});

// Daily pooja flowers — monthly subscription (routes in ./subscriptions.js)
mountSuperSubs(superRouter);
