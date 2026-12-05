// Admin → Price requests: pooja price talks with customers, and the ready-made pooja lists
import { Router } from 'express';
import { z } from 'zod';
import { query } from '../../db.js';
import { parse, notFound, badRequest } from '../../lib/errors.js';
import { requireAdmin } from '../../middleware/auth.js';
import {
  listTemplates, loadRequest, expireOld, quoteSchema, shopQuote, shopAcceptCounter, shopDecline,
} from '../../services/priceRequests.js';

const router = Router();
const view = requireAdmin('staff');
const price = requireAdmin('manager');

// Tabs: turn = waiting for the shop · waiting = waiting for the customer · done = agreed · closed = cancelled/declined/expired
const FILTERS = {
  turn: `r.status IN ('new','countered')`,
  waiting: `r.status = 'quoted'`,
  done: `r.status = 'accepted'`,
  closed: `r.status IN ('cancelled','declined','expired')`,
  all: 'TRUE',
};

router.get('/price-requests/count', view, async (_req, res) => {
  await expireOld();
  const { rows } = await query(`SELECT COUNT(*)::int AS n FROM price_requests WHERE status IN ('new','countered')`);
  res.json({ turn: rows[0].n });
});

router.get('/price-requests', view, async (req, res) => {
  const { status = 'turn' } = parse(z.object({ status: z.enum(Object.keys(FILTERS)).optional() }), req.query);
  await expireOld();
  const { rows } = await query(
    `SELECT r.id, r.request_number, r.title, r.pooja_date, r.slot_label, r.status, r.current_amount, r.customer_amount, r.is_final,
            r.counter_count, r.expires_at, r.created_at, r.updated_at, r.seen_by_shop_at, r.address->>'area_name' AS area_name,
            c.name AS customer_name, c.phone AS customer_phone, o.order_number, t.icon,
            jsonb_array_length(r.items) + jsonb_array_length(r.extras) AS item_count
       FROM price_requests r JOIN customers c ON c.id = r.customer_id
       LEFT JOIN orders o ON o.id = r.order_id LEFT JOIN pooja_templates t ON t.id = r.template_id
      WHERE ${FILTERS[status]}
      ORDER BY CASE WHEN r.status IN ('new','countered') THEN 0 ELSE 1 END, r.pooja_date, r.updated_at DESC
      LIMIT 200`,
  );
  const { rows: counts } = await query(
    `SELECT COUNT(*) FILTER (WHERE status IN ('new','countered'))::int AS turn, COUNT(*) FILTER (WHERE status = 'quoted')::int AS waiting,
            COUNT(*) FILTER (WHERE status = 'accepted')::int AS done, COUNT(*) FILTER (WHERE status IN ('cancelled','declined','expired'))::int AS closed,
            COUNT(*)::int AS "all" FROM price_requests`,
  );
  res.json({ requests: rows, counts: counts[0] });
});

router.get('/price-requests/:id', view, async (req, res) => {
  await expireOld();
  const r = await loadRequest({ query }, Number(req.params.id));
  if (!r) throw notFound('Price request not found');
  // Catalogue price and stock left on the pooja day for each item, to help the shop price the list
  const ids = r.items.map((i) => i.product_id);
  const { rows: info } = await query(
    `SELECT p.id, p.price, p.unit, p.track_stock, fn_product_remaining(p.id, $2::date) AS remaining
       FROM products p WHERE p.id = ANY($1)`,
    [ids, r.pooja_date],
  );
  res.json({ ...r, catalogue: Object.fromEntries(info.map((p) => [p.id, p])) });
});

router.post('/price-requests/:id/seen', view, async (req, res) => {
  await query('UPDATE price_requests SET seen_by_shop_at = now() WHERE id = $1', [Number(req.params.id)]);
  res.json({ ok: true });
});

router.post('/price-requests/:id/quote', price, async (req, res) => {
  const b = parse(quoteSchema, req.body);
  res.json(await shopQuote(req.admin.id, Number(req.params.id), b));
});

router.post('/price-requests/:id/accept-counter', price, async (req, res) => {
  res.json(await shopAcceptCounter(req.admin.id, Number(req.params.id)));
});

router.post('/price-requests/:id/decline', price, async (req, res) => {
  const { reason } = parse(z.object({ reason: z.string().trim().min(3, 'Tell the customer why').max(300) }), req.body);
  res.json(await shopDecline(Number(req.params.id), reason));
});

// ---------------- Ready-made pooja lists ----------------
const templateSchema = z.object({
  name: z.string().trim().min(3).max(80),
  name_te: z.string().trim().max(80).optional().nullable().transform((v) => v || null),
  description: z.string().trim().max(500).optional().nullable().transform((v) => v || null),
  icon: z.string().trim().min(1).max(8).default('🪔'),
  category_slug: z.string().trim().max(60).optional().nullable().transform((v) => v || null),
  items: z.array(z.object({ product_id: z.coerce.number().int().positive(), quantity: z.coerce.number().positive().max(1000) })).max(60),
  min_notice_hours: z.coerce.number().int().min(0).max(720).default(24),
  sort_order: z.coerce.number().int().min(-1000).max(1000).default(0),
  is_active: z.boolean().default(true),
});
const slugify = (s) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || `pooja-${Date.now()}`;

router.get('/pooja-lists', view, async (_req, res) => {
  res.json(await listTemplates({ activeOnly: false }));
});

router.post('/pooja-lists', price, async (req, res) => {
  const b = parse(templateSchema, req.body);
  const { rows } = await query(
    `INSERT INTO pooja_templates (slug, name, name_te, description, icon, category_slug, items, min_notice_hours, sort_order, is_active)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING *`,
    [`${slugify(b.name)}-${Date.now().toString(36)}`, b.name, b.name_te, b.description, b.icon, b.category_slug, JSON.stringify(b.items), b.min_notice_hours, b.sort_order, b.is_active],
  );
  res.status(201).json(rows[0]);
});

router.put('/pooja-lists/:id', price, async (req, res) => {
  const b = parse(templateSchema, req.body);
  const { rows } = await query(
    `UPDATE pooja_templates SET name = $2, name_te = $3, description = $4, icon = $5, category_slug = $6, items = $7,
            min_notice_hours = $8, sort_order = $9, is_active = $10 WHERE id = $1 RETURNING *`,
    [Number(req.params.id), b.name, b.name_te, b.description, b.icon, b.category_slug, JSON.stringify(b.items), b.min_notice_hours, b.sort_order, b.is_active],
  );
  if (!rows[0]) throw notFound('Pooja list not found');
  res.json(rows[0]);
});

router.delete('/pooja-lists/:id', price, async (req, res) => {
  const { rows } = await query('SELECT 1 FROM price_requests WHERE template_id = $1 LIMIT 1', [Number(req.params.id)]);
  if (rows.length) throw badRequest('Customers have used this list — switch it off (untick "Show to customers") instead of deleting');
  const { rowCount } = await query('DELETE FROM pooja_templates WHERE id = $1', [Number(req.params.id)]);
  if (!rowCount) throw notFound('Pooja list not found');
  res.json({ ok: true });
});

export default router;
