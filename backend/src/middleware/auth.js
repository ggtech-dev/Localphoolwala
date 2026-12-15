import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { one } from '../db.js';
import { unauthorized, forbidden } from '../lib/errors.js';

// One token type per app. The role is the JWT audience, so a shop token can never open the admin API.
const TTL = { customer: '60d', shop: '30d', agent: '30d', admin: '12h', super: '12h' };

export function signToken(role, id, extra = {}) {
  return jwt.sign({ sub: String(id), ...extra }, config.jwtSecret, { audience: role, expiresIn: TTL[role] });
}

function readToken(req, role) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : null;
  if (!token) throw unauthorized();
  try {
    return jwt.verify(token, config.jwtSecret, { audience: role });
  } catch {
    throw unauthorized('Your session has ended. Please sign in again.');
  }
}

const loaders = {
  customer: (id) => one('SELECT id, phone, name, email, is_active FROM customers WHERE id = $1', [id]),
  shop: (id) => one('SELECT s.*, f.name AS franchise_name, f.code AS franchise_code FROM shops s JOIN franchises f ON f.id = s.franchise_id WHERE s.id = $1', [id]),
  agent: (id) => one('SELECT a.*, f.name AS franchise_name, f.code AS franchise_code FROM agents a JOIN franchises f ON f.id = a.franchise_id WHERE a.id = $1', [id]),
  admin: (id) => one(`SELECT a.id, a.franchise_id, a.email, a.name, a.phone, a.role, a.is_active, f.name AS franchise_name, f.code AS franchise_code, f.status AS franchise_status
                        FROM admins a JOIN franchises f ON f.id = a.franchise_id WHERE a.id = $1`, [id]),
  super: (id) => one('SELECT id, email, name, is_active FROM super_admins WHERE id = $1', [id]),
};

/** requireAuth('shop') → req.user is the signed-in shop row. */
export function requireAuth(role) {
  return async (req, _res, next) => {
    const payload = readToken(req, role);
    const user = await loaders[role](Number(payload.sub));
    if (!user) throw unauthorized('Account not found. Please sign in again.');
    if (user.is_active === false) throw forbidden('This account has been deactivated. Please contact support.');
    req.user = user;
    req.role = role;
    next();
  };
}

/** Shops and partners can sign in while pending, but only approved ones can work. */
export function requireApproved(req, _res, next) {
  if (req.user.status !== 'approved') {
    const msg = {
      pending: 'Your application is under review by the city team.',
      rejected: 'Your application was not approved.',
      suspended: 'Your account is suspended. Please contact the city team.',
    }[req.user.status];
    throw forbidden(msg || 'Not approved');
  }
  next();
}

export function requireManager(req, _res, next) {
  if (req.user.role !== 'manager') throw forbidden('Only the city manager can do this');
  next();
}
