import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { query } from '../db.js';
import { HttpError } from '../lib/errors.js';

function bearer(req) {
  const h = req.headers.authorization || '';
  return h.startsWith('Bearer ') ? h.slice(7) : null;
}

// ---------------- Customers ----------------
// `v` is the account's token_version: changing the password bumps it, so older sessions stop working.
export function signCustomerToken(customerId, tokenVersion = 0) {
  return jwt.sign({ sub: String(customerId), v: tokenVersion }, config.customerJwtSecret, { audience: 'customer', expiresIn: '30d' });
}

async function readCustomer(req) {
  const token = bearer(req);
  if (!token) return null;
  let payload;
  try {
    payload = jwt.verify(token, config.customerJwtSecret, { audience: 'customer' });
  } catch {
    return null;
  }
  const { rows } = await query('SELECT id, token_version FROM customers WHERE id = $1', [Number(payload.sub)]);
  if (!rows[0] || rows[0].token_version !== Number(payload.v ?? -1)) return null;
  return { id: rows[0].id };
}

export async function requireCustomer(req, _res, next) {
  try {
    const customer = await readCustomer(req);
    if (!customer) return next(new HttpError(401, 'Please sign in to continue'));
    req.customer = customer;
    next();
  } catch (err) {
    next(err);
  }
}

export async function optionalCustomer(req, _res, next) {
  try {
    req.customer = await readCustomer(req);
    next();
  } catch (err) {
    next(err);
  }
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
