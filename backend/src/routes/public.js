import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db.js';
import { parse, notFound, badRequest } from '../lib/errors.js';
import { getSettings, enabledPaymentMethods } from '../lib/settings.js';
import { todayIST, isValidDateStr, addDays } from '../lib/time.js';
import { PRODUCT_SELECT, toPublicProduct, getProductDetail, isFruitsEnabled } from '../services/catalog.js';
import { getDeliveryOptions, findAreaByPincode, publicArea } from '../services/delivery.js';
import { priceCart, stripInternal, cartItemSchema } from '../services/orders.js';
import { optionalCustomer } from '../middleware/auth.js';

const router = Router();

function dateParam(v) {
  return isValidDateStr(v) ? v : todayIST();
}

router.get('/health', async (_req, res) => {
  await query('SELECT 1');
  res.json({ ok: true, time: new Date().toISOString(), today_ist: todayIST() });
});

/** Store info, enabled departments (Fruits tab only when enabled) and payment methods */
router.get('/config', async (_req, res) => {
  const settings = await getSettings();
  const { rows: departments } = await query('SELECT code, name, name_te FROM departments WHERE is_enabled ORDER BY sort_order');
  const { rows: closed } = await query('SELECT closed_date, reason FROM delivery_closed_dates WHERE closed_date >= $1 ORDER BY closed_date', [todayIST()]);
  res.json({
    store: settings.store,
    hours: settings.hours,
    max_days_ahead: settings.ordering.max_days_ahead,
    departments,
    payment_methods: enabledPaymentMethods(settings).map(({ code, label, upi_id, payee_name, instructions }) => ({
      code, label, upi_id, payee_name, instructions,
    })),
    closed_dates: closed,
    offers: { first_order_free_delivery: settings.ordering.first_order_free_delivery !== false },
    today: todayIST(),
    timezone: 'Asia/Kolkata',
    currency: 'INR',
  });
});

router.get('/categories', async (req, res) => {
  const department = req.query.department === 'fruits' ? 'fruits' : 'flowers';
  const { rows } = await query(
    `SELECT c.id, c.slug, c.name, c.name_te, c.description, c.icon, c.image_url, c.is_purpose, c.show_on_home,
            (SELECT COUNT(*) FROM product_categories pc JOIN products p ON p.id = pc.product_id
              WHERE pc.category_id = c.id AND p.is_active AND p.deleted_at IS NULL)::int AS product_count
       FROM categories c JOIN departments d ON d.code = c.department
      WHERE c.department = $1 AND c.is_visible AND d.is_enabled
      ORDER BY c.sort_order, c.name`,
    [department],
  );
  res.json(rows);
});

router.get('/categories/:slug', async (req, res) => {
  const { rows } = await query(
    `SELECT c.id, c.slug, c.name, c.name_te, c.description, c.icon, c.department
       FROM categories c JOIN departments d ON d.code = c.department
      WHERE c.slug = $1 AND c.is_visible AND d.is_enabled`,
    [req.params.slug],
  );
  if (!rows[0]) throw notFound('Category not found');
  res.json(rows[0]);
});

/** Active festival / seasonal collections with their products */
router.get('/collections', async (req, res) => {
  const date = dateParam(req.query.date);
  const { rows: cols } = await query(
    `SELECT id, slug, name, name_te, description, starts_on, ends_on FROM collections
      WHERE is_active AND (starts_on IS NULL OR starts_on <= $1) AND (ends_on IS NULL OR ends_on >= $1)
      ORDER BY sort_order, id`,
    [date],
  );
  if (!cols.length) return res.json([]);
  const fruitsEnabled = await isFruitsEnabled();
  const { rows: prods } = await query(
    `${PRODUCT_SELECT.replace('SELECT p.id,', 'SELECT cp.collection_id, p.id,')}
       JOIN collection_products cp ON cp.product_id = p.id
      WHERE cp.collection_id = ANY($2::int[]) AND p.deleted_at IS NULL AND p.is_active AND d.is_enabled
      ORDER BY p.sort_order, p.name`,
    [date, cols.map((c) => c.id)],
  );
  res.json(
    cols.map((c) => ({
      ...c,
      products: prods
        .filter((p) => p.collection_id === c.id && !(p.includes_fruits && !fruitsEnabled))
        .map((p) => toPublicProduct(p, date, fruitsEnabled)),
    })),
  );
});

/** Product listing with search and filters */
router.get('/products', async (req, res) => {
  const q = parse(
    z.object({
      department: z.enum(['flowers', 'fruits']).optional(),
      category: z.string().max(80).optional(),
      q: z.string().max(80).optional(),
      tag: z.string().max(40).optional(),
      color: z.string().max(30).optional(),
      min_price: z.coerce.number().min(0).optional(),
      max_price: z.coerce.number().min(0).optional(),
      featured: z.enum(['1', 'true']).optional(),
      available_only: z.enum(['1', 'true']).optional(),
      combo: z.enum(['1', 'true']).optional(),
      sort: z.enum(['popular', 'price_asc', 'price_desc', 'name', 'new']).optional(),
      date: z.string().optional(),
      limit: z.coerce.number().int().min(1).max(200).optional(),
    }),
    req.query,
  );
  const date = dateParam(q.date);
  const fruitsEnabled = await isFruitsEnabled();
  const where = ['p.deleted_at IS NULL', 'p.is_active', 'd.is_enabled'];
  const params = [date];
  const add = (sql, v) => {
    params.push(v);
    where.push(sql.replace('?', `$${params.length}`));
  };
  if (!fruitsEnabled) where.push('NOT p.includes_fruits');
  if (q.department) add('p.department = ?', q.department);
  if (q.category) {
    add('p.id IN (SELECT pc.product_id FROM product_categories pc JOIN categories c ON c.id = pc.category_id WHERE c.slug = ? AND c.is_visible)', q.category);
  }
  if (q.q) {
    const term = `%${q.q.trim()}%`;
    params.push(term);
    const i = params.length;
    where.push(`(p.name ILIKE $${i} OR p.name_te ILIKE $${i} OR p.short_description ILIKE $${i} OR p.contents ILIKE $${i}
                OR EXISTS (SELECT 1 FROM unnest(p.occasion_tags) t WHERE t ILIKE $${i}))`);
  }
  if (q.tag) add('? = ANY(p.occasion_tags)', q.tag.toLowerCase());
  if (q.color) add('? = ANY(p.colors)', q.color.toLowerCase());
  if (q.min_price !== undefined) add('p.price >= ?', q.min_price);
  if (q.max_price !== undefined) add('p.price <= ?', q.max_price);
  if (q.featured) where.push('p.is_featured');
  if (q.combo) where.push('p.is_combo');

  const order = {
    popular: 'p.is_featured DESC, p.sort_order, p.name',
    price_asc: 'p.price ASC, p.name',
    price_desc: 'p.price DESC, p.name',
    name: 'p.name',
    new: 'p.created_at DESC',
  }[q.sort || 'popular'];

  const { rows } = await query(
    `${PRODUCT_SELECT} WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT ${q.limit || 120}`,
    params,
  );
  let products = rows.map((r) => toPublicProduct(r, date, fruitsEnabled));
  if (q.available_only) products = products.filter((p) => p.availability.available);
  // Available items first, keep requested order otherwise
  products.sort((a, b) => Number(b.availability.available) - Number(a.availability.available));
  res.json({ date, products });
});

router.get('/products/:slug', async (req, res) => {
  const date = dateParam(req.query.date);
  const product = await getProductDetail('slug', req.params.slug, date);
  if (!product) throw notFound('This product is not available');
  res.json({ date, product });
});

/** Filter values (tags and colours) for a department */
router.get('/filters', async (req, res) => {
  const department = req.query.department === 'fruits' ? 'fruits' : 'flowers';
  const { rows } = await query(
    `SELECT ARRAY(SELECT DISTINCT unnest(occasion_tags) FROM products WHERE department = $1 AND is_active AND deleted_at IS NULL ORDER BY 1) AS tags,
            ARRAY(SELECT DISTINCT unnest(colors) FROM products WHERE department = $1 AND is_active AND deleted_at IS NULL ORDER BY 1) AS colors`,
    [department],
  );
  res.json(rows[0]);
});

// ---------------- Delivery ----------------
/** Home page advertisement banners showing today (Admin → Home banners) */
router.get('/home-banners', async (_req, res) => {
  const { rows } = await query(
    `SELECT id, title, title_te, subtitle, subtitle_te, cta_label, link_url, images, theme, deity_image
       FROM home_banners
      WHERE is_active AND (starts_on IS NULL OR starts_on <= $1) AND (ends_on IS NULL OR ends_on >= $1)
      ORDER BY sort_order, id`,
    [todayIST()],
  );
  res.json(rows);
});

router.get('/delivery/areas', async (_req, res) => {
  const { rows } = await query('SELECT * FROM delivery_areas WHERE is_active ORDER BY city, name');
  res.json(rows.map((a) => ({ ...publicArea(a), pincodes: a.pincodes })));
});

router.get('/delivery/check', async (req, res) => {
  const pincode = String(req.query.pincode || '');
  if (!/^\d{6}$/.test(pincode)) throw badRequest('Enter a 6-digit pincode');
  const area = await findAreaByPincode({ query }, pincode);
  res.json(area ? { serviceable: true, area: publicArea(area) } : { serviceable: false, message: "Sorry, we don't deliver to this pincode yet." });
});

/** Bookable options for a pincode + date. lead_hours from the cart quote. */
router.get('/delivery/options', async (req, res) => {
  const q = parse(
    z.object({
      pincode: z.string().regex(/^\d{6}$/, 'Enter a 6-digit pincode'),
      date: z.string().optional(),
      lead_hours: z.coerce.number().int().min(0).max(240).optional(),
    }),
    req.query,
  );
  const opts = await getDeliveryOptions({ query }, { pincode: q.pincode, date: dateParam(q.date), leadTimeHours: q.lead_hours || 0 });
  res.json(opts);
});

/** Next N days with open/closed flag (for the date picker) */
// With ?pincode=&lead_hours= it also marks, for the next 14 days, whether any delivery time
// is still bookable (`available`), so the checkout can skip days that cannot work
// (e.g. an item that needs 24 hours' notice, or all slots full).
router.get('/delivery/dates', async (req, res) => {
  const q = parse(
    z.object({
      pincode: z.string().regex(/^\d{6}$/).optional(),
      lead_hours: z.coerce.number().int().min(0).max(240).optional(),
    }),
    req.query,
  );
  const settings = await getSettings();
  const today = todayIST();
  const days = Math.min(settings.ordering.max_days_ahead, 60);
  const { rows } = await query('SELECT closed_date, reason FROM delivery_closed_dates WHERE closed_date BETWEEN $1 AND $2', [today, addDays(today, days)]);
  const closed = new Map(rows.map((r) => [r.closed_date, r.reason]));
  const dates = [];
  for (let i = 0; i <= days; i++) {
    const d = addDays(today, i);
    dates.push({ date: d, closed: closed.has(d), reason: closed.get(d) || null });
  }
  if (q.pincode && (await findAreaByPincode({ query }, q.pincode))) {
    await Promise.all(dates.slice(0, 14).map(async (d) => {
      if (d.closed) { d.available = false; return; }
      const o = await getDeliveryOptions({ query }, { pincode: q.pincode, date: d.date, settings, leadTimeHours: q.lead_hours || 0 });
      d.available = Boolean(o.asap?.available || o.slots.some((s) => s.available));
    }));
  }
  res.json(dates);
});

// ---------------- Cart quote (works before sign-in) ----------------
router.post('/cart/quote', optionalCustomer, async (req, res) => {
  const body = parse(
    z.object({
      items: z.array(cartItemSchema).max(50),
      date: z.string().optional(),
      pincode: z.string().regex(/^\d{6}$/).optional(),
      delivery_type: z.enum(['asap', 'slot']).optional(),
    }),
    req.body,
  );
  const date = dateParam(body.date);
  if (!body.items.length) return res.json({ date, lines: [], problems: [], subtotal: '0.00', max_lead_hours: 0 });
  const priced = await priceCart({ query }, body.items, date);
  const out = {
    date,
    lines: stripInternal(priced.lines),
    problems: priced.problems,
    subtotal: priced.subtotal,
    max_lead_hours: priced.maxLeadHours,
    has_fruits: priced.hasFruits,
  };
  if (body.pincode) {
    const area = await findAreaByPincode({ query }, body.pincode);
    if (area) {
      // Fee, total and minimum-order check from PostgreSQL (fn_cart_totals)
      const { rows: [t] } = await query('SELECT * FROM fn_cart_totals($1::jsonb, $2, $3)', [JSON.stringify(priced.orderItems), area.id, body.delivery_type === 'asap']);
      out.area = publicArea(area);
      out.delivery_fee = t.delivery_fee;
      out.total = t.total;
      // First-order offer: free delivery once per mobile number (fn_first_order_free)
      if (req.customer) {
        const { rows: [f] } = await query('SELECT fn_first_order_free($1) AS free', [req.customer.id]);
        if (f.free) {
          out.first_order_free = true;
          out.delivery_fee = '0.00';
          out.total = t.subtotal;
        }
      }
      out.below_minimum = t.below_minimum;
    } else {
      out.area = null;
      out.area_message = "Sorry, we don't deliver to this pincode yet.";
    }
  }
  res.json(out);
});

export default router;
