// Customer side of "Get a price for your pooja" (pooja price requests with bargaining)
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { query } from '../db.js';
import { parse, notFound } from '../lib/errors.js';
import { requireCustomer } from '../middleware/auth.js';
import {
  listTemplates, requestSchema, createRequest, loadRequest, forCustomer, expireOld,
  customerCounter, customerAccept, customerCancel,
} from '../services/priceRequests.js';

const router = Router();
const sendLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many price requests. Please try again later.' } });

/** Ready-made pooja lists (Ayyappa Padi Pooja, Satyanarayana Vratham …) */
router.get('/pooja-lists', async (_req, res) => {
  const lists = await listTemplates();
  res.json(lists.map(({ created_at, updated_at, items, ...t }) => t));
});

router.get('/me/price-requests', requireCustomer, async (req, res) => {
  await expireOld();
  const { rows } = await query(
    `SELECT r.id, r.request_number, r.title, r.pooja_date, r.slot_label, r.status, r.current_amount, r.customer_amount, r.is_final,
            r.expires_at, r.order_id, o.order_number, r.created_at, r.updated_at, t.icon
       FROM price_requests r LEFT JOIN orders o ON o.id = r.order_id LEFT JOIN pooja_templates t ON t.id = r.template_id
      WHERE r.customer_id = $1 ORDER BY r.created_at DESC LIMIT 50`,
    [req.customer.id],
  );
  res.json(rows);
});

router.post('/me/price-requests', requireCustomer, sendLimiter, async (req, res) => {
  const b = parse(requestSchema, req.body);
  res.status(201).json(forCustomer(await createRequest(req.customer.id, b)));
});

async function mine(req) {
  await expireOld();
  const r = await loadRequest({ query }, Number(req.params.id));
  if (!r || r.customer_id !== req.customer.id) throw notFound('Price request not found');
  return r;
}

router.get('/me/price-requests/:id', requireCustomer, async (req, res) => {
  res.json(forCustomer(await mine(req)));
});

router.post('/me/price-requests/:id/counter', requireCustomer, async (req, res) => {
  const b = parse(z.object({ amount: z.coerce.number().positive().max(10000000), message: z.string().trim().max(300).optional() }), req.body);
  await mine(req);
  res.json(forCustomer(await customerCounter(req.customer.id, Number(req.params.id), b)));
});

router.post('/me/price-requests/:id/accept', requireCustomer, async (req, res) => {
  const b = parse(z.object({
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    slot_id: z.coerce.number().int().positive().optional(),
  }), req.body || {});
  await mine(req);
  res.json(forCustomer(await customerAccept(req.customer.id, Number(req.params.id), b)));
});

router.post('/me/price-requests/:id/cancel', requireCustomer, async (req, res) => {
  const b = parse(z.object({ reason: z.string().trim().max(300).optional() }), req.body || {});
  await mine(req);
  res.json(forCustomer(await customerCancel(req.customer.id, Number(req.params.id), b.reason)));
});

export default router;
