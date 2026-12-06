import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../../db.js';
import { parse, notFound, badRequest, conflict } from '../../lib/errors.js';
import { requireAdmin } from '../../middleware/auth.js';
import { imageUpload, saveImage, deleteUpload } from '../../lib/uploads.js';
import { todayIST, isValidDateStr } from '../../lib/time.js';
import { PRODUCT_SELECT, computeAvailability, isFruitsEnabled } from '../../services/catalog.js';

const router = Router();

export const UNITS = ['piece', 'stem', 'bunch', 'garland', 'string', 'set', 'basket', 'kg', 'box', 'dozen', 'pack', 'tray', 'metre'];

export function slugify(s) {
  return String(s).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 70) || 'item';
}

async function uniqueSlug(runner, table, base, excludeId = null) {
  let slug = slugify(base);
  for (let i = 2; ; i++) {
    const { rows } = await runner.query(`SELECT id FROM ${table} WHERE slug = $1 AND ($2::int IS NULL OR id <> $2)`, [slug, excludeId]);
    if (!rows.length) return slug;
    slug = `${slugify(base)}-${i}`;
  }
}

const money = z.coerce.number().min(0).max(10000000);
const optionalMoney = z.union([money, z.literal(''), z.null()]).optional().transform((v) => (v === '' || v === undefined ? null : v));
const tagList = z.array(z.string().trim().toLowerCase().min(1).max(40)).max(30).default([]);

const productSchema = z.object({
  department: z.enum(['flowers', 'fruits']),
  name: z.string().trim().min(2, 'Name is required').max(120),
  name_te: z.string().trim().max(120).optional().nullable(),
  slug: z.string().trim().max(80).optional().nullable(),
  short_description: z.string().trim().max(200).optional().nullable(),
  description: z.string().trim().max(4000).optional().nullable(),
  contents: z.string().trim().max(2000).optional().nullable(),
  unit: z.enum(UNITS),
  unit_label: z.string().trim().max(80).optional().nullable(),
  price: money,
  compare_at_price: optionalMoney,
  min_qty: z.coerce.number().positive().max(1000).default(1),
  qty_step: z.coerce.number().positive().max(1000).default(1),
  max_qty: z.coerce.number().positive().max(10000).default(50),
  is_active: z.boolean().default(true),
  is_available: z.boolean().default(true),
  is_featured: z.boolean().default(false),
  is_customizable: z.boolean().default(false),
  is_combo: z.boolean().default(false),
  includes_fruits: z.boolean().default(false),
  track_stock: z.boolean().default(true),
  default_daily_stock: optionalMoney,
  low_stock_threshold: z.coerce.number().min(0).max(100000).default(5),
  occasion_tags: tagList,
  colors: tagList,
  available_months: z.array(z.coerce.number().int().min(1).max(12)).max(12).optional().nullable(),
  lead_time_hours: z.coerce.number().int().min(0).max(720).default(0),
  delivery_note: z.string().trim().max(300).optional().nullable(),
  attributes: z.record(z.string(), z.string().max(100)).optional().default({}),
  sort_order: z.coerce.number().int().default(0),
  category_ids: z.array(z.coerce.number().int().positive()).max(30).default([]),
  options: z
    .array(z.object({
      group_name: z.string().trim().min(1).max(40),
      name: z.string().trim().min(1).max(80),
      price_delta: z.coerce.number().min(-1000000).max(1000000).default(0),
      is_default: z.boolean().default(false),
    }))
    .max(40)
    .default([]),
  combo_items: z
    .array(z.object({
      item_name: z.string().trim().min(1).max(80),
      quantity_label: z.string().trim().max(40).optional().nullable(),
      value: money.default(0),
    }))
    .max(30)
    .default([]),
  substitute_ids: z.array(z.coerce.number().int().positive()).max(20).default([]),
}).refine((p) => p.min_qty <= p.max_qty, { message: 'Minimum quantity must not exceed maximum', path: ['min_qty'] });

// ===================== Products =====================
router.get('/products', requireAdmin('staff'), async (req, res) => {
  const department = req.query.department === 'fruits' ? 'fruits' : 'flowers';
  const date = isValidDateStr(req.query.date) ? req.query.date : todayIST();
  const params = [date, department];
  let extra = '';
  if (req.query.q) {
    params.push(`%${req.query.q}%`);
    extra += ` AND (p.name ILIKE $${params.length} OR p.slug ILIKE $${params.length})`;
  }
  if (req.query.category_id) {
    params.push(Number(req.query.category_id));
    extra += ` AND p.id IN (SELECT product_id FROM product_categories WHERE category_id = $${params.length})`;
  }
  const { rows } = await query(
    `${PRODUCT_SELECT.replace('SELECT p.id,', `SELECT (SELECT array_agg(category_id) FROM product_categories WHERE product_id = p.id) AS category_ids, p.id,`)}
      WHERE p.department = $2 AND p.deleted_at IS NULL ${extra}
      ORDER BY p.sort_order, p.name`,
    params,
  );
  const fruitsEnabled = await isFruitsEnabled();
  res.json(rows.map((r) => ({ ...r, availability: computeAvailability({ ...r, department_enabled: true }, date, fruitsEnabled) })));
});

router.get('/products/:id', requireAdmin('staff'), async (req, res) => {
  const id = Number(req.params.id);
  const { rows } = await query('SELECT * FROM products WHERE id = $1 AND deleted_at IS NULL', [id]);
  if (!rows[0]) throw notFound('Product not found');
  const [images, options, combo, cats, subs] = await Promise.all([
    query('SELECT * FROM product_images WHERE product_id = $1 ORDER BY sort_order, id', [id]),
    query('SELECT group_name, name, price_delta, is_default FROM product_options WHERE product_id = $1 ORDER BY sort_order, id', [id]),
    query('SELECT item_name, quantity_label, value FROM combo_items WHERE product_id = $1 ORDER BY sort_order, id', [id]),
    query('SELECT category_id FROM product_categories WHERE product_id = $1', [id]),
    query('SELECT substitute_id FROM product_substitutes WHERE product_id = $1', [id]),
  ]);
  res.json({
    ...rows[0],
    images: images.rows,
    options: options.rows,
    combo_items: combo.rows,
    category_ids: cats.rows.map((r) => r.category_id),
    substitute_ids: subs.rows.map((r) => r.substitute_id),
  });
});

async function saveProductChildren(c, id, p) {
  // Categories must belong to the same department (flowers and fruits are never mixed)
  if (p.category_ids.length) {
    const { rows } = await c.query('SELECT id FROM categories WHERE id = ANY($1::int[]) AND department = $2', [p.category_ids, p.department]);
    if (rows.length !== new Set(p.category_ids).size) throw badRequest('Choose categories from the same department as the product');
  }
  await c.query('DELETE FROM product_categories WHERE product_id = $1', [id]);
  for (const cid of new Set(p.category_ids)) await c.query('INSERT INTO product_categories (product_id, category_id) VALUES ($1, $2)', [id, cid]);

  await c.query('DELETE FROM product_options WHERE product_id = $1', [id]);
  for (const [i, o] of p.options.entries()) {
    await c.query('INSERT INTO product_options (product_id, group_name, name, price_delta, is_default, sort_order) VALUES ($1, $2, $3, $4, $5, $6)',
      [id, o.group_name, o.name, o.price_delta, o.is_default, i]);
  }
  await c.query('DELETE FROM combo_items WHERE product_id = $1', [id]);
  for (const [i, ci] of p.combo_items.entries()) {
    await c.query('INSERT INTO combo_items (product_id, item_name, quantity_label, value, sort_order) VALUES ($1, $2, $3, $4, $5)',
      [id, ci.item_name, ci.quantity_label || null, ci.value, i]);
  }
  await c.query('DELETE FROM product_substitutes WHERE product_id = $1', [id]);
  for (const sid of new Set(p.substitute_ids.filter((s) => s !== id))) {
    await c.query('INSERT INTO product_substitutes (product_id, substitute_id) SELECT $1, id FROM products WHERE id = $2 AND deleted_at IS NULL', [id, sid]);
  }
}

const PRODUCT_COLUMNS = ['department', 'slug', 'name', 'name_te', 'short_description', 'description', 'contents', 'unit', 'unit_label', 'price',
  'compare_at_price', 'min_qty', 'qty_step', 'max_qty', 'is_active', 'is_available', 'is_featured', 'is_customizable', 'is_combo',
  'includes_fruits', 'track_stock', 'default_daily_stock', 'low_stock_threshold', 'occasion_tags', 'colors', 'available_months',
  'lead_time_hours', 'delivery_note', 'attributes', 'sort_order'];

function productValues(p) {
  return PRODUCT_COLUMNS.map((k) => {
    if (k === 'attributes') return JSON.stringify(p.attributes || {});
    if (k === 'available_months') return p.available_months?.length ? p.available_months : null;
    return p[k] ?? null;
  });
}

router.post('/products', requireAdmin('manager'), async (req, res) => {
  const p = parse(productSchema, req.body);
  const id = await withTransaction(async (c) => {
    p.slug = await uniqueSlug(c, 'products', p.slug || p.name);
    const cols = PRODUCT_COLUMNS.join(', ');
    const ph = PRODUCT_COLUMNS.map((_, i) => `$${i + 1}`).join(', ');
    const { rows } = await c.query(`INSERT INTO products (${cols}) VALUES (${ph}) RETURNING id`, productValues(p));
    await saveProductChildren(c, rows[0].id, p);
    return rows[0].id;
  });
  res.status(201).json({ id });
});

router.put('/products/:id', requireAdmin('manager'), async (req, res) => {
  const id = Number(req.params.id);
  const p = parse(productSchema, req.body);
  await withTransaction(async (c) => {
    const { rows } = await c.query('SELECT department FROM products WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [id]);
    if (!rows[0]) throw notFound('Product not found');
    p.slug = await uniqueSlug(c, 'products', p.slug || p.name, id);
    const sets = PRODUCT_COLUMNS.map((k, i) => `${k} = $${i + 2}`).join(', ');
    await c.query(`UPDATE products SET ${sets} WHERE id = $1`, [id, ...productValues(p)]);
    await saveProductChildren(c, id, p);
  });
  res.json({ id });
});

/** Quick edits from the product list: price, visibility, sold-out, featured */
router.patch('/products/:id', requireAdmin('manager'), async (req, res) => {
  const b = parse(
    z.object({
      price: money.optional(),
      is_active: z.boolean().optional(),
      is_available: z.boolean().optional(),
      is_featured: z.boolean().optional(),
      default_daily_stock: optionalMoney,
    }),
    req.body,
  );
  const entries = Object.entries(b).filter(([k, v]) => v !== undefined && !(k === 'default_daily_stock' && !('default_daily_stock' in req.body)));
  if (!entries.length) throw badRequest('Nothing to update');
  const sets = entries.map(([k], i) => `${k} = $${i + 2}`).join(', ');
  const { rowCount } = await query(`UPDATE products SET ${sets} WHERE id = $1 AND deleted_at IS NULL`, [Number(req.params.id), ...entries.map(([, v]) => v)]);
  if (!rowCount) throw notFound('Product not found');
  res.json({ ok: true });
});

/** Soft delete keeps past orders and reports intact */
router.delete('/products/:id', requireAdmin('manager'), async (req, res) => {
  const id = Number(req.params.id);
  const { rowCount } = await query(
    `UPDATE products SET deleted_at = now(), is_active = FALSE, slug = slug || '-deleted-' || id WHERE id = $1 AND deleted_at IS NULL`,
    [id],
  );
  if (!rowCount) throw notFound('Product not found');
  await query('DELETE FROM collection_products WHERE product_id = $1', [id]);
  await query('DELETE FROM product_substitutes WHERE product_id = $1 OR substitute_id = $1', [id]);
  res.json({ ok: true });
});

// ---- Product photos ----
router.post('/products/:id/images', requireAdmin('manager'), imageUpload.single('image'), async (req, res) => {
  const id = Number(req.params.id);
  const { rows } = await query('SELECT id, name FROM products WHERE id = $1 AND deleted_at IS NULL', [id]);
  if (!rows[0]) throw notFound('Product not found');
  const url = await saveImage(req.file, 'products');
  const makeMain = req.body?.make_main === 'true';
  const { rows: [img] } = await query(
    `INSERT INTO product_images (product_id, url, alt, sort_order)
     VALUES ($1, $2, $3, CASE WHEN $4 THEN (SELECT COALESCE(MIN(sort_order), 0) - 1 FROM product_images WHERE product_id = $1)
                              ELSE (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM product_images WHERE product_id = $1) END)
     RETURNING *`,
    [id, url, String(req.body?.alt || rows[0].name).slice(0, 120), makeMain],
  );
  res.status(201).json(img);
});

router.post('/products/:id/images/:imageId/main', requireAdmin('manager'), async (req, res) => {
  await query(
    `UPDATE product_images SET sort_order = (SELECT COALESCE(MIN(sort_order), 0) - 1 FROM product_images WHERE product_id = $1)
      WHERE id = $2 AND product_id = $1`,
    [Number(req.params.id), Number(req.params.imageId)],
  );
  res.json({ ok: true });
});

router.delete('/products/:id/images/:imageId', requireAdmin('manager'), async (req, res) => {
  const { rows } = await query('DELETE FROM product_images WHERE id = $1 AND product_id = $2 RETURNING url', [Number(req.params.imageId), Number(req.params.id)]);
  if (!rows[0]) throw notFound('Image not found');
  await deleteUpload(rows[0].url);
  res.json({ ok: true });
});

// ===================== Categories =====================
const categorySchema = z.object({
  department: z.enum(['flowers', 'fruits']),
  name: z.string().trim().min(2).max(80),
  name_te: z.string().trim().max(80).optional().nullable(),
  slug: z.string().trim().max(80).optional().nullable(),
  description: z.string().trim().max(500).optional().nullable(),
  icon: z.string().trim().max(8).optional().nullable(),
  is_purpose: z.boolean().default(false),
  is_visible: z.boolean().default(true),
  show_on_home: z.boolean().default(true),
  sort_order: z.coerce.number().int().default(0),
});

router.get('/categories', requireAdmin('staff'), async (req, res) => {
  const params = [];
  let where = '';
  if (req.query.department) {
    params.push(req.query.department === 'fruits' ? 'fruits' : 'flowers');
    where = 'WHERE c.department = $1';
  }
  const { rows } = await query(
    `SELECT c.*, (SELECT COUNT(*) FROM product_categories pc JOIN products p ON p.id = pc.product_id
                   WHERE pc.category_id = c.id AND p.deleted_at IS NULL)::int AS product_count
       FROM categories c ${where} ORDER BY c.department, c.sort_order, c.name`,
    params,
  );
  res.json(rows);
});

router.post('/categories', requireAdmin('manager'), async (req, res) => {
  const b = parse(categorySchema, req.body);
  const slug = await uniqueSlug({ query }, 'categories', b.slug || b.name);
  const { rows } = await query(
    `INSERT INTO categories (department, slug, name, name_te, description, icon, is_purpose, is_visible, sort_order, show_on_home)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING *`,
    [b.department, slug, b.name, b.name_te || null, b.description || null, b.icon || null, b.is_purpose, b.is_visible, b.sort_order, b.show_on_home],
  );
  res.status(201).json(rows[0]);
});

router.put('/categories/:id', requireAdmin('manager'), async (req, res) => {
  const id = Number(req.params.id);
  const b = parse(categorySchema, req.body);
  const { rows: cur } = await query('SELECT department FROM categories WHERE id = $1', [id]);
  if (!cur[0]) throw notFound('Category not found');
  if (cur[0].department !== b.department) {
    const used = await query('SELECT 1 FROM product_categories WHERE category_id = $1 LIMIT 1', [id]);
    if (used.rows.length) throw conflict('Move or remove its products before changing the department');
  }
  const slug = await uniqueSlug({ query }, 'categories', b.slug || b.name, id);
  const { rows } = await query(
    `UPDATE categories SET department = $2, slug = $3, name = $4, name_te = $5, description = $6, icon = $7,
            is_purpose = $8, is_visible = $9, sort_order = $10, show_on_home = $11 WHERE id = $1 RETURNING *`,
    [id, b.department, slug, b.name, b.name_te || null, b.description || null, b.icon || null, b.is_purpose, b.is_visible, b.sort_order, b.show_on_home],
  );
  res.json(rows[0]);
});

router.delete('/categories/:id', requireAdmin('manager'), async (req, res) => {
  // Products stay; only their link to this category is removed
  const { rowCount } = await query('DELETE FROM categories WHERE id = $1', [Number(req.params.id)]);
  if (!rowCount) throw notFound('Category not found');
  res.json({ ok: true });
});

// ===================== Festival collections =====================
const collectionSchema = z.object({
  name: z.string().trim().min(2).max(80),
  name_te: z.string().trim().max(80).optional().nullable(),
  slug: z.string().trim().max(80).optional().nullable(),
  description: z.string().trim().max(500).optional().nullable(),
  starts_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable().or(z.literal('')),
  ends_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable().or(z.literal('')),
  is_active: z.boolean().default(true),
  sort_order: z.coerce.number().int().default(0),
  product_ids: z.array(z.coerce.number().int().positive()).max(100).default([]),
});

router.get('/collections', requireAdmin('staff'), async (_req, res) => {
  const { rows } = await query(
    `SELECT c.*, COALESCE((SELECT array_agg(product_id) FROM collection_products WHERE collection_id = c.id), '{}') AS product_ids
       FROM collections c ORDER BY c.sort_order, c.id`,
  );
  res.json(rows);
});

async function saveCollection(id, b) {
  return withTransaction(async (c) => {
    const slug = await uniqueSlug(c, 'collections', b.slug || b.name, id);
    const vals = [slug, b.name, b.name_te || null, b.description || null, b.starts_on || null, b.ends_on || null, b.is_active, b.sort_order];
    let cid = id;
    if (id) {
      const { rowCount } = await c.query(
        `UPDATE collections SET slug = $2, name = $3, name_te = $4, description = $5, starts_on = $6, ends_on = $7, is_active = $8, sort_order = $9 WHERE id = $1`,
        [id, ...vals],
      );
      if (!rowCount) throw notFound('Collection not found');
    } else {
      const { rows } = await c.query(
        `INSERT INTO collections (slug, name, name_te, description, starts_on, ends_on, is_active, sort_order) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
        vals,
      );
      cid = rows[0].id;
    }
    await c.query('DELETE FROM collection_products WHERE collection_id = $1', [cid]);
    for (const pid of new Set(b.product_ids)) {
      await c.query('INSERT INTO collection_products (collection_id, product_id) SELECT $1, id FROM products WHERE id = $2 AND deleted_at IS NULL', [cid, pid]);
    }
    return cid;
  });
}

router.post('/collections', requireAdmin('manager'), async (req, res) => {
  res.status(201).json({ id: await saveCollection(null, parse(collectionSchema, req.body)) });
});
router.put('/collections/:id', requireAdmin('manager'), async (req, res) => {
  res.json({ id: await saveCollection(Number(req.params.id), parse(collectionSchema, req.body)) });
});
router.delete('/collections/:id', requireAdmin('manager'), async (req, res) => {
  await query('DELETE FROM collections WHERE id = $1', [Number(req.params.id)]);
  res.json({ ok: true });
});

// ===================== Date-based inventory =====================
router.get('/inventory', requireAdmin('staff'), async (req, res) => {
  const department = req.query.department === 'fruits' ? 'fruits' : 'flowers';
  const date = isValidDateStr(req.query.date) ? req.query.date : todayIST();
  const { rows } = await query(
    `SELECT p.id, p.name, p.unit, p.unit_label, p.track_stock, p.default_daily_stock, p.low_stock_threshold, p.is_active, p.is_available,
            i.stock_qty, i.sold_qty, i.is_sold_out, (i.product_id IS NOT NULL) AS has_entry,
            fn_product_remaining(p.id, $2::date) AS remaining,
            (SELECT url FROM product_images WHERE product_id = p.id ORDER BY sort_order, id LIMIT 1) AS image_url
       FROM products p LEFT JOIN inventory i ON i.product_id = p.id AND i.stock_date = $2
      WHERE p.department = $1 AND p.deleted_at IS NULL
      ORDER BY p.sort_order, p.name`,
    [department, date],
  );
  res.json({ date, department, items: rows });
});

router.put('/inventory', requireAdmin('staff'), async (req, res) => {
  const b = parse(
    z.object({
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      items: z.array(z.object({
        product_id: z.coerce.number().int().positive(),
        stock_qty: z.coerce.number().min(0).max(1000000),
        is_sold_out: z.boolean().default(false),
      })).min(1).max(500),
    }),
    req.body,
  );
  await withTransaction(async (c) => {
    for (const it of b.items) {
      const { rows } = await c.query(
        `INSERT INTO inventory (product_id, stock_date, stock_qty, is_sold_out) VALUES ($1, $2, $3, $4)
         ON CONFLICT (product_id, stock_date) DO UPDATE SET stock_qty = EXCLUDED.stock_qty, is_sold_out = EXCLUDED.is_sold_out
         RETURNING sold_qty, stock_qty`,
        [it.product_id, b.date, it.stock_qty, it.is_sold_out],
      );
      if (Number(rows[0].stock_qty) < Number(rows[0].sold_qty)) {
        throw badRequest(`Stock for product #${it.product_id} cannot be less than the ${rows[0].sold_qty} already sold`);
      }
    }
  });
  res.json({ ok: true });
});

/** Copy stock levels from one date to another (e.g. today → tomorrow) */
router.post('/inventory/copy', requireAdmin('staff'), async (req, res) => {
  const b = parse(
    z.object({ from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), department: z.enum(['flowers', 'fruits']) }),
    req.body,
  );
  if (b.from === b.to) throw badRequest('Choose two different dates');
  const { rowCount } = await query(
    `INSERT INTO inventory (product_id, stock_date, stock_qty, is_sold_out)
     SELECT i.product_id, $2, GREATEST(i.stock_qty, COALESCE(t.sold_qty, 0)), FALSE
       FROM inventory i JOIN products p ON p.id = i.product_id AND p.department = $3
       LEFT JOIN inventory t ON t.product_id = i.product_id AND t.stock_date = $2
      WHERE i.stock_date = $1
     ON CONFLICT (product_id, stock_date) DO UPDATE SET stock_qty = GREATEST(EXCLUDED.stock_qty, inventory.sold_qty)`,
    [b.from, b.to, b.department],
  );
  res.json({ ok: true, copied: rowCount });
});

export default router;
