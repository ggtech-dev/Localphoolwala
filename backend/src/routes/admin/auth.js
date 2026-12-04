import { Router } from 'express';
import bcrypt from 'bcryptjs';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { query } from '../../db.js';
import { parse, HttpError, badRequest } from '../../lib/errors.js';
import { requireAdmin, signAdminToken, signStreamTicket, verifyStreamTicket } from '../../middleware/auth.js';
import { addAdminStream } from '../../lib/events.js';

const router = Router();
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 10);

const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many sign-in attempts. Try again in 15 minutes.' } });

router.post('/auth/login', loginLimiter, async (req, res) => {
  const b = parse(z.object({ email: z.string().trim().toLowerCase().email('Enter your email'), password: z.string().min(1, 'Enter your password') }), req.body);
  const { rows } = await query('SELECT * FROM admin_users WHERE email = $1', [b.email]);
  const admin = rows[0];
  // Compare even when the user is missing so timing does not reveal valid emails
  const ok = await bcrypt.compare(b.password, admin?.password_hash || DUMMY_HASH);
  if (!admin || !ok || !admin.is_active) throw new HttpError(401, 'Email or password is incorrect');
  await query('UPDATE admin_users SET last_login_at = now() WHERE id = $1', [admin.id]);
  res.json({ token: signAdminToken(admin.id), admin: { id: admin.id, email: admin.email, name: admin.name, role: admin.role } });
});

router.get('/auth/me', requireAdmin(), (req, res) => res.json(req.admin));

router.post('/auth/change-password', requireAdmin(), async (req, res) => {
  const b = parse(
    z.object({
      current_password: z.string().min(1),
      new_password: z.string().min(8, 'Use at least 8 characters').max(100),
    }),
    req.body,
  );
  const { rows } = await query('SELECT password_hash FROM admin_users WHERE id = $1', [req.admin.id]);
  if (!(await bcrypt.compare(b.current_password, rows[0].password_hash))) throw badRequest('Current password is incorrect');
  await query('UPDATE admin_users SET password_hash = $2 WHERE id = $1', [req.admin.id, await bcrypt.hash(b.new_password, 12)]);
  res.json({ ok: true });
});

// ---- Live alerts (Server-Sent Events). EventSource cannot send headers, so a 60-second ticket is used. ----
router.get('/stream-ticket', requireAdmin(), (req, res) => res.json({ ticket: signStreamTicket(req.admin.id) }));

router.get('/events', async (req, res) => {
  const adminId = verifyStreamTicket(String(req.query.ticket || ''));
  if (!adminId) throw new HttpError(401, 'Invalid stream ticket');
  const { rows } = await query('SELECT is_active FROM admin_users WHERE id = $1', [adminId]);
  if (!rows[0]?.is_active) throw new HttpError(401, 'Admin account is not active');
  addAdminStream(res);
});

export default router;
