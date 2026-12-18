import { z } from 'zod';
import { query, one } from '../db.js';
import { requireApproved, requireManager } from '../middleware/auth.js';
import { notFound, badRequest } from '../lib/errors.js';
import { parse, zId, zText, zOptText, dateRange, todayIST, audit } from '../lib/util.js';
import { SUB_LIST_SQL, loadSubscription, forCustomerList, tickSubs, packsFor } from '../lib/subscriptions.js';

/**
 * Daily pooja flowers — monthly subscription. Each mount* adds the routes to an app's router
 * (the router already checks who is signed in).
 */
const zDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'choose a date');
const idOf = (req) => Number(req.params.id) || 0;

// ---------------------------------------------------------------------------
// Public: packs with prices for the customer's city
// ---------------------------------------------------------------------------
export function mountPublicSubs(r) {
  r.get('/subscription-packs', async (req, res) => {
    const lat = Number(req.query.lat), lng = Number(req.query.lng);
    let f = null;
    if (Number.isFinite(lat) && Number.isFinite(lng) && req.query.lat !== undefined) {
      f = await one('SELECT id, name FROM franchises WHERE id = fn_franchise_for_point($1, $2)', [lat, lng]);
    }
    const data = await packsFor(f?.id ?? null);
    res.json({ city: f?.name ?? null, ...data });
  });
}

// ---------------------------------------------------------------------------
// Customer
// ---------------------------------------------------------------------------
const subRequest = z.object({
  pack_id: zId.optional().nullable(),
  title: zOptText(80),
  items: z.array(z.object({ product_id: zId, quantity: z.coerce.number().int().min(1).max(100) })).min(1, 'choose at least one flower').max(20),
  days_of_week: z.array(z.coerce.number().int().min(1).max(7)).min(1, 'choose at least one day').max(7),
  time_slot: zText(30).min(3, 'choose a time'),
  months: z.coerce.number().int().refine((m) => m === 1 || m === 3, 'choose 1 or 3 months'),
  start_date: zDate,
  address_id: zId,
  call_me: z.boolean().default(false),
  note: zOptText(500),
});

async function createSub(customerId, b, renewedFrom = null) {
  const { id } = await one(
    'SELECT fn_sub_create($1, $2, $3, $4::jsonb, $5::int[], $6, $7, $8::date, $9, $10, $11, $12) AS id',
    [customerId, b.pack_id ?? null, b.title, JSON.stringify(b.items), b.days_of_week, b.time_slot, b.months, b.start_date,
      b.address_id, b.call_me, b.note, renewedFrom]);
  return id;
}

export function mountCustomerSubs(r) {
  const me = (req) => ({ role: 'customer', id: req.user.id });

  r.get('/subscriptions', async (req, res) => {
    await tickSubs();
    const { rows } = await query(`${SUB_LIST_SQL} WHERE s.customer_id = $1 ORDER BY s.created_at DESC LIMIT 50`, [req.user.id]);
    res.json(rows.map(forCustomerList));
  });

  r.post('/subscriptions', async (req, res) => {
    const id = await createSub(req.user.id, parse(subRequest, req.body));
    res.status(201).json(await loadSubscription(id, me(req)));
  });

  r.get('/subscriptions/:id', async (req, res) => res.json(await loadSubscription(idOf(req), me(req))));

  r.post('/subscriptions/:id/pay', async (req, res) => {
    const b = parse(z.object({ method: z.enum(['upi', 'cash']), reference: zOptText(40) }), req.body);
    await query('SELECT fn_sub_pay($1, $2, $3, $4)', [idOf(req), req.user.id, b.method, b.reference]);
    res.json(await loadSubscription(idOf(req), me(req)));
  });

  r.post('/subscriptions/:id/cancel', async (req, res) => {
    const b = parse(z.object({ reason: zOptText(200) }), req.body);
    await query('SELECT fn_sub_cancel($1, $2, $3)', [idOf(req), req.user.id, b.reason]);
    res.json(await loadSubscription(idOf(req), me(req)));
  });

  r.post('/subscriptions/:id/skip', async (req, res) => {
    const b = parse(z.object({ day: zDate }), req.body);
    await query('SELECT fn_sub_skip($1, $2, $3::date)', [idOf(req), req.user.id, b.day]);
    res.json(await loadSubscription(idOf(req), me(req)));
  });

  r.post('/subscriptions/:id/unskip', async (req, res) => {
    const b = parse(z.object({ day: zDate }), req.body);
    await query('SELECT fn_sub_unskip($1, $2, $3::date)', [idOf(req), req.user.id, b.day]);
    res.json(await loadSubscription(idOf(req), me(req)));
  });

  /** Ask the team to ring (any time before the plan closes) */
  r.post('/subscriptions/:id/call', async (req, res) => {
    const s = await one(`UPDATE subscriptions SET call_me = TRUE, called_at = NULL, updated_at = now()
                          WHERE id = $1 AND customer_id = $2 AND status IN ('requested','quoted','payment_review','active') RETURNING id`, [idOf(req), req.user.id]);
    if (!s) throw notFound('Subscription not found');
    res.json(await loadSubscription(idOf(req), me(req)));
  });

  /** Same flowers, days and address again, starting the day after the current plan ends */
  r.post('/subscriptions/:id/renew', async (req, res) => {
    const old = await loadSubscription(idOf(req), me(req));
    if (!old.can_renew) throw notFound('This subscription cannot be renewed');
    const b = parse(z.object({ months: z.coerce.number().int().refine((m) => m === 1 || m === 3).optional(), call_me: z.boolean().default(false) }), req.body);
    const tomorrow = todayIST(1);
    const after = old.end_date ? new Date(Date.parse(String(old.end_date).slice(0, 10)) + 86400000).toISOString().slice(0, 10) : tomorrow;
    const id = await createSub(req.user.id, {
      pack_id: old.pack_id, title: old.title, items: old.items.map((i) => ({ product_id: i.product_id, quantity: i.quantity })),
      days_of_week: old.days_of_week, time_slot: old.time_slot, months: b.months ?? old.months,
      start_date: after > tomorrow ? after : tomorrow, address_id: old.address_id, call_me: b.call_me, note: `Renewal of ${old.sub_no}`,
    }, old.id);
    res.status(201).json(await loadSubscription(id, me(req)));
  });
}

// ---------------------------------------------------------------------------
// City team
// ---------------------------------------------------------------------------
const TABS = {
  new: `s.status = 'requested'`,
  payment: `s.status IN ('quoted','payment_review')`,
  active: `s.status = 'active'`,
  ending: `s.status = 'active' AND s.end_date <= fn_ist_today() + 5`,
  closed: `s.status IN ('completed','cancelled','declined','stopped')`,
  all: 'TRUE',
};

export function mountAdminSubs(r) {
  const fid = (req) => req.user.franchise_id;
  const team = (req) => ({ role: 'admin', id: fid(req) });
  const act = (req) => ({ franchiseId: fid(req), actorType: 'admin', actorId: req.user.id });

  r.get('/subscriptions', async (req, res) => {
    await tickSubs();
    const tab = TABS[req.query.tab] ? String(req.query.tab) : 'new';
    const params = [fid(req)];
    let where = `s.franchise_id = $1 AND ${TABS[tab]}`;
    if (req.query.q) {
      params.push(`%${String(req.query.q).trim()}%`);
      where += ` AND (s.sub_no ILIKE $2 OR c.name ILIKE $2 OR c.phone ILIKE $2)`;
    }
    const [{ rows }, counts] = await Promise.all([
      query(`${SUB_LIST_SQL} WHERE ${where}
              ORDER BY CASE WHEN s.status = 'payment_review' THEN 0 WHEN s.call_me AND s.called_at IS NULL THEN 1 ELSE 2 END,
                       CASE WHEN s.status = 'active' THEN s.end_date END, s.created_at DESC LIMIT 300`, params),
      one(`SELECT count(*) FILTER (WHERE status = 'requested') AS new,
                  count(*) FILTER (WHERE status IN ('quoted','payment_review')) AS payment,
                  count(*) FILTER (WHERE status = 'payment_review') AS to_check,
                  count(*) FILTER (WHERE status = 'active') AS active,
                  count(*) FILTER (WHERE status = 'active' AND end_date <= fn_ist_today() + 5) AS ending,
                  count(*) FILTER (WHERE status IN ('completed','cancelled','declined','stopped')) AS closed,
                  count(*) FILTER (WHERE status IN ('requested','quoted','payment_review','active') AND call_me AND called_at IS NULL) AS call_me,
                  count(*) AS all
             FROM subscriptions WHERE franchise_id = $1`, [fid(req)]),
    ]);
    res.json({ tab, counts, subscriptions: rows });
  });

  r.get('/subscriptions/:id', async (req, res) => res.json(await loadSubscription(idOf(req), team(req))));

  r.post('/subscriptions/:id/quote', async (req, res) => {
    const b = parse(z.object({
      price: z.coerce.number().positive('enter the price for the whole period').max(500000),
      shop_id: zId, shop_pack_price: z.coerce.number().positive('enter what the shop gets for one pack').max(50000),
      agent_id: zId.optional().nullable(), message: zOptText(300),
    }), req.body);
    await query('SELECT fn_sub_quote($1, $2, $3, $4, $5, $6, $7)', [idOf(req), req.user.id, b.price, b.shop_id, b.shop_pack_price, b.agent_id ?? null, b.message]);
    await audit({ ...act(req), action: 'subscription_price_sent', entity: 'subscription', entityId: idOf(req), details: { price: b.price, shop_id: b.shop_id } });
    res.json(await loadSubscription(idOf(req), team(req)));
  });

  r.post('/subscriptions/:id/called', async (req, res) => {
    await query('SELECT fn_sub_called($1, $2)', [idOf(req), req.user.id]);
    res.json(await loadSubscription(idOf(req), team(req)));
  });

  /** Money checked (UPI seen in the city account, or cash in hand) → deliveries are laid out */
  r.post('/subscriptions/:id/activate', async (req, res) => {
    const b = parse(z.object({ agent_id: zId.optional().nullable(), cash_received: z.boolean().default(false) }), req.body);
    await query('SELECT fn_sub_activate($1, $2, $3, $4)', [idOf(req), req.user.id, b.agent_id ?? null, b.cash_received ? 'cash' : null]);
    const s = await loadSubscription(idOf(req), team(req));
    await audit({ ...act(req), action: 'subscription_activated', entity: 'subscription', entityId: s.id,
      details: { price: s.price, pay_method: s.pay_method, pay_ref: s.pay_ref, deliveries: s.deliveries.length } });
    res.json(s);
  });

  r.post('/subscriptions/:id/decline', async (req, res) => {
    const b = parse(z.object({ reason: zText(200).min(3, 'give a reason') }), req.body);
    await query('SELECT fn_sub_decline($1, $2, $3)', [idOf(req), req.user.id, b.reason]);
    await audit({ ...act(req), action: 'subscription_declined', entity: 'subscription', entityId: idOf(req), details: { reason: b.reason } });
    res.json(await loadSubscription(idOf(req), team(req)));
  });

  r.post('/subscriptions/:id/stop', requireManager, async (req, res) => {
    const b = parse(z.object({ reason: zText(200).min(3, 'give a reason'), refund: z.coerce.number().min(0).max(500000).default(0) }), req.body);
    await query('SELECT fn_sub_stop($1, $2, $3, $4)', [idOf(req), req.user.id, b.reason, b.refund]);
    await audit({ ...act(req), action: 'subscription_stopped', entity: 'subscription', entityId: idOf(req), details: { reason: b.reason, refund: b.refund } });
    res.json(await loadSubscription(idOf(req), team(req)));
  });

  r.post('/subscriptions/:id/team', async (req, res) => {
    const b = parse(z.object({ shop_id: zId, shop_pack_price: z.coerce.number().positive().max(50000), agent_id: zId }), req.body);
    await query('SELECT fn_sub_change_team($1, $2, $3, $4, $5)', [idOf(req), req.user.id, b.shop_id, b.shop_pack_price, b.agent_id]);
    await audit({ ...act(req), action: 'subscription_team_changed', entity: 'subscription', entityId: idOf(req), details: b });
    res.json(await loadSubscription(idOf(req), team(req)));
  });

  r.post('/subscription-deliveries/:id/mark', async (req, res) => {
    const b = parse(z.object({ status: z.enum(['delivered', 'missed']), note: zOptText(200) }), req.body);
    await query('SELECT fn_sub_admin_mark($1, $2, $3, $4)', [idOf(req), req.user.id, b.status, b.note]);
    const d = await one('SELECT subscription_id FROM subscription_deliveries WHERE id = $1', [idOf(req)]);
    await audit({ ...act(req), action: `subscription_drop_${b.status}`, entity: 'subscription', entityId: d.subscription_id, details: { delivery_id: idOf(req), note: b.note } });
    res.json(await loadSubscription(d.subscription_id, team(req)));
  });

  /** Today's / tomorrow's morning list for the whole city */
  r.get('/subscription-drops', async (req, res) => {
    await tickSubs();
    const day = req.query.day === 'tomorrow' ? todayIST(1) : todayIST();
    res.json({ day, drops: await dropsFor('s.franchise_id = $2', [day, fid(req)]) });
  });

  r.get('/subscriptions-report', async (req, res) => {
    await tickSubs();
    const { from, to } = dateRange(req.query);
    res.json(await report(fid(req), from, to));
  });

  r.post('/subscription-payouts', requireManager, async (req, res) => {
    const b = parse(z.object({
      shop_id: zId, amount: z.coerce.number().positive().max(1_000_000).multipleOf(0.01),
      method: z.enum(['bank', 'upi', 'cash']), reference: zOptText(60),
    }), req.body);
    const due = await one('SELECT due FROM fn_sub_shop_dues($1, $2::date, $2::date) WHERE shop_id = $3', [fid(req), todayIST(), b.shop_id]);
    if (!due) throw notFound('This shop has no subscription packs');
    if (b.amount > Number(due.due)) throw badRequest(`The shop is owed only ₹${Number(due.due)} for subscription packs`);
    const row = await one(`INSERT INTO subscription_shop_payouts (franchise_id, shop_id, amount, method, reference, admin_id)
                           VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`, [fid(req), b.shop_id, b.amount, b.method, b.reference, req.user.id]);
    await audit({ ...act(req), action: 'subscription_shop_paid', entity: 'shop', entityId: b.shop_id, details: { amount: b.amount, method: b.method } });
    res.status(201).json(row);
  });
}

async function report(franchiseId, from, to) {
  const [{ s }, { rows: shops }, { rows: daily }, { rows: payouts }, { rows: packs }] = await Promise.all([
    one('SELECT fn_sub_summary($1, $2::date, $3::date) AS s', [franchiseId, from, to]),
    query(`SELECT d.*, f.code AS franchise_code FROM fn_sub_shop_dues($1, $2::date, $3::date) d JOIN franchises f ON f.id = d.franchise_id`, [franchiseId, from, to]),
    query(`SELECT d.day, count(*) FILTER (WHERE d.status = 'delivered')::int AS delivered, count(*) FILTER (WHERE d.status = 'skipped')::int AS skipped,
                  count(*) FILTER (WHERE d.status = 'missed')::int AS missed
             FROM subscription_deliveries d JOIN subscriptions s ON s.id = d.subscription_id
            WHERE ($1::int IS NULL OR s.franchise_id = $1) AND d.day BETWEEN $2 AND $3 GROUP BY d.day ORDER BY d.day`, [franchiseId, from, to]),
    query(`SELECT p.*, sh.shop_name, ad.name AS admin_name FROM subscription_shop_payouts p JOIN shops sh ON sh.id = p.shop_id
             LEFT JOIN admins ad ON ad.id = p.admin_id WHERE ($1::int IS NULL OR p.franchise_id = $1) ORDER BY p.created_at DESC LIMIT 100`, [franchiseId]),
    query(`SELECT COALESCE(p.name, 'Own choice') AS pack, count(*)::int AS subscriptions, COALESCE(sum(s.price), 0) AS amount
             FROM subscriptions s LEFT JOIN subscription_packs p ON p.id = s.pack_id
            WHERE ($1::int IS NULL OR s.franchise_id = $1) AND s.activated_at IS NOT NULL
              AND (s.activated_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN $2 AND $3
            GROUP BY 1 ORDER BY 2 DESC`, [franchiseId, from, to]),
  ]);
  return { summary: s, shops, daily, payouts, packs };
}

/** Morning drops of one day; where = extra filter on s / d, $1 = day */
async function dropsFor(where, params) {
  const { rows } = await query(
    `SELECT d.id, d.day, d.status, d.packed_at, d.delivered_at, d.note, d.shop_amount, d.shop_id, d.agent_id,
            s.id AS subscription_id, s.sub_no, s.title, s.items, s.time_slot, s.address, s.drop_lat, s.drop_lng,
            c.name AS customer_name, c.phone AS customer_phone, sh.shop_name, sh.address_line AS shop_address, sh.lat AS shop_lat, sh.lng AS shop_lng, (sh.pin_at IS NOT NULL) AS shop_pin_exact, sh.landmark AS shop_landmark, (SELECT a.name FROM areas a WHERE a.id = sh.area_id) AS shop_area,
            a.name AS agent_name, f.code AS franchise_code
       FROM subscription_deliveries d JOIN subscriptions s ON s.id = d.subscription_id
       JOIN customers c ON c.id = s.customer_id JOIN shops sh ON sh.id = d.shop_id JOIN franchises f ON f.id = s.franchise_id
       LEFT JOIN agents a ON a.id = d.agent_id
      WHERE d.day = $1 AND d.status IN ('planned','packed','delivered','missed') AND ${where}
      ORDER BY s.time_slot, sh.shop_name, d.id`, params);
  return rows;
}

// ---------------------------------------------------------------------------
// Shop: packs to make this morning / tomorrow
// ---------------------------------------------------------------------------
export function mountShopSubs(r) {
  r.get('/subscription-packs', requireApproved, async (req, res) => {
    await tickSubs();
    const day = req.query.day === 'tomorrow' ? todayIST(1) : todayIST();
    const drops = (await dropsFor('d.shop_id = $2', [day, req.user.id]))
      .map(({ customer_phone, drop_lat, drop_lng, ...d }) => ({ ...d, address: { line1: d.address.line1, landmark: d.address.landmark } }));
    const totals = await one(
      `SELECT count(*) FILTER (WHERE status = 'delivered')::int AS delivered, COALESCE(sum(shop_amount) FILTER (WHERE status = 'delivered'), 0) AS earned,
              (SELECT COALESCE(sum(amount), 0) FROM subscription_shop_payouts WHERE shop_id = $1) AS paid,
              (SELECT count(*) FROM subscription_deliveries x WHERE x.shop_id = $1 AND x.day = fn_ist_today() + 1 AND x.status IN ('planned','packed'))::int AS tomorrow
         FROM subscription_deliveries WHERE shop_id = $1`, [req.user.id]);
    totals.due = Number(totals.earned) - Number(totals.paid);
    // flowers to keep ready for the day, summed over every pack
    const need = {};
    for (const d of drops) {
      if (d.status === 'missed') continue;
      for (const i of d.items) {
        const k = i.product_id;
        need[k] = need[k] || { product_id: k, name: i.name, name_te: i.name_te, unit_label: i.unit_label, unit_grams: i.unit_grams, quantity: 0 };
        need[k].quantity += i.quantity;
      }
    }
    res.json({ day, drops, need: Object.values(need), totals });
  });

  r.post('/subscription-packs/:id/packed', requireApproved, async (req, res) => {
    await query('SELECT fn_sub_packed($1, $2)', [idOf(req), req.user.id]);
    res.json({ ok: true });
  });
}

// ---------------------------------------------------------------------------
// Rider: the morning route
// ---------------------------------------------------------------------------
export function mountAgentSubs(r) {
  r.get('/subscription-drops', requireApproved, async (req, res) => {
    await tickSubs();
    const day = req.query.day === 'tomorrow' ? todayIST(1) : todayIST();
    const drops = (await dropsFor('d.agent_id = $2', [day, req.user.id])).map(({ shop_amount, ...d }) => d);
    res.json({ day, drops });
  });

  r.post('/subscription-drops/:id/delivered', requireApproved, async (req, res) => {
    await query('SELECT fn_sub_delivered($1, $2)', [idOf(req), req.user.id]);
    res.json({ ok: true });
  });
}

// ---------------------------------------------------------------------------
// Head office: every city
// ---------------------------------------------------------------------------
export function mountSuperSubs(r) {
  const city = (req) => (req.query.franchise_id ? Number(req.query.franchise_id) || 0 : null);

  r.get('/subscriptions', async (req, res) => {
    await tickSubs();
    const params = [];
    const where = [];
    if (city(req) !== null) { params.push(city(req)); where.push(`s.franchise_id = $${params.length}`); }
    const st = String(req.query.status || 'all');
    if (st === 'open') where.push(`s.status IN ('requested','quoted','payment_review')`);
    else if (['requested', 'quoted', 'payment_review', 'active', 'completed', 'cancelled', 'declined', 'stopped'].includes(st)) {
      params.push(st); where.push(`s.status = $${params.length}`);
    }
    const { rows } = await query(`${SUB_LIST_SQL} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY s.created_at DESC LIMIT 500`, params);
    res.json(rows);
  });

  r.get('/subscriptions/:id', async (req, res) => res.json(await loadSubscription(idOf(req), { role: 'super' })));

  r.get('/subscriptions-report', async (req, res) => {
    await tickSubs();
    const { from, to } = dateRange(req.query);
    const data = await report(city(req), from, to);
    const { rows: cities } = await query(
      `SELECT f.id, f.code, f.name, (fn_sub_summary(f.id, $1::date, $2::date)) AS s FROM franchises f ORDER BY f.name`, [from, to]);
    res.json({ ...data, cities: cities.map(({ s, ...c }) => ({ ...c, ...s })) });
  });

  r.get('/subscription-packs', async (_req, res) => {
    const { rows } = await query('SELECT * FROM subscription_packs ORDER BY sort_order, id');
    res.json(rows);
  });
}
