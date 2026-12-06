// Admin → Reviews: what customers said after delivery (stars, quick tags, comment, suggestion to improve).
import { Router } from 'express';
import { z } from 'zod';
import { query } from '../../db.js';
import { parse, notFound } from '../../lib/errors.js';
import { requireAdmin } from '../../middleware/auth.js';

const router = Router();
const view = requireAdmin('staff');

// Tabs: unseen = not read yet · low = 1–2 stars · suggestions = has a suggestion · all
const FILTERS = {
  unseen: 'rv.seen_at IS NULL',
  low: 'rv.rating <= 2',
  suggestions: `rv.suggestion IS NOT NULL AND rv.suggestion <> ''`,
  all: 'TRUE',
};

router.get('/reviews/count', view, async (_req, res) => {
  const { rows } = await query('SELECT COUNT(*)::int AS n FROM order_reviews WHERE seen_at IS NULL');
  res.json({ unseen: rows[0].n });
});

router.get('/reviews', view, async (req, res) => {
  const filter = FILTERS[req.query.filter] ? String(req.query.filter) : 'all';
  const params = [];
  const where = [FILTERS[filter]];
  const stars = Number(req.query.rating);
  if (stars >= 1 && stars <= 5) {
    params.push(stars);
    where.push(`rv.rating = $${params.length}`);
  }
  const q = String(req.query.q || '').trim();
  if (q) {
    params.push(`%${q}%`);
    where.push(`(c.name ILIKE $${params.length} OR c.phone ILIKE $${params.length} OR o.order_number ILIKE $${params.length}
                 OR rv.comment ILIKE $${params.length} OR rv.suggestion ILIKE $${params.length})`);
  }
  const { rows } = await query(
    `SELECT rv.id, rv.order_id, rv.rating, rv.tags, rv.comment, rv.suggestion, rv.admin_note, rv.seen_at,
            rv.created_at, rv.updated_at, a.name AS seen_by_name,
            o.order_number, o.total, o.delivery_date, o.address->>'contact_name' AS contact_name,
            c.id AS customer_id, c.name AS customer_name, c.phone AS customer_phone,
            (SELECT string_agg(i.product_name, ', ' ORDER BY i.id) FROM order_items i WHERE i.order_id = o.id) AS items
       FROM order_reviews rv
       JOIN orders o ON o.id = rv.order_id
       LEFT JOIN customers c ON c.id = rv.customer_id
       LEFT JOIN admin_users a ON a.id = rv.seen_by
      WHERE ${where.join(' AND ')}
      ORDER BY rv.created_at DESC LIMIT 300`,
    params,
  );
  const { rows: [summary] } = await query(
    `SELECT COUNT(*)::int AS total, ROUND(AVG(rating)::numeric, 1) AS average,
            COUNT(*) FILTER (WHERE seen_at IS NULL)::int AS unseen,
            COUNT(*) FILTER (WHERE rating <= 2)::int AS low,
            COUNT(*) FILTER (WHERE suggestion IS NOT NULL AND suggestion <> '')::int AS suggestions,
            COUNT(*) FILTER (WHERE rating = 5)::int AS s5, COUNT(*) FILTER (WHERE rating = 4)::int AS s4,
            COUNT(*) FILTER (WHERE rating = 3)::int AS s3, COUNT(*) FILTER (WHERE rating = 2)::int AS s2,
            COUNT(*) FILTER (WHERE rating = 1)::int AS s1,
            (SELECT COUNT(*)::int FROM orders WHERE status = 'delivered') AS delivered_orders
       FROM order_reviews`,
  );
  const { rows: tags } = await query(
    `SELECT t AS tag, COUNT(*)::int AS n FROM order_reviews, unnest(tags) AS t GROUP BY t ORDER BY n DESC`,
  );
  res.json({ reviews: rows, summary: { ...summary, tags } });
});

router.post('/reviews/seen-all', view, async (req, res) => {
  const { rowCount } = await query('UPDATE order_reviews SET seen_at = now(), seen_by = $1 WHERE seen_at IS NULL', [req.admin.id]);
  res.json({ updated: rowCount });
});

router.post('/reviews/:id/seen', view, async (req, res) => {
  const { rows } = await query(
    'UPDATE order_reviews SET seen_at = COALESCE(seen_at, now()), seen_by = COALESCE(seen_by, $2) WHERE id = $1 RETURNING id, seen_at',
    [Number(req.params.id), req.admin.id],
  );
  if (!rows[0]) throw notFound('Review not found');
  res.json(rows[0]);
});

router.put('/reviews/:id/note', view, async (req, res) => {
  const b = parse(z.object({ admin_note: z.string().trim().max(1000) }), req.body);
  const { rows } = await query(
    `UPDATE order_reviews SET admin_note = NULLIF($2, ''), seen_at = COALESCE(seen_at, now()), seen_by = COALESCE(seen_by, $3)
      WHERE id = $1 RETURNING id, admin_note`,
    [Number(req.params.id), b.admin_note, req.admin.id],
  );
  if (!rows[0]) throw notFound('Review not found');
  res.json(rows[0]);
});

export default router;
