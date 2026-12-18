import { Router } from 'express';
import { z } from 'zod';
import { query, one } from '../db.js';
import { requireAuth, requireApproved } from '../middleware/auth.js';
import { badRequest, conflict } from '../lib/errors.js';
import { parse, zLat, zLng, zOptText, zText, dateRange, publicProfile } from '../lib/util.js';
import { loadOrder, ORDER_LIST_SQL } from '../lib/orders.js';
import { upload, saveUpload } from '../lib/uploads.js';

import { mountAgentSubs } from './subscriptions.js';
import { mountPush } from '../lib/push.js';

export const agentRouter = Router();
agentRouter.use(requireAuth('agent'));
mountPush(agentRouter, 'agent');

// a combined order is shown through its lead part (which lists every shop to collect from)
async function activeOrderId(agentId) {
  const r = await one(
    `SELECT o.id FROM orders o LEFT JOIN order_groups g ON g.id = o.group_id
      WHERE o.agent_id = $1 AND o.status IN ('accepted','ready','picked_up')
      ORDER BY (o.id = g.lead_order_id) DESC NULLS LAST, o.id LIMIT 1`, [agentId]);
  return r?.id ?? null;
}

agentRouter.get('/me', async (req, res) => {
  const f = await one('SELECT agent_payout, delivery_fee, delivery_fee_to, upi_id, upi_name, name AS city FROM franchises WHERE id = $1', [req.user.franchise_id]);
  res.json({ ...publicProfile(req.user), terms: f });
});

agentRouter.put('/me', async (req, res) => {
  const b = parse(z.object({
    name: zText(80).min(2),
    vehicle_type: z.enum(['bike', 'scooter', 'ev_scooter', 'cycle']),
    vehicle_number: zOptText(20), driving_licence_no: zOptText(30),
    bank_account_name: zOptText(80),
    bank_account_no: z.string().trim().regex(/^\d{9,18}$/, 'account number must be 9–18 digits').optional().or(z.literal('')),
    bank_ifsc: z.string().trim().toUpperCase().regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, 'enter a valid IFSC code').optional().or(z.literal('')),
    upi_id: zOptText(60),
  }), req.body);
  const row = await one(
    `UPDATE agents SET name=$2, vehicle_type=$3, vehicle_number=$4, driving_licence_no=$5, bank_account_name=$6, bank_account_no=$7, bank_ifsc=$8, upi_id=$9, updated_at=now()
      WHERE id = $1 RETURNING *`,
    [req.user.id, b.name, b.vehicle_type, b.vehicle_number?.toUpperCase() ?? null, b.driving_licence_no, b.bank_account_name, b.bank_account_no || null, b.bank_ifsc || null, b.upi_id],
  );
  res.json(publicProfile(row));
});

/** photo (public) or documents (private): licence | id_proof | rc */
agentRouter.post('/me/files/:kind', upload.single('file'), async (req, res) => {
  const kind = req.params.kind;
  if (!['photo', 'licence', 'id_proof', 'rc'].includes(kind)) throw badRequest('Unknown document type');
  const url = saveUpload(req.file, kind === 'photo' ? 'public' : 'private');
  const row = kind === 'photo'
    ? await one('UPDATE agents SET photo_url = $2, updated_at = now() WHERE id = $1 RETURNING *', [req.user.id, url])
    : await one(`UPDATE agents SET documents = documents || jsonb_build_object($2::text, $3::text), updated_at = now() WHERE id = $1 RETURNING *`, [req.user.id, kind, url]);
  res.json(publicProfile(row));
});

/** Go online (needs current location) / offline (not during a delivery) */
agentRouter.post('/status', requireApproved, async (req, res) => {
  const b = parse(z.object({ online: z.boolean(), lat: zLat.optional(), lng: zLng.optional() }), req.body);
  if (b.online && (b.lat == null || b.lng == null)) throw badRequest('Turn on location to go online');
  if (!b.online && (await activeOrderId(req.user.id))) throw conflict('Finish your current delivery before going offline');
  await query(
    `UPDATE agents SET is_online = $2, lat = COALESCE($3, lat), lng = COALESCE($4, lng), location_at = CASE WHEN $3::numeric IS NULL THEN location_at ELSE now() END, updated_at = now()
      WHERE id = $1`,
    [req.user.id, b.online, b.lat ?? null, b.lng ?? null],
  );
  if (!b.online) {
    await query(`UPDATE dispatch_offers SET status = 'withdrawn', responded_at = now() WHERE agent_id = $1 AND status = 'offered'`, [req.user.id]);
  }
  res.json({ is_online: b.online });
});

/** Live location ping (every ~15 s while online) */
agentRouter.post('/location', requireApproved, async (req, res) => {
  const b = parse(z.object({ lat: zLat, lng: zLng }), req.body);
  await query('UPDATE agents SET lat = $2, lng = $3, location_at = now() WHERE id = $1', [req.user.id, b.lat, b.lng]);
  res.json({ ok: true });
});

/** Everything the home screen needs: open offers and the current delivery */
agentRouter.get('/feed', requireApproved, async (req, res) => {
  const { rows: offers } = await query(
    `SELECT d.order_id, d.distance_km AS to_shop_km, d.expires_at, d.offered_at,
            greatest(0, extract(epoch FROM d.expires_at - now()))::int AS seconds_left,
            o.order_no, o.distance_km AS drop_km, o.agent_earning, o.payment_method, o.group_id,
            COALESCE((SELECT sum(x.total) FROM orders x WHERE x.group_id = o.group_id AND x.status NOT IN ('cancelled','rejected')), o.total) AS cash_to_collect,
            -- combined order: every shop the rider collects from (nearest-first is up to the rider; the list starts with the lead shop)
            CASE WHEN o.group_id IS NOT NULL THEN (SELECT json_agg(json_build_object('shop_name', sx.shop_name, 'shop_address', sx.address_line, 'landmark', sx.landmark,
                                                                    'item_count', (SELECT count(*) FROM order_items oi WHERE oi.order_id = x.id)) ORDER BY (x.id = o.id) DESC, x.id)
                                                   FROM orders x JOIN shops sx ON sx.id = x.shop_id WHERE x.group_id = o.group_id AND x.status NOT IN ('cancelled','rejected')) END AS pickups,
            (o.address->>'line1') AS drop_area, (o.address->>'landmark') AS drop_landmark,
            s.shop_name, s.address_line AS shop_address, s.lat AS shop_lat, s.lng AS shop_lng, (s.pin_at IS NOT NULL) AS shop_pin_exact, (SELECT a.name FROM areas a WHERE a.id = s.area_id) AS shop_area, (SELECT f2.name FROM franchises f2 WHERE f2.id = s.franchise_id) AS shop_city,
            (SELECT count(*) FROM order_items oi JOIN orders x ON x.id = oi.order_id
              WHERE x.id = o.id OR (o.group_id IS NOT NULL AND x.group_id = o.group_id AND x.status NOT IN ('cancelled','rejected'))) AS item_count
       FROM dispatch_offers d JOIN orders o ON o.id = d.order_id JOIN shops s ON s.id = o.shop_id
      WHERE d.agent_id = $1 AND d.status = 'offered' AND d.expires_at > now()
      ORDER BY d.offered_at`,
    [req.user.id],
  );
  const currentId = await activeOrderId(req.user.id);
  const current = currentId ? await loadOrder(currentId, { role: 'agent', id: req.user.id }) : null;
  const today = await one(
    `SELECT count(DISTINCT COALESCE(-group_id, id)) AS deliveries,   -- a combined order is one delivery
            COALESCE(sum(agent_earning), 0) AS earnings,
            COALESCE(sum(delivery_fee), 0) AS delivery_fees,
            COALESCE(sum(total), 0) AS collected,
            count(DISTINCT COALESCE(-group_id, id)) FILTER (WHERE collected_via = 'cash') AS cash_orders,
            COALESCE(sum(total) FILTER (WHERE collected_via = 'cash'), 0) AS cash_amount,
            count(DISTINCT COALESCE(-group_id, id)) FILTER (WHERE collected_via = 'upi') AS upi_orders,
            COALESCE(sum(total) FILTER (WHERE collected_via = 'upi'), 0) AS upi_amount,
            fn_agent_cash_in_hand($1) AS cash_in_hand
       FROM orders WHERE agent_id = $1 AND status = 'delivered'
        AND (delivered_at AT TIME ZONE 'Asia/Kolkata')::date = (now() AT TIME ZONE 'Asia/Kolkata')::date`,
    [req.user.id],
  );
  const me = await one('SELECT is_online, lat, lng, location_at FROM agents WHERE id = $1', [req.user.id]);
  // a rider on a delivery never sees new offers (they could not accept them anyway)
  res.json({ ...me, offers: current ? [] : offers, current, today });
});

agentRouter.post('/offers/:orderId/accept', requireApproved, async (req, res) => {
  await query('SELECT fn_agent_accept_offer($1, $2)', [Number(req.params.orderId) || 0, req.user.id]);
  res.json(await loadOrder(Number(req.params.orderId), { role: 'agent', id: req.user.id }));
});

agentRouter.post('/offers/:orderId/decline', requireApproved, async (req, res) => {
  await query('SELECT fn_agent_decline_offer($1, $2)', [Number(req.params.orderId) || 0, req.user.id]);
  res.json({ ok: true });
});

agentRouter.post('/orders/:id/pickup', requireApproved, async (req, res) => {
  await query('SELECT fn_agent_pickup($1, $2)', [Number(req.params.id) || 0, req.user.id]);
  res.json(await loadOrder(Number(req.params.id), { role: 'agent', id: req.user.id }));
});

agentRouter.post('/orders/:id/deliver', requireApproved, async (req, res) => {
  const b = parse(z.object({
    otp: z.string().trim().regex(/^\d{4}$/, 'enter the 4-digit OTP'),
    collected_via: z.enum(['cash', 'upi'], { error: 'choose how the customer paid: cash or UPI' }),
  }), req.body);
  await query('SELECT fn_agent_deliver($1, $2, $3, $4)', [Number(req.params.id) || 0, req.user.id, b.otp, b.collected_via]);
  res.json(await loadOrder(Number(req.params.id), { role: 'agent', id: req.user.id }));
});

agentRouter.get('/orders', async (req, res) => {
  const { rows } = await query(`${ORDER_LIST_SQL} WHERE o.agent_id = $1 ORDER BY o.placed_at DESC LIMIT 200`, [req.user.id]);
  res.json(rows.map(({ shop_earning, commission_amount, platform_income, franchise_earning, hq_earning, ...r }) => r));
});

agentRouter.get('/orders/:id', async (req, res) => {
  res.json(await loadOrder(Number(req.params.id) || 0, { role: 'agent', id: req.user.id }));
});

agentRouter.get('/reports', async (req, res) => {
  const { from, to } = dateRange(req.query);
  const [{ s }, { rows: daily }, bal, { rows: payouts }, { rows: deposits }] = await Promise.all([
    one('SELECT fn_report_summary(NULL, NULL, $1, $2, $3) AS s', [req.user.id, from, to]),
    query('SELECT day, delivered, agent_earnings FROM fn_report_daily(NULL, NULL, $1, $2, $3)', [req.user.id, from, to]),
    one(`SELECT deliveries, earnings, distance_km, rating, cash_collected_all_time, cash_deposited_all_time, cash_in_hand, earned_all_time, paid_all_time, balance_due
           FROM fn_report_agents($1, $2, $3) WHERE agent_id = $4`, [req.user.franchise_id, from, to, req.user.id]),
    query(`SELECT id, amount, method, reference, note, created_at FROM payouts WHERE party_type = 'agent' AND party_id = $1 ORDER BY created_at DESC LIMIT 50`, [req.user.id]),
    query(`SELECT id, amount, note, created_at FROM cash_deposits WHERE agent_id = $1 ORDER BY created_at DESC LIMIT 50`, [req.user.id]),
  ]);
  res.json({
    summary: { from, to, deliveries: s.delivered, earnings: s.agent_earnings, delivery_fees: s.delivery_fees, collected_total: s.collected_total, cash_orders: s.cash_orders, cash_collected: s.cash_collected, upi_orders: s.upi_orders, upi_collected: s.upi_collected, avg_delivery_minutes: s.avg_delivery_minutes, distance_km: bal?.distance_km ?? 0 },
    daily, settlement: bal, payouts, deposits,
  });
});

// Daily pooja flowers — monthly subscription (routes in ./subscriptions.js)
mountAgentSubs(agentRouter);
