import { z } from 'zod';
import { query } from '../db.js';
import { badRequest } from './errors.js';

// ---- Common validators ----
export const zPhone = z.string().trim().regex(/^[6-9]\d{9}$/, 'enter a 10-digit Indian mobile number');
export const zPassword = z.string().min(8, 'use at least 8 characters').max(72);
export const zLat = z.coerce.number().min(-90).max(90);
export const zLng = z.coerce.number().min(-180).max(180);
export const zPincode = z.string().trim().regex(/^[1-9]\d{5}$/, 'enter a 6-digit pincode');
export const zMoney = z.coerce.number().min(0).max(1_000_000).multipleOf(0.01);
export const zId = z.coerce.number().int().positive();
export const zText = (max = 200) => z.string().trim().max(max);
export const zOptText = (max = 200) => z.string().trim().max(max).optional().nullable().transform((v) => (v ? v : null));

export const parse = (schema, data) => schema.parse(data ?? {});

/** Today in India as YYYY-MM-DD */
export function todayIST(offsetDays = 0) {
  const d = new Date(Date.now() + 5.5 * 3600 * 1000 + offsetDays * 86400 * 1000);
  return d.toISOString().slice(0, 10);
}

/** ?from=YYYY-MM-DD&to=YYYY-MM-DD, default: last 7 days. Max 366 days. */
export function dateRange(q) {
  const re = /^\d{4}-\d{2}-\d{2}$/;
  const to = re.test(q.to || '') ? q.to : todayIST();
  const from = re.test(q.from || '') ? q.from : todayIST(-6);
  if (from > to) throw badRequest('"From" date must be before "To" date');
  if ((Date.parse(to) - Date.parse(from)) / 86400000 > 366) throw badRequest('Choose at most one year');
  return { from, to };
}

export async function audit({ franchiseId = null, actorType, actorId = null, action, entity, entityId = null, details = {} }) {
  await query(
    `INSERT INTO audit_log (franchise_id, actor_type, actor_id, action, entity, entity_id, details) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [franchiseId, actorType, actorId, action, entity, entityId, details],
  );
}

/** Remove secrets before sending a shop / partner row to a browser */
export function publicProfile(row) {
  if (!row) return row;
  const { password_hash, ...rest } = row;
  return rest;
}
