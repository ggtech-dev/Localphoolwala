import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { query } from '../db.js';
import { HttpError } from '../lib/errors.js';

function bearer(req) {
  const h = req.headers.authorization || '';
  return h.startsWith('Bearer ') ? h.slice(7) : null;
}

// ---------------- Customers ----------------
export function signCustomerToken(customerId) {
  return jwt.sign({ sub: String(customerId) }, config.customerJwtSecret, { audience: 'customer', expiresIn: '30d' });
}

function readCustomer(req) {
  const token = bearer(req);
  if (!token) return null;
  try {
    const payload = jwt.verify(token, config.customerJwtSecret, { audience: 'customer' });
    return { id: Number(payload.sub) };
  } catch {
    return null;
  }
}

export function requireCustomer(req, _res, next) {
  const customer = readCustomer(req);
  if (!customer) return next(new HttpError(401, 'Please sign in to continue'));
  req.customer = customer;
  next();
}

export function optionalCustomer(req, _res, next) {
  req.customer = readCustomer(req);
  next();
}

// ---------------- Admins ----------------
// Admin tokens use a different secret AND audience, so a customer token can never pass these checks.
export function signAdminToken(adminId) {
  return jwt.sign({ sub: String(adminId) }, config.adminJwtSecret, { audience: 'admin', expiresIn: '12h' });
}

export function signStreamTicket(adminId) {
  return jwt.sign({ sub: String(adminId) }, config.adminJwtSecret, { audience: 'admin-stream', expiresIn: '60s' });
}

export function verifyStreamTicket(ticket) {
  try {
    return Number(jwt.verify(ticket, config.adminJwtSecret, { audience: 'admin-stream' }).sub);
  } catch {
    return null;
  }
}

export const ROLE_RANK = { staff: 1, manager: 2, owner: 3 };

/**
 * Require a signed-in, active admin. The admin row is re-read on every request so
 * deactivated admins or role changes take effect immediately.
 * minRole: 'staff' | 'manager' | 'owner'
 */
export function requireAdmin(minRole = 'staff') {
  return async (req, _res, next) => {
    try {
      const token = bearer(req);
      if (!token) throw new HttpError(401, 'Admin sign-in required');
      let payload;
      try {
        payload = jwt.verify(token, config.adminJwtSecret, { audience: 'admin' });
      } catch {
        throw new HttpError(401, 'Your admin session has expired. Please sign in again.');
      }
      const { rows } = await query('SELECT id, email, name, role, is_active FROM admin_users WHERE id = $1', [Number(payload.sub)]);
      const admin = rows[0];
      if (!admin || !admin.is_active) throw new HttpError(401, 'Admin account is not active');
      if (ROLE_RANK[admin.role] < ROLE_RANK[minRole]) throw new HttpError(403, `This action needs the ${minRole} role`);
      req.admin = admin;
      next();
    } catch (err) {
      next(err);
    }
  };
}
