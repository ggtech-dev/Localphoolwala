import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { one, query } from '../db.js';
import { signToken, requireAuth } from '../middleware/auth.js';
import { badRequest, unauthorized, forbidden } from '../lib/errors.js';
import { parse, zPhone, zPassword, zLat, zLng, zPincode, zText, zOptText, zId, audit, publicProfile } from '../lib/util.js';

export const authRouter = Router();

const hash = (p) => bcrypt.hash(p, 10);
const WRONG = 'Mobile number or password is wrong';

async function checkPassword(row, password, msg = WRONG) {
  if (!row || !(await bcrypt.compare(password, row.password_hash))) throw unauthorized(msg);
}

// ---------------------------------------------------------------------------
// Customers
// ---------------------------------------------------------------------------
authRouter.post('/customer/register', async (req, res) => {
  const b = parse(z.object({ name: zText(80).min(2, 'enter your name'), phone: zPhone, password: zPassword, email: z.string().trim().email().optional().or(z.literal('')) }), req.body);
  const row = await one(
    `INSERT INTO customers (name, phone, email, password_hash) VALUES ($1,$2,$3,$4) RETURNING id, name, phone, email`,
    [b.name, b.phone, b.email || null, await hash(b.password)],
  );
  res.status(201).json({ token: signToken('customer', row.id), user: row });
});

authRouter.post('/customer/login', async (req, res) => {
  const b = parse(z.object({ phone: zPhone, password: z.string().min(1) }), req.body);
  const row = await one('SELECT * FROM customers WHERE phone = $1', [b.phone]);
  await checkPassword(row, b.password);
  if (!row.is_active) throw forbidden('This account has been deactivated');
  await query('UPDATE customers SET last_login_at = now() WHERE id = $1', [row.id]);
  res.json({ token: signToken('customer', row.id), user: { id: row.id, name: row.name, phone: row.phone, email: row.email } });
});

// ---------------------------------------------------------------------------
// Shops: self sign-up (pending until the city admin approves)
// ---------------------------------------------------------------------------
const shopSignup = z.object({
  shop_name: zText(100).min(3, 'enter the shop name'),
  shop_type: z.enum(['flowers', 'fruits', 'pooja']).default('flowers'),   // what the shop sells: decides which items it can put on its menu
  owner_name: zText(80).min(2, 'enter the owner name'),
  phone: zPhone,
  password: zPassword,
  email: z.string().trim().email().optional().or(z.literal('')),
  address_line: zText(200).min(5, 'enter the shop address'),
  landmark: zOptText(120),
  pincode: zPincode,
  area_id: zId,   // shops pick their area from the city admin's list (no map)
  gstin: zOptText(20),
  trade_licence_no: zOptText(40),
  bank_account_name: zOptText(80),
  bank_account_no: z.string().trim().regex(/^\d{9,18}$/, 'account number must be 9–18 digits').optional().or(z.literal('')),
  bank_ifsc: z.string().trim().toUpperCase().regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, 'enter a valid IFSC code').optional().or(z.literal('')),
  upi_id: zOptText(60),
  opens_at: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  closes_at: z.string().regex(/^\d{2}:\d{2}$/).optional(),
});

async function franchiseFor(lat, lng, requested) {
  const fid = requested ?? (await one('SELECT fn_franchise_for_point($1,$2) AS id', [lat, lng]))?.id;
  if (!fid) throw badRequest('LocalPhoolwala has not started in this area yet. We will contact you when we launch here.');
  const f = await one(`SELECT id, status, fn_distance_km(center_lat, center_lng, $2, $3) AS dist, service_radius_km FROM franchises WHERE id = $1`, [fid, lat, lng]);
  if (!f || f.status !== 'active') throw badRequest('This city is not taking new partners right now');
  if (Number(f.dist) > Number(f.service_radius_km)) throw badRequest('This location is outside the city service area');
  return f.id;
}

authRouter.post('/shop/register', async (req, res) => {
  const b = parse(shopSignup, req.body);
  const area = await one(
    `SELECT a.id, a.franchise_id, a.lat, a.lng, f.status FROM areas a JOIN franchises f ON f.id = a.franchise_id WHERE a.id = $1 AND a.is_active`, [b.area_id]);
  if (!area) throw badRequest('Please choose your area from the list');
  if (area.status !== 'active') throw badRequest('This city is not taking new partners right now');
  const fid = area.franchise_id;
  b.lat = area.lat; b.lng = area.lng;
  const row = await one(
    `INSERT INTO shops (franchise_id, code, shop_name, owner_name, phone, email, password_hash, address_line, landmark, pincode, lat, lng,
                        gstin, trade_licence_no, bank_account_name, bank_account_no, bank_ifsc, upi_id, opens_at, closes_at, shop_type, area_id)
     VALUES ($1, fn_next_code($1,'S'), $2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17, COALESCE($18::time,'06:00'), COALESCE($19::time,'21:00'), $20, $21)
     RETURNING id, franchise_id, code, shop_type`,
    [fid, b.shop_name, b.owner_name, b.phone, b.email || null, await hash(b.password), b.address_line, b.landmark, b.pincode, b.lat, b.lng,
     b.gstin, b.trade_licence_no, b.bank_account_name, b.bank_account_no || null, b.bank_ifsc || null, b.upi_id, b.opens_at || null, b.closes_at || null, b.shop_type, area.id],
  );
  await audit({ franchiseId: fid, actorType: 'shop', actorId: row.id, action: 'registered', entity: 'shop', entityId: row.id });
  res.status(201).json({ token: signToken('shop', row.id), shop: row });
});

authRouter.post('/shop/login', async (req, res) => {
  const b = parse(z.object({ phone: zPhone, password: z.string().min(1) }), req.body);
  const row = await one('SELECT * FROM shops WHERE phone = $1', [b.phone]);
  await checkPassword(row, b.password);
  await query('UPDATE shops SET last_login_at = now() WHERE id = $1', [row.id]);
  res.json({ token: signToken('shop', row.id), shop: publicProfile(row) });
});

// ---------------------------------------------------------------------------
// Delivery partners: self sign-up (pending until approved)
// ---------------------------------------------------------------------------
const agentSignup = z.object({
  name: zText(80).min(2, 'enter your full name'),
  phone: zPhone,
  password: zPassword,
  vehicle_type: z.enum(['bike', 'scooter', 'ev_scooter', 'cycle']),
  vehicle_number: zOptText(20),
  driving_licence_no: zOptText(30),
  aadhaar_last4: z.string().regex(/^\d{4}$/, 'enter the last 4 digits of Aadhaar'),
  lat: zLat,
  lng: zLng,
  franchise_id: zId.optional(),
  bank_account_name: zOptText(80),
  bank_account_no: z.string().trim().regex(/^\d{9,18}$/, 'account number must be 9–18 digits').optional().or(z.literal('')),
  bank_ifsc: z.string().trim().toUpperCase().regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, 'enter a valid IFSC code').optional().or(z.literal('')),
  upi_id: zOptText(60),
});

authRouter.post('/agent/register', async (req, res) => {
  const b = parse(agentSignup, req.body);
  if (b.vehicle_type !== 'cycle' && !b.vehicle_number) throw badRequest('Please check vehicle_number: enter the vehicle number');
  if (b.vehicle_type !== 'cycle' && !b.driving_licence_no) throw badRequest('Please check driving_licence_no: enter the driving licence number');
  const fid = await franchiseFor(b.lat, b.lng, b.franchise_id);
  const row = await one(
    `INSERT INTO agents (franchise_id, code, name, phone, password_hash, vehicle_type, vehicle_number, driving_licence_no, aadhaar_last4,
                         bank_account_name, bank_account_no, bank_ifsc, upi_id, lat, lng, location_at)
     VALUES ($1, fn_next_code($1,'D'), $2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14, now())
     RETURNING id, franchise_id, code`,
    [fid, b.name, b.phone, await hash(b.password), b.vehicle_type, b.vehicle_number?.toUpperCase() ?? null, b.driving_licence_no, b.aadhaar_last4,
     b.bank_account_name, b.bank_account_no || null, b.bank_ifsc || null, b.upi_id, b.lat, b.lng],
  );
  await audit({ franchiseId: fid, actorType: 'agent', actorId: row.id, action: 'registered', entity: 'agent', entityId: row.id });
  res.status(201).json({ token: signToken('agent', row.id), agent: row });
});

authRouter.post('/agent/login', async (req, res) => {
  const b = parse(z.object({ phone: zPhone, password: z.string().min(1) }), req.body);
  const row = await one('SELECT * FROM agents WHERE phone = $1', [b.phone]);
  await checkPassword(row, b.password);
  await query('UPDATE agents SET last_login_at = now() WHERE id = $1', [row.id]);
  res.json({ token: signToken('agent', row.id), agent: publicProfile(row) });
});

// ---------------------------------------------------------------------------
// Franchise admins and super admins (email + password, created by head office)
// ---------------------------------------------------------------------------
const emailLogin = z.object({ email: z.string().trim().toLowerCase().email('enter your email'), password: z.string().min(1) });

authRouter.post('/admin/login', async (req, res) => {
  const b = parse(emailLogin, req.body);
  const row = await one(`SELECT a.*, f.name AS franchise_name, f.code AS franchise_code FROM admins a JOIN franchises f ON f.id = a.franchise_id WHERE a.email = $1`, [b.email]);
  await checkPassword(row, b.password, 'Email or password is wrong');
  if (!row.is_active) throw forbidden('This account has been deactivated');
  await query('UPDATE admins SET last_login_at = now() WHERE id = $1', [row.id]);
  res.json({ token: signToken('admin', row.id), user: publicProfile(row) });
});

authRouter.post('/super/login', async (req, res) => {
  const b = parse(emailLogin, req.body);
  const row = await one('SELECT * FROM super_admins WHERE email = $1', [b.email]);
  await checkPassword(row, b.password, 'Email or password is wrong');
  if (!row.is_active) throw forbidden('This account has been deactivated');
  await query('UPDATE super_admins SET last_login_at = now() WHERE id = $1', [row.id]);
  res.json({ token: signToken('super', row.id), user: publicProfile(row) });
});

// ---------------------------------------------------------------------------
// Change password (any signed-in role)
// ---------------------------------------------------------------------------
const TABLE = { customer: 'customers', shop: 'shops', agent: 'agents', admin: 'admins', super: 'super_admins' };
for (const role of Object.keys(TABLE)) {
  authRouter.post(`/${role}/change-password`, requireAuth(role), async (req, res) => {
    const b = parse(z.object({ current_password: z.string().min(1), new_password: zPassword }), req.body);
    const row = await one(`SELECT password_hash FROM ${TABLE[role]} WHERE id = $1`, [req.user.id]);
    await checkPassword(row, b.current_password, 'Current password is wrong');
    await query(`UPDATE ${TABLE[role]} SET password_hash = $2 WHERE id = $1`, [req.user.id, await hash(b.new_password)]);
    res.json({ ok: true });
  });
}
