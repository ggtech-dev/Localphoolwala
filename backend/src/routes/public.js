import { Router } from 'express';
import { z } from 'zod';
import { query, one } from '../db.js';
import { notFound } from '../lib/errors.js';
import { parse, zLat, zLng } from '../lib/util.js';

import { mountPublicSubs } from './subscriptions.js';

export const publicRouter = Router();

const point = z.object({ lat: zLat, lng: zLng });

/** Optional ?lat&lng → { lat, lng } or null */
function readPoint(q) {
  const r = point.safeParse(q);
  return r.success ? r.data : null;
}

async function franchiseAt(p) {
  if (!p) return null;
  return one(
    `SELECT id, code, name, district, delivery_fee, delivery_fee_slabs, min_order_amount, shop_radius_km
       FROM franchises WHERE id = fn_franchise_for_point($1, $2)`,
    [p.lat, p.lng],
  );
}

// Shops near a point that are approved (open or closed); $1 lat, $2 lng, $3 franchise id
const NEARBY_SHOPS = `
  SELECT s.id, s.code, s.shop_name, s.shop_type, s.address_line, s.landmark, s.photo_url, s.prep_minutes, s.opens_at, s.closes_at,
         s.lat, s.lng, s.is_open,
         fn_distance_km(s.lat, s.lng, $1, $2) AS distance_km,
         fn_shop_accepting(s.id) AS accepting,
         fn_eta_minutes(s.prep_minutes, fn_distance_km(s.lat, s.lng, $1, $2)) AS eta_minutes,
         CASE WHEN s.rating_count = 0 THEN NULL ELSE round(s.rating_sum::numeric / s.rating_count, 1) END AS rating,
         s.rating_count
    FROM shops s JOIN franchises f ON f.id = s.franchise_id
   WHERE s.franchise_id = $3 AND s.status = 'approved'
     AND fn_distance_km(s.lat, s.lng, $1, $2) <= f.shop_radius_km`;

publicRouter.get('/config', async (_req, res) => {
  const { rows } = await query(`SELECT key, value FROM platform_settings WHERE key IN ('support_phone')`);
  res.json(Object.fromEntries(rows.map((r) => [r.key, r.value])));
});

/** Which city serves this point (null = not serviceable yet) */
publicRouter.get('/locate', async (req, res) => {
  const p = parse(point, req.query);
  const f = await franchiseAt(p);
  const { rows: cities } = await query(`SELECT name, district FROM franchises WHERE status = 'active' ORDER BY name`);
  res.json({ franchise: f, cities });
});

/** Areas of every active city (managed by the city admin): shop sign-up, and the customer's city → area location choice */
publicRouter.get('/areas', async (_req, res) => {
  const { rows } = await query(
    `SELECT f.id, f.name, f.code, f.center_lat::float AS center_lat, f.center_lng::float AS center_lng, f.service_radius_km::float AS service_radius_km,
            COALESCE((SELECT json_agg(json_build_object('id', a.id, 'name', a.name, 'name_te', a.name_te, 'pincode', a.pincode, 'lat', a.lat::float, 'lng', a.lng::float) ORDER BY a.sort_order, a.name)
                        FROM areas a WHERE a.franchise_id = f.id AND a.is_active), '[]') AS areas
       FROM franchises f WHERE f.status = 'active' ORDER BY f.name`,
  );
  res.json({ cities: rows });
});

/** List of active franchises (for shop / partner sign-up) */
publicRouter.get('/franchises', async (_req, res) => {
  const { rows } = await query(`SELECT id, code, name, district, center_lat, center_lng, service_radius_km FROM franchises WHERE status = 'active' ORDER BY name`);
  res.json(rows);
});

/**
 * Home: categories + every catalogue product with "from ₹X at N shops" for this location.
 * Products nobody nearby sells are still returned (available = false) so the catalogue stays browsable.
 */
publicRouter.get('/catalog', async (req, res) => {
  const p = readPoint(req.query);
  const f = await franchiseAt(p);
  const { rows: categories } = await query(
    `SELECT c.id, c.slug, c.name, c.name_te, c.icon, c.image_url, c.description, c.department,
            (SELECT array_agg(pc.product_id) FROM product_categories pc JOIN products pr ON pr.id = pc.product_id AND pr.is_active WHERE pc.category_id = c.id) AS product_ids
       FROM categories c WHERE c.is_visible ORDER BY c.sort_order, c.id`,
  );
  const { rows: products } = await query(
    `WITH near AS (${f ? NEARBY_SHOPS : 'SELECT NULL::int AS id, NULL::boolean AS accepting, NULL::boolean AS is_open WHERE false'}),
          offers AS (
            SELECT sp.product_id, min(sp.price) AS min_price, count(*) AS shop_count
              -- shown unless the shop owner turned the item off or closed the shop (stock and shop hours do not hide items)
              FROM shop_products sp JOIN near ON near.id = sp.shop_id AND near.is_open
             WHERE sp.is_available AND sp.review_status = 'approved'
             GROUP BY sp.product_id)
     SELECT pr.id, pr.slug, pr.name, pr.name_te, pr.department, pr.sell_unit, pr.unit_label, pr.unit_grams, pr.image_url, pr.suggested_price, pr.mrp,
            CASE WHEN pr.department = 'pooja' THEN pr.description END AS description,
            offers.min_price, COALESCE(offers.shop_count, 0) AS shop_count,
            (SELECT array_agg(pc.category_id) FROM product_categories pc WHERE pc.product_id = pr.id) AS category_ids
       FROM products pr LEFT JOIN offers ON offers.product_id = pr.id
      WHERE pr.is_active
      ORDER BY (offers.shop_count IS NULL), pr.sort_order, pr.id`,
    f ? [p.lat, p.lng, f.id] : [],
  );
  res.json({ franchise: f, categories, products });
});

/** "Red Rose" → which shops near me sell it, at what price, how far, how fast */
publicRouter.get('/products/:id', async (req, res) => {
  const p = readPoint(req.query);
  const product = await one(
    `SELECT pr.*, (SELECT json_agg(json_build_object('id', c.id, 'slug', c.slug, 'name', c.name) ORDER BY c.sort_order)
                     FROM product_categories pc JOIN categories c ON c.id = pc.category_id WHERE pc.product_id = pr.id) AS categories
       FROM products pr WHERE pr.id = $1 AND pr.is_active`,
    [Number(req.params.id) || 0],
  );
  if (!product) throw notFound('Product not found');
  const f = await franchiseAt(p);
  let shops = [];
  if (f) {
    ({ rows: shops } = await query(
      `SELECT near.*, sp.price, sp.stock_qty, CASE WHEN sp.photo_warning IS NULL AND sp.photo_status = 'approved' THEN sp.photo_url END AS item_photo_url, CASE WHEN sp.photo_warning IS NULL AND sp.photo_status = 'approved' THEN sp.photo_at END AS item_photo_at, sp.is_available AS in_stock
         FROM (${NEARBY_SHOPS}) near JOIN shop_products sp ON sp.shop_id = near.id AND sp.product_id = $4 AND sp.review_status = 'approved'
        ORDER BY (near.accepting AND sp.is_available) DESC, near.distance_km, sp.price`,
      [p.lat, p.lng, f.id, product.id],
    ));
  }
  res.json({ franchise: f, product, shops });
});

/** Shops near me (?type=flowers|fruits|pooja for one kind of shop) */
publicRouter.get('/shops', async (req, res) => {
  const p = parse(point, req.query);
  const type = ['flowers', 'fruits', 'pooja'].includes(req.query.type) ? req.query.type : null;
  const f = await franchiseAt(p);
  if (!f) return res.json({ franchise: null, shops: [] });
  const { rows } = await query(
    `SELECT near.*, (SELECT count(*) FROM shop_products sp WHERE sp.shop_id = near.id AND sp.is_available AND sp.review_status = 'approved') AS item_count
       FROM (${NEARBY_SHOPS}) near WHERE ($4::text IS NULL OR near.shop_type = $4) ORDER BY near.accepting DESC, near.distance_km`,
    [p.lat, p.lng, f.id, type],
  );
  res.json({ franchise: f, shops: rows });
});

/** One shop and its menu */
publicRouter.get('/shops/:id', async (req, res) => {
  const p = readPoint(req.query);
  const shop = await one(
    `SELECT s.id, s.code, s.shop_name, s.shop_type, s.address_line, s.landmark, s.photo_url, s.prep_minutes, s.opens_at, s.closes_at, s.lat, s.lng, s.franchise_id,
            fn_shop_accepting(s.id) AS accepting,
            CASE WHEN s.rating_count = 0 THEN NULL ELSE round(s.rating_sum::numeric / s.rating_count, 1) END AS rating, s.rating_count,
            ${p ? 'fn_distance_km(s.lat, s.lng, $2, $3)' : 'NULL::numeric'} AS distance_km,
            ${p ? 'fn_eta_minutes(s.prep_minutes, fn_distance_km(s.lat, s.lng, $2, $3))' : 'NULL::int'} AS eta_minutes,
            f.delivery_fee, f.delivery_fee_slabs, f.min_order_amount, f.shop_radius_km
       FROM shops s JOIN franchises f ON f.id = s.franchise_id WHERE s.id = $1 AND s.status = 'approved'`,
    p ? [Number(req.params.id) || 0, p.lat, p.lng] : [Number(req.params.id) || 0],
  );
  if (!shop) throw notFound('Shop not found');
  shop.delivers_here = shop.distance_km == null ? null : Number(shop.distance_km) <= Number(shop.shop_radius_km);
  const { rows: menu } = await query(
    `SELECT pr.id, pr.slug, pr.name, pr.name_te, pr.department, pr.sell_unit, pr.unit_label, pr.unit_grams, pr.max_qty, pr.image_url, pr.mrp,
            CASE WHEN pr.department = 'pooja' THEN pr.description END AS description,
            sp.price, sp.stock_qty, CASE WHEN sp.photo_warning IS NULL AND sp.photo_status = 'approved' THEN sp.photo_url END AS shop_photo_url, CASE WHEN sp.photo_warning IS NULL AND sp.photo_status = 'approved' THEN sp.photo_at END AS shop_photo_at, sp.is_available AS in_stock,
            (SELECT array_agg(pc.category_id) FROM product_categories pc WHERE pc.product_id = pr.id) AS category_ids
       FROM shop_products sp JOIN products pr ON pr.id = sp.product_id AND pr.is_active
      WHERE sp.shop_id = $1 AND sp.review_status = 'approved'
      ORDER BY sp.is_available DESC, pr.sort_order, pr.id`,
    [shop.id],
  );
  res.json({ shop, menu });
});

/** Ready-made pooja lists for "Big pooja? Get your price" (?category=slug to show one page's lists) */
publicRouter.get('/pooja-lists', async (req, res) => {
  const cat = typeof req.query.category === 'string' ? req.query.category : null;
  const [{ rows: lists }, { slots }] = await Promise.all([
    query(
      `SELECT t.id, t.slug, t.name, t.name_te, t.description, t.icon, t.category_slug,
              COALESCE((SELECT jsonb_agg(jsonb_build_object('product_id', p.id, 'quantity', (i->>'quantity')::int, 'name', p.name, 'name_te', p.name_te,
                                                            'unit_label', p.unit_label, 'unit_grams', p.unit_grams, 'image_url', p.image_url) ORDER BY x.ord)
                          FROM jsonb_array_elements(t.items) WITH ORDINALITY AS x(i, ord)
                          JOIN products p ON p.id = (x.i->>'product_id')::int AND p.is_active), '[]') AS items
         FROM pooja_templates t WHERE t.is_active AND ($1::text IS NULL OR t.category_slug = $1) ORDER BY t.sort_order, t.id`, [cat]),
    one('SELECT fn_pr_slots() AS slots'),
  ]);
  res.json({ lists, slots, min_counter_pct: 70, max_counters: 2 });
});

// Daily pooja flowers — monthly subscription (routes in ./subscriptions.js)
mountPublicSubs(publicRouter);
