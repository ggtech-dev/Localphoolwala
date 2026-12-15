import { Router } from 'express';
import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { one } from '../db.js';
import { notFound, unauthorized } from '../lib/errors.js';
import { privateFilePath } from '../lib/uploads.js';

/**
 * KYC documents (licence, ID proof, RC …). Only the owner and admins may open them.
 * GET /api/files/:name with "Authorization: Bearer <token>" of an admin, super admin, or the shop / partner who uploaded it.
 */
export const filesRouter = Router();

filesRouter.get('/:name', async (req, res) => {
  const file = privateFilePath(req.params.name);
  if (!file) throw notFound('File not found');
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : null;
  if (!token) throw unauthorized();
  let payload;
  try { payload = jwt.verify(token, config.jwtSecret); } catch { throw unauthorized(); }
  const role = payload.aud;
  const url = `/api/files/${req.params.name}`;
  const id = Number(payload.sub);
  let allowed = false;
  if (role === 'super') allowed = !!(await one('SELECT 1 FROM super_admins WHERE id = $1 AND is_active', [id]));
  else if (role === 'admin') {
    allowed = !!(await one(
      `SELECT 1 FROM admins ad WHERE ad.id = $1 AND ad.is_active AND (
         EXISTS (SELECT 1 FROM shops s WHERE s.franchise_id = ad.franchise_id AND $2 IN (SELECT value FROM jsonb_each_text(s.documents))) OR
         EXISTS (SELECT 1 FROM agents a WHERE a.franchise_id = ad.franchise_id AND $2 IN (SELECT value FROM jsonb_each_text(a.documents))))`,
      [id, url]));
  } else if (role === 'shop') allowed = !!(await one('SELECT 1 FROM shops WHERE id = $1 AND $2 IN (SELECT value FROM jsonb_each_text(documents))', [id, url]));
  else if (role === 'agent') allowed = !!(await one('SELECT 1 FROM agents WHERE id = $1 AND $2 IN (SELECT value FROM jsonb_each_text(documents))', [id, url]));
  if (!allowed) throw notFound('File not found');
  res.setHeader('Cache-Control', 'private, max-age=300');
  res.sendFile(file);
});
