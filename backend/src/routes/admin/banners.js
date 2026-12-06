// Home page advertisement banners (Admin → Home banners). Managers and the owner can edit them.
import { Router } from 'express';
import { z } from 'zod';
import { query } from '../../db.js';
import { parse, notFound, badRequest } from '../../lib/errors.js';
import { requireAdmin } from '../../middleware/auth.js';
import { imageUpload, saveImage, deleteUpload } from '../../lib/uploads.js';

const router = Router();
const guard = requireAdmin('manager');
export const THEMES = ['saffron', 'maroon', 'night', 'green', 'gold', 'pink'];
const MAX_IMAGES = 4;

const text = (max) => z.string().trim().max(max).optional().nullable().transform((v) => v || null);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable().or(z.literal('').transform(() => null));
const bannerSchema = z.object({
  title: z.string().trim().min(2).max(80),
  title_te: text(80),
  subtitle: text(160),
  subtitle_te: text(160),
  cta_label: z.string().trim().min(2).max(30).default('Shop now'),
  // Only pages of this shop (e.g. /flowers/god-seasonal-flowers) — never outside links
  link_url: z.string().trim().max(200).regex(/^\/[A-Za-z0-9/_\-?=&.]*$/, 'Choose a page of the shop, e.g. /flowers/garlands'),
  theme: z.enum(THEMES).default('saffron'),
  starts_on: date,
  ends_on: date,
  sort_order: z.coerce.number().int().min(-1000).max(1000).default(0),
  is_active: z.boolean().default(true),
}).refine((b) => !b.starts_on || !b.ends_on || b.starts_on <= b.ends_on, { message: 'Show until must be on or after Show from' });

router.get('/banners', guard, async (_req, res) => {
  const { rows } = await query('SELECT * FROM home_banners ORDER BY sort_order, id');
  res.json(rows);
});

router.post('/banners', guard, async (req, res) => {
  const b = parse(bannerSchema, req.body);
  const { rows } = await query(
    `INSERT INTO home_banners (title, title_te, subtitle, subtitle_te, cta_label, link_url, theme, starts_on, ends_on, sort_order, is_active)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING *`,
    [b.title, b.title_te, b.subtitle, b.subtitle_te, b.cta_label, b.link_url, b.theme, b.starts_on, b.ends_on, b.sort_order, b.is_active],
  );
  res.status(201).json(rows[0]);
});

router.put('/banners/:id', guard, async (req, res) => {
  const b = parse(bannerSchema, req.body);
  const { rows } = await query(
    `UPDATE home_banners SET title = $2, title_te = $3, subtitle = $4, subtitle_te = $5, cta_label = $6, link_url = $7, theme = $8,
            starts_on = $9, ends_on = $10, sort_order = $11, is_active = $12
      WHERE id = $1 RETURNING *`,
    [Number(req.params.id), b.title, b.title_te, b.subtitle, b.subtitle_te, b.cta_label, b.link_url, b.theme, b.starts_on, b.ends_on, b.sort_order, b.is_active],
  );
  if (!rows[0]) throw notFound('Banner not found');
  res.json(rows[0]);
});

router.patch('/banners/:id/active', guard, async (req, res) => {
  const b = parse(z.object({ is_active: z.boolean() }), req.body);
  const { rows } = await query('UPDATE home_banners SET is_active = $2 WHERE id = $1 RETURNING *', [Number(req.params.id), b.is_active]);
  if (!rows[0]) throw notFound('Banner not found');
  res.json(rows[0]);
});

router.delete('/banners/:id', guard, async (req, res) => {
  const { rows } = await query('DELETE FROM home_banners WHERE id = $1 RETURNING images, deity_image', [Number(req.params.id)]);
  if (!rows[0]) throw notFound('Banner not found');
  // Remove only photos uploaded for banners (imported product photos and /media pictures stay)
  for (const url of [...rows[0].images, rows[0].deity_image]) if (url?.startsWith('/uploads/banners/')) await deleteUpload(url);
  res.json({ ok: true });
});

/** Upload one photo (JPG/PNG/WEBP, max 5 MB) and add it to the banner */
router.post('/banners/:id/images', guard, imageUpload.single('image'), async (req, res) => {
  const id = Number(req.params.id);
  const { rows } = await query('SELECT images FROM home_banners WHERE id = $1', [id]);
  if (!rows[0]) throw notFound('Banner not found');
  if (rows[0].images.length >= MAX_IMAGES) throw badRequest(`A banner can have up to ${MAX_IMAGES} photos — remove one first`);
  const url = await saveImage(req.file, 'banners');
  const { rows: [b] } = await query(`UPDATE home_banners SET images = images || to_jsonb($2::text) WHERE id = $1 RETURNING *`, [id, url]);
  res.status(201).json(b);
});

/** God picture (tall gold frame): upload a new one, replacing the old */
router.post('/banners/:id/deity', guard, imageUpload.single('image'), async (req, res) => {
  const id = Number(req.params.id);
  const { rows } = await query('SELECT deity_image FROM home_banners WHERE id = $1', [id]);
  if (!rows[0]) throw notFound('Banner not found');
  const url = await saveImage(req.file, 'banners');
  const { rows: [b] } = await query('UPDATE home_banners SET deity_image = $2 WHERE id = $1 RETURNING *', [id, url]);
  if (rows[0].deity_image?.startsWith('/uploads/banners/')) await deleteUpload(rows[0].deity_image);
  res.status(201).json(b);
});

router.delete('/banners/:id/deity', guard, async (req, res) => {
  const id = Number(req.params.id);
  const { rows } = await query('SELECT deity_image FROM home_banners WHERE id = $1', [id]);
  if (!rows[0]) throw notFound('Banner not found');
  const { rows: [b] } = await query('UPDATE home_banners SET deity_image = NULL WHERE id = $1 RETURNING *', [id]);
  if (rows[0].deity_image?.startsWith('/uploads/banners/')) await deleteUpload(rows[0].deity_image);
  res.json(b);
});

/** Remove a photo from the banner, or move it to the front (main photo) */
router.post('/banners/:id/images/:action', guard, async (req, res) => {
  const { url } = parse(z.object({ url: z.string().min(1).max(300) }), req.body);
  const id = Number(req.params.id);
  const { rows } = await query('SELECT images FROM home_banners WHERE id = $1', [id]);
  if (!rows[0]) throw notFound('Banner not found');
  const images = rows[0].images;
  if (!images.includes(url)) throw notFound('Photo not found on this banner');
  let next;
  if (req.params.action === 'remove') next = images.filter((u) => u !== url);
  else if (req.params.action === 'first') next = [url, ...images.filter((u) => u !== url)];
  else throw badRequest('Unknown action');
  const { rows: [b] } = await query('UPDATE home_banners SET images = $2::jsonb WHERE id = $1 RETURNING *', [id, JSON.stringify(next)]);
  if (req.params.action === 'remove' && url.startsWith('/uploads/banners/')) await deleteUpload(url);
  res.json(b);
});

export default router;
