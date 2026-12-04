import { Router } from 'express';
import { z } from 'zod';
import { query } from '../../db.js';
import { parse, notFound, badRequest } from '../../lib/errors.js';
import { requireAdmin } from '../../middleware/auth.js';
import { todayIST } from '../../lib/time.js';

const router = Router();

const money = z.coerce.number().min(0).max(1000000);
const areaSchema = z.object({
  name: z.string().trim().min(2).max(80),
  city: z.string().trim().min(2).max(60),
  pincodes: z.array(z.string().trim().regex(/^\d{6}$/, 'Each pincode must be 6 digits')).min(1, 'Add at least one pincode').max(300),
  delivery_fee: money,
  free_delivery_above: z.union([money, z.literal(''), z.null()]).optional().transform((v) => (v === '' || v === undefined ? null : v)),
  min_order_amount: money.default(0),
  asap_enabled: z.boolean().default(true),
  asap_eta_minutes: z.coerce.number().int().min(10).max(600).default(90),
  asap_fee: money.default(0),
  is_active: z.boolean().default(true),
});

router.get('/delivery/areas', requireAdmin('staff'), async (_req, res) => {
  const { rows } = await query('SELECT * FROM delivery_areas ORDER BY city, name');
  res.json(rows);
});

async function saveArea(id, b) {
  const vals = [b.name, b.city, [...new Set(b.pincodes)], b.delivery_fee, b.free_delivery_above, b.min_order_amount, b.asap_enabled, b.asap_eta_minutes, b.asap_fee, b.is_active];
  if (id) {
    const { rows } = await query(
      `UPDATE delivery_areas SET name = $2, city = $3, pincodes = $4, delivery_fee = $5, free_delivery_above = $6, min_order_amount = $7,
              asap_enabled = $8, asap_eta_minutes = $9, asap_fee = $10, is_active = $11 WHERE id = $1 RETURNING *`,
      [id, ...vals],
    );
    if (!rows[0]) throw notFound('Area not found');
    return rows[0];
  }
  const { rows } = await query(
    `INSERT INTO delivery_areas (name, city, pincodes, delivery_fee, free_delivery_above, min_order_amount, asap_enabled, asap_eta_minutes, asap_fee, is_active)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING *`,
    vals,
  );
  return rows[0];
}

router.post('/delivery/areas', requireAdmin('manager'), async (req, res) => res.status(201).json(await saveArea(null, parse(areaSchema, req.body))));
router.put('/delivery/areas/:id', requireAdmin('manager'), async (req, res) => res.json(await saveArea(Number(req.params.id), parse(areaSchema, req.body))));
router.delete('/delivery/areas/:id', requireAdmin('manager'), async (req, res) => {
  // Keep history: deactivate instead of deleting if orders reference it
  const used = await query('SELECT 1 FROM orders WHERE area_id = $1 LIMIT 1', [Number(req.params.id)]);
  if (used.rows.length) await query('UPDATE delivery_areas SET is_active = FALSE WHERE id = $1', [Number(req.params.id)]);
  else await query('DELETE FROM delivery_areas WHERE id = $1', [Number(req.params.id)]);
  res.json({ ok: true, deactivated: used.rows.length > 0 });
});

const time = z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/, 'Use HH:MM');
const slotSchema = z.object({
  label: z.string().trim().min(2).max(60),
  start_time: time,
  end_time: time,
  capacity: z.coerce.number().int().min(0).max(10000),
  cutoff_minutes: z.coerce.number().int().min(0).max(2880),
  area_ids: z.array(z.coerce.number().int().positive()).max(100).optional().nullable(),
  is_active: z.boolean().default(true),
  sort_order: z.coerce.number().int().default(0),
}).refine((s) => s.end_time > s.start_time, { message: 'End time must be after start time', path: ['end_time'] });

router.get('/delivery/slots', requireAdmin('staff'), async (req, res) => {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(req.query.date || '') ? req.query.date : todayIST();
  const { rows } = await query('SELECT s.*, fn_slot_booked_count(s.id, $1::date) AS booked FROM delivery_slots s ORDER BY sort_order, start_time', [date]);
  res.json({ date, slots: rows });
});

async function saveSlot(id, b) {
  const vals = [b.label, b.start_time, b.end_time, b.capacity, b.cutoff_minutes, b.area_ids?.length ? b.area_ids : null, b.is_active, b.sort_order];
  if (id) {
    const { rows } = await query(
      `UPDATE delivery_slots SET label = $2, start_time = $3, end_time = $4, capacity = $5, cutoff_minutes = $6, area_ids = $7, is_active = $8, sort_order = $9
        WHERE id = $1 RETURNING *`,
      [id, ...vals],
    );
    if (!rows[0]) throw notFound('Slot not found');
    return rows[0];
  }
  const { rows } = await query(
    `INSERT INTO delivery_slots (label, start_time, end_time, capacity, cutoff_minutes, area_ids, is_active, sort_order)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
    vals,
  );
  return rows[0];
}

router.post('/delivery/slots', requireAdmin('manager'), async (req, res) => res.status(201).json(await saveSlot(null, parse(slotSchema, req.body))));
router.put('/delivery/slots/:id', requireAdmin('manager'), async (req, res) => res.json(await saveSlot(Number(req.params.id), parse(slotSchema, req.body))));
router.delete('/delivery/slots/:id', requireAdmin('manager'), async (req, res) => {
  const used = await query('SELECT 1 FROM orders WHERE slot_id = $1 LIMIT 1', [Number(req.params.id)]);
  if (used.rows.length) await query('UPDATE delivery_slots SET is_active = FALSE WHERE id = $1', [Number(req.params.id)]);
  else await query('DELETE FROM delivery_slots WHERE id = $1', [Number(req.params.id)]);
  res.json({ ok: true, deactivated: used.rows.length > 0 });
});

router.get('/delivery/closed-dates', requireAdmin('staff'), async (_req, res) => {
  const { rows } = await query('SELECT * FROM delivery_closed_dates WHERE closed_date >= $1 ORDER BY closed_date', [todayIST()]);
  res.json(rows);
});

router.post('/delivery/closed-dates', requireAdmin('manager'), async (req, res) => {
  const b = parse(z.object({ closed_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), reason: z.string().trim().max(120).optional() }), req.body);
  if (b.closed_date < todayIST()) throw badRequest('Choose today or a future date');
  await query(
    'INSERT INTO delivery_closed_dates (closed_date, reason) VALUES ($1, $2) ON CONFLICT (closed_date) DO UPDATE SET reason = EXCLUDED.reason',
    [b.closed_date, b.reason || null],
  );
  res.status(201).json({ ok: true });
});

router.delete('/delivery/closed-dates/:date', requireAdmin('manager'), async (req, res) => {
  await query('DELETE FROM delivery_closed_dates WHERE closed_date = $1', [req.params.date]);
  res.json({ ok: true });
});

export default router;
