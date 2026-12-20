// Independent check of every report against the raw orders.
//
// 1. Reads the raw rows (orders, order_items, payouts, cash_deposits) with plain SELECTs.
// 2. Recalculates every order's bill and money split in JavaScript, and every total for every scope.
// 3. Signs in to the API as head office, each city admin, each shop, each delivery partner and each customer,
//    and checks that what each app shows matches the recalculation to the paisa.
//
//   npm run verify:reports            (API must be running; works on any data, e.g. after npm run db:demo)
import { config } from '../src/config.js';
import { pool, query } from '../src/db.js';
import { PASSWORDS } from './demo-accounts.js';

const API = process.env.API_URL || `http://localhost:${config.port}`;
const results = [];
const r2 = (v) => Math.round(Number(v || 0) * 100) / 100;
const eq = (a, b) => r2(a) === r2(b);

function check(group, name, expected, actual) {
  const ok = typeof expected === 'number' || typeof actual === 'number' || /^-?\d+(\.\d+)?$/.test(String(expected)) ? eq(expected, actual) : expected === actual;
  results.push({ group, name, expected: typeof expected === 'number' ? r2(expected) : expected, actual: typeof actual === 'number' || /^-?\d+(\.\d+)?$/.test(String(actual)) ? r2(actual) : actual, ok });
  return ok;
}

async function call(path, token) {
  const res = await fetch(API + path, { headers: token ? { authorization: `Bearer ${token}` } : {} });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`GET ${path} → ${res.status} ${data.error || ''}`);
  return data;
}
async function login(path, body) {
  const res = await fetch(API + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json();
  if (!res.ok) throw new Error(`login ${path} ${JSON.stringify(body.email || body.phone)} → ${res.status} ${data.error}`);
  return data.token;
}

// ---------------------------------------------------------------------------
// Expected numbers, worked out here from raw rows
// ---------------------------------------------------------------------------
function aggregate(orders) {
  const d = orders.filter((o) => o.status === 'delivered');
  const sum = (rows, k) => rows.reduce((s, o) => s + Number(o[k]), 0);
  return {
    orders: orders.length,
    delivered: d.length,
    cancelled: orders.filter((o) => o.status === 'cancelled').length,
    rejected: orders.filter((o) => o.status === 'rejected').length,
    in_progress: orders.filter((o) => ['placed', 'accepted', 'ready', 'picked_up'].includes(o.status)).length,
    gross_sales: sum(d, 'total'),
    items_total: sum(d, 'items_total'),
    delivery_fees: sum(d, 'delivery_fee'),
    commission: sum(d, 'commission_amount'),
    shop_earnings: sum(d, 'shop_earning'),
    agent_earnings: sum(d, 'agent_earning'),
    platform_income: sum(d, 'platform_income'),
    franchise_earnings: sum(d, 'franchise_earning'),
    hq_earnings: sum(d, 'hq_earning'),
    collected_total: sum(d.filter((o) => o.payment_status === 'collected'), 'total'),
    cash_orders: d.filter((o) => o.collected_via === 'cash').length,
    cash_collected: sum(d.filter((o) => o.collected_via === 'cash'), 'total'),
    upi_orders: d.filter((o) => o.collected_via === 'upi').length,
    upi_collected: sum(d.filter((o) => o.collected_via === 'upi'), 'total'),
    upi_unverified: sum(d.filter((o) => o.collected_via === 'upi' && !o.upi_verified_at), 'total'),
  };
}
const MONEY_KEYS = ['gross_sales', 'items_total', 'delivery_fees', 'commission', 'shop_earnings', 'agent_earnings', 'platform_income', 'franchise_earnings', 'hq_earnings',
  'collected_total', 'cash_collected', 'upi_collected', 'upi_unverified'];
const COUNT_KEYS = ['orders', 'delivered', 'cancelled', 'rejected', 'in_progress', 'cash_orders', 'upi_orders'];
/** The money split exactly as the business rules say (independent of fn_money_split) */
function expectedSplit(o) {
  const comm = r2((Number(o.items_total) * Number(o.commission_pct)) / 100);
  const platform = r2(comm + Number(o.delivery_fee) - Number(o.agent_earning));
  const fr = o.delivery_fee_to === 'franchise'
    ? r2(r2((comm * Number(o.franchise_share_pct)) / 100) + Number(o.delivery_fee) - Number(o.agent_earning))   // city: its share of commission + whole delivery charge
    : r2((platform * Number(o.franchise_share_pct)) / 100);                                                       // shared: share of platform income
  return { comm, platform, fr, hq: r2(platform - fr) };
}
function compareSummary(group, exp, got, keys = [...COUNT_KEYS, ...MONEY_KEYS]) {
  for (const k of keys) check(group, k, exp[k], got[k]);
}

/**
 * Cash & UPI page (city admin / head office) for the whole 60-day range, by DELIVERY date.
 * Every rider row and the all-riders total recomputed from the order rows and cash deposits.
 */
async function checkCollections(group, token, path, scopeOrders, scopeAgents) {
  const from = (await query(`SELECT ((now() AT TIME ZONE 'Asia/Kolkata')::date - 59) AS d`)).rows[0].d;
  const to = (await query(`SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date AS d`)).rows[0].d;
  const col = await call(`${path}?from=${from}&to=${to}`, token);
  const del = scopeOrders.filter((o) => o.status === 'delivered' && o.dday >= from && o.dday <= to);
  const { rows: deps } = await query(`SELECT agent_id, amount, (created_at AT TIME ZONE 'Asia/Kolkata')::date AS day FROM cash_deposits`);
  const { rows: allDeps } = await query('SELECT agent_id, amount FROM cash_deposits');
  const { rows: allDel } = await query(`SELECT agent_id, total FROM orders WHERE status = 'delivered' AND collected_via = 'cash'`);
  const s = (rows, k = 'total') => rows.reduce((x, o) => x + Number(o[k]), 0);
  const ids = new Set(scopeAgents.map((a) => a.id));
  const cash = del.filter((o) => o.collected_via === 'cash'); const upi = del.filter((o) => o.collected_via === 'upi');
  const trips = (rows) => new Set(rows.map((o) => o.trip)).size;   // a combined order is one delivery
  check(group, 'all riders: deliveries', trips(del), col.totals.deliveries);
  check(group, 'all riders: cash', s(cash), col.totals.cash_amount);
  check(group, 'all riders: UPI', s(upi), col.totals.upi_amount);
  check(group, 'all riders: cash + UPI = total collected', s(del), r2(col.totals.cash_amount + col.totals.upi_amount));
  check(group, 'all riders: delivery charges', s(del, 'delivery_fee'), col.totals.delivery_fees);
  check(group, 'all riders: UPI not verified yet', s(upi.filter((o) => !o.upi_verified_at)), col.totals.upi_unverified_amount);
  check(group, 'all riders: cash handed over', s(deps.filter((d) => ids.has(d.agent_id) && d.day >= from && d.day <= to), 'amount'), col.totals.handed_over);
  check(group, 'order list = delivered orders', del.length, col.orders.length);
  let rowBad = 0;
  for (const r of col.riders) {
    const mine = del.filter((o) => o.agent_id === r.agent_id);
    const inHand = s(allDel.filter((o) => o.agent_id === r.agent_id)) - s(allDeps.filter((d) => d.agent_id === r.agent_id), 'amount');
    const ok = Number(r.deliveries) === trips(mine) && eq(r.cash_amount, s(mine.filter((o) => o.collected_via === 'cash'))) && eq(r.upi_amount, s(mine.filter((o) => o.collected_via === 'upi')))
      && eq(r.delivery_fees, s(mine, 'delivery_fee')) && eq(r.order_value, s(mine)) && eq(r.cash_in_hand, inHand)
      && Number(r.cash_orders) + Number(r.upi_orders) === trips(mine);
    if (!ok) { rowBad++; console.log(`  ${group}: rider ${r.code} row mismatch`, r); }
  }
  check(group, `${col.riders.length} rider rows (cash, UPI, charges, cash with rider)`, 0, rowBad);
}

async function main() {
  const today = (await query(`SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date AS d`)).rows[0].d;
  const from = (await query(`SELECT ((now() AT TIME ZONE 'Asia/Kolkata')::date - 59) AS d`)).rows[0].d;
  const range = `from=${from}&to=${today}`;

  const { rows: orders } = await query(
    `SELECT o.*, (o.placed_at AT TIME ZONE 'Asia/Kolkata')::date AS day FROM orders o WHERE (o.placed_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN $1 AND $2`, [from, today]);
  // combined orders: lead = the part with the delivery charge and rider pay; trip = one ride (all parts of a combined order)
  const { rows: allOrders } = await query(
    `SELECT o.*, (o.delivered_at AT TIME ZONE 'Asia/Kolkata')::date AS dday, (o.id = g.lead_order_id) AS is_lead,
            COALESCE(-o.group_id, o.id) AS trip,
            (SELECT sum(x.items_total) FROM orders x WHERE x.group_id = o.group_id AND x.status NOT IN ('cancelled','rejected')) AS group_items_total
       FROM orders o LEFT JOIN order_groups g ON g.id = o.group_id`);
  const { rows: items } = await query('SELECT * FROM order_items');
  const { rows: franchises } = await query('SELECT * FROM franchises ORDER BY id');
  const { rows: admins } = await query(`SELECT email, role, franchise_id FROM admins WHERE is_active AND email LIKE '%@phoolwala.test' ORDER BY franchise_id, role`);
  const { rows: shops } = await query('SELECT id, code, phone, shop_name, franchise_id, status FROM shops ORDER BY id');
  const { rows: agents } = await query('SELECT id, code, phone, name, franchise_id, status FROM agents ORDER BY id');
  const { rows: customers } = await query('SELECT id, phone, name FROM customers ORDER BY id');
  const { rows: payouts } = await query('SELECT * FROM payouts');
  const { rows: deposits } = await query('SELECT * FROM cash_deposits');
  const { rows: history } = await query('SELECT * FROM franchise_fee_history');
  console.log(`Checking ${allOrders.length} orders, ${franchises.length} cities, ${shops.length} shops, ${agents.length} partners, ${customers.length} customers (${from} → ${today})\n`);

  // --- 1. every order's bill and split ----------------------------------------------------------
  const f0 = (o) => franchises.find((x) => x.id === o.franchise_id);
  let bad = 0;
  for (const o of allOrders) {
    const lines = items.filter((i) => i.order_id === o.id);
    const lineOk = lines.every((l) => eq(Number(l.unit_price) * l.quantity, l.line_total));
    // pooja orders (agreed price): items_total = lines − bargain discount
    const itemsOk = eq(lines.reduce((s, l) => s + Number(l.line_total), 0) - Number(o.discount || 0), o.items_total)
      && (o.source === 'price_request' || Number(o.discount || 0) === 0);
    const totalOk = eq(Number(o.items_total) + Number(o.delivery_fee), o.total);
    const { comm, platform, fr, hq } = expectedSplit(o);
    const splitOk = eq(comm, o.commission_amount) && eq(Number(o.items_total) - comm, o.shop_earning) && eq(platform, o.platform_income)
      && eq(fr, o.franchise_earning) && eq(hq, o.hq_earning)
      && eq(Number(o.shop_earning) + Number(o.agent_earning) + Number(o.franchise_earning) + Number(o.hq_earning), o.total);
    const f = franchises.find((x) => x.id === o.franchise_id);
    // the fee on the order must be the city's fee at the time it was placed
    const changes = history.filter((h) => h.franchise_id === f.id && h.field === 'delivery_fee' && new Date(h.changed_at) > new Date(o.placed_at)).sort((a, b) => new Date(a.changed_at) - new Date(b.changed_at));
    const slabs = Array.isArray(f.delivery_fee_slabs) ? f.delivery_fee_slabs : [];
    // a combined order: the charge is worked out on the whole basket and sits on the lead part only
    const basketTotal = o.group_id ? Number(o.group_items_total ?? o.items_total) : Number(o.items_total);
    const slabFee = () => Number((slabs.find((x) => x.up_to == null || basketTotal <= Number(x.up_to)) || {}).fee);
    const slabsChanged = history.some((h) => h.franchise_id === f.id && h.field === 'delivery_fee_slabs' && new Date(h.changed_at) > new Date(o.placed_at));
    const feeThen = slabs.length && !slabsChanged ? slabFee() : changes.length ? Number(changes[0].old_value) : Number(f.delivery_fee);
    // pooja orders: the city team sets the delivery charge in its price (normally the slab charge)
    const groupPart = o.group_id && !o.is_lead;
    const feeOk = o.source === 'price_request' ? Number(o.delivery_fee) >= 0
      : groupPart ? Number(o.delivery_fee) === 0
      : o.group_id && ['cancelled', 'rejected'].includes(o.status) ? true          // a cancelled lead keeps its old numbers
      : eq(o.delivery_fee, feeThen);
    const payOk = o.status !== 'delivered'
      ? !o.collected_via && !o.upi_verified_at
      : (o.payment_status === 'collected' && ['cash', 'upi'].includes(o.collected_via) && o.delivered_at && o.picked_up_at && o.agent_id
         && (!o.upi_verified_at || o.collected_via === 'upi'));
    const modeOk = o.delivery_fee_to === f0(o).delivery_fee_to && eq(o.agent_earning, groupPart ? 0 : f0(o).agent_payout);
    const timeOk = !o.delivered_at || (new Date(o.placed_at) <= new Date(o.accepted_at) && new Date(o.accepted_at) <= new Date(o.picked_up_at) && new Date(o.picked_up_at) <= new Date(o.delivered_at));
    if (!(lineOk && itemsOk && totalOk && splitOk && feeOk && payOk && timeOk && modeOk)) {
      bad++;
      console.log(`  order ${o.order_no}: lines ${lineOk} items ${itemsOk} total ${totalOk} split ${splitOk} fee ${feeOk} (${o.delivery_fee} vs ${feeThen}) payment ${payOk} times ${timeOk} mode ${modeOk}`);
    }
  }
  check('Orders', `${allOrders.length} orders: bill, split, fee, delivery-charge mode, cash/UPI and timeline correct`, 0, bad);
  for (const f of franchises) {
    const fo = allOrders.filter((o) => o.franchise_id === f.id && o.status === 'delivered');
    if (!fo.length) continue;
    check('Orders', `${f.name}: delivery charge goes to`, f.delivery_fee_to, [...new Set(fo.map((o) => o.delivery_fee_to))].join(','));
    check('Orders', `${f.name}: city earning + head office = commission + delivery charges − partner pay`,
      r2(fo.reduce((x, o) => x + Number(o.commission_amount) + Number(o.delivery_fee) - Number(o.agent_earning), 0)),
      r2(fo.reduce((x, o) => x + Number(o.franchise_earning) + Number(o.hq_earning), 0)));
    if (f.delivery_fee_to === 'franchise') {
      check('Orders', `${f.name}: city keeps every delivery charge`, r2(fo.reduce((x, o) => x + Number(o.delivery_fee), 0)),
        r2(fo.reduce((x, o) => x + Number(o.franchise_earning) - r2(Number(o.commission_amount) * Number(o.franchise_share_pct) / 100) + Number(o.agent_earning), 0)));
      check('Orders', `${f.name}: head office gets ${100 - Number(f.franchise_share_pct)}% of commission only`,
        r2(fo.reduce((x, o) => x + Number(o.commission_amount) - r2(Number(o.commission_amount) * Number(o.franchise_share_pct) / 100), 0)),
        r2(fo.reduce((x, o) => x + Number(o.hq_earning), 0)));
    }
  }
  for (const f of franchises) {
    const fees = [...new Set(allOrders.filter((o) => o.franchise_id === f.id && o.source !== 'price_request' && !(o.group_id && !o.is_lead)).map((o) => r2(o.delivery_fee)))].sort((a, b) => a - b);
    const allowed = (f.delivery_fee_slabs?.length ? f.delivery_fee_slabs.map((x) => r2(x.fee)) : [r2(f.delivery_fee)]);
    check('Orders', `${f.name}: delivery fees used are the city's (${allowed.map((x) => `₹${x}`).join(' / ')})`, 'yes', fees.every((x) => allowed.includes(x)) ? 'yes' : `no: ${fees.join(',')}`);
  }

  // --- 2. head office ---------------------------------------------------------------------------
  const superT = await login('/api/auth/super/login', { email: process.env.SUPER_ADMIN_EMAIL, password: process.env.SUPER_ADMIN_PASSWORD });
  const all = aggregate(orders);
  const sr = await call(`/api/super/reports?${range}`, superT);
  compareSummary('Head office · all cities', all, sr.summary);
  const sd = await call(`/api/super/dashboard?${range}`, superT);
  compareSummary('Head office · dashboard', all, sd.range, ['orders', 'delivered', 'gross_sales', 'franchise_earnings', 'hq_earnings']);
  check('Head office · all cities', 'daily rows add up (sales)', all.gross_sales, sr.daily.reduce((s, d) => s + Number(d.gross_sales), 0));
  check('Head office · all cities', 'city rows add up (sales)', all.gross_sales, sr.franchises.reduce((s, f) => s + Number(f.gross_sales), 0));
  check('Head office · all cities', 'city rows add up (head office)', all.hq_earnings, sr.franchises.reduce((s, f) => s + Number(f.hq_earnings), 0));
  check('Head office · all cities', 'shop rows add up (shop earnings)', all.shop_earnings, sr.shops.reduce((s, x) => s + Number(x.shop_earning), 0));
  check('Head office · all cities', 'partner rows add up (partner pay)', all.agent_earnings, sr.agents.reduce((s, x) => s + Number(x.earnings), 0));
  check('Head office · all cities', 'shops + partners + franchises + head office = sales', all.gross_sales, all.shop_earnings + all.agent_earnings + all.franchise_earnings + all.hq_earnings);

  // per day, recomputed
  const days = [...new Set(orders.map((o) => o.day))];
  let dayBad = 0;
  for (const day of days) {
    const exp = aggregate(orders.filter((o) => o.day === day));
    const got = sr.daily.find((d) => d.day === day);
    if (!got || got.orders !== exp.orders || !eq(got.gross_sales, exp.gross_sales) || !eq(got.hq_earnings, exp.hq_earnings)) dayBad++;
  }
  check('Head office · all cities', `${days.length} days match day by day`, 0, dayBad);

  // --- 3. each city: head office view with filter + the city admin's own view --------------------
  for (const f of franchises) {
    const fo = orders.filter((o) => o.franchise_id === f.id);
    const exp = aggregate(fo);
    const viaSuper = await call(`/api/super/reports?${range}&franchise_id=${f.id}`, superT);
    compareSummary(`${f.name} · head office filter`, exp, viaSuper.summary);
    const row = sr.franchises.find((x) => x.franchise_id === f.id);
    compareSummary(`${f.name} · head office city row`, exp, { ...row, franchise_earnings: row.franchise_earnings }, ['orders', 'delivered', 'gross_sales', 'platform_income', 'franchise_earnings', 'hq_earnings']);
    for (const a of admins.filter((x) => x.franchise_id === f.id)) {
      const t = await login('/api/auth/admin/login', { email: a.email, password: a.role === 'manager' ? PASSWORDS.admin : PASSWORDS.staff });
      const ar = await call(`/api/admin/reports?${range}`, t);
      compareSummary(`${f.name} · city admin (${a.role})`, exp, ar.summary);
      check(`${f.name} · city admin (${a.role})`, 'only own city\'s shops listed', shops.filter((s) => s.franchise_id === f.id).length, ar.shops.length);
      const dash = await call('/api/admin/dashboard', t);
      const todayExp = aggregate(fo.filter((o) => o.day === today));
      compareSummary(`${f.name} · city admin dashboard (today)`, todayExp, dash.today, ['orders', 'delivered', 'gross_sales', 'franchise_earnings']);
      if (a.role !== 'manager') continue;   // settlements are the same for every admin of the city; checked once with the manager
      const sett = await call('/api/admin/settlements', t);
      for (const s of sett.shops) {
        const earned = allOrders.filter((o) => o.shop_id === s.shop_id && o.status === 'delivered').reduce((x, o) => x + Number(o.shop_earning), 0);
        const paid = payouts.filter((p) => p.party_type === 'shop' && p.party_id === s.shop_id).reduce((x, p) => x + Number(p.amount), 0);
        check(`${f.name} · settlements`, `${s.code} balance due = earned − paid`, earned - paid, s.balance_due);
      }
      for (const g of sett.agents) {
        const collected = allOrders.filter((o) => o.agent_id === g.agent_id && o.status === 'delivered' && o.collected_via === 'cash').reduce((x, o) => x + Number(o.total), 0);
        const dep = deposits.filter((d) => d.agent_id === g.agent_id).reduce((x, d) => x + Number(d.amount), 0);
        const earned = allOrders.filter((o) => o.agent_id === g.agent_id && o.status === 'delivered').reduce((x, o) => x + Number(o.agent_earning), 0);
        const paid = payouts.filter((p) => p.party_type === 'agent' && p.party_id === g.agent_id).reduce((x, p) => x + Number(p.amount), 0);
        check(`${f.name} · settlements`, `${g.code} cash in hand = cash collected − handed over (UPI excluded)`, collected - dep, g.cash_in_hand);
        check(`${f.name} · settlements`, `${g.code} balance due = earned − paid`, earned - paid, g.balance_due);
      }
      await checkCollections(`${f.name} · Cash & UPI page`, t, '/api/admin/collections', allOrders.filter((o) => o.franchise_id === f.id), agents.filter((x) => x.franchise_id === f.id));

    }
  }

  await checkCollections('Head office · Cash & UPI page (all cities)', superT, '/api/super/collections', allOrders, agents);

  // --- 4. every shop in the shop app -----------------------------------------------------------
  for (const s of shops.filter((x) => x.status === 'approved')) {
    const t = await login('/api/auth/shop/login', { phone: s.phone, password: PASSWORDS.shop });
    const rep = await call(`/api/shop/reports?${range}`, t);
    const exp = aggregate(orders.filter((o) => o.shop_id === s.id));
    compareSummary(`Shop app · ${s.code}`, exp, rep.summary, ['orders', 'delivered', 'cancelled', 'rejected', 'items_total', 'commission', 'shop_earnings']);
    const earned = allOrders.filter((o) => o.shop_id === s.id && o.status === 'delivered').reduce((x, o) => x + Number(o.shop_earning), 0);
    const paid = payouts.filter((p) => p.party_type === 'shop' && p.party_id === s.id).reduce((x, p) => x + Number(p.amount), 0);
    check(`Shop app · ${s.code}`, 'paid so far', paid, rep.settlement.paid_all_time);
    check(`Shop app · ${s.code}`, 'still to be paid', earned - paid, rep.settlement.balance_due);
    const sf = franchises.find((x) => x.id === s.franchise_id);
    const dShop = orders.filter((o) => o.shop_id === s.id && o.status === 'delivered');
    check(`Shop app · ${s.code}`, `commission = ${Number(sf.commission_pct)}% of item sales`, r2(dShop.reduce((x, o) => x + r2(Number(o.items_total) * Number(sf.commission_pct) / 100), 0)), rep.summary.commission);
  }

  // --- 5. every delivery partner in the partner app ----------------------------------------------
  for (const g of agents.filter((x) => x.status === 'approved')) {
    const t = await login('/api/auth/agent/login', { phone: g.phone, password: PASSWORDS.agent });
    const rep = await call(`/api/agent/reports?${range}`, t);
    const mine = orders.filter((o) => o.agent_id === g.id);
    const exp = aggregate(mine);
    // a combined order (several shops) is one delivery for the rider
    exp.delivered = new Set(mine.filter((o) => o.status === 'delivered').map((o) => (o.group_id ? -o.group_id : o.id))).size;
    check(`Partner app · ${g.code}`, 'deliveries', exp.delivered, rep.summary.deliveries);
    check(`Partner app · ${g.code}`, 'earnings', exp.agent_earnings, rep.summary.earnings);
    const gf = franchises.find((x) => x.id === g.franchise_id);
    check(`Partner app · ${g.code}`, `earnings = ₹${Number(gf.agent_payout)} × deliveries (${gf.delivery_fee_to === 'franchise' ? 'salaried rider' : 'freelance'})`, exp.delivered * Number(gf.agent_payout), rep.summary.earnings);
    check(`Partner app · ${g.code}`, 'cash collected (cash only)', exp.cash_collected, rep.summary.cash_collected);
    check(`Partner app · ${g.code}`, 'UPI received', exp.upi_collected, rep.summary.upi_collected);
    check(`Partner app · ${g.code}`, 'cash orders + UPI orders = deliveries', exp.delivered, Number(rep.summary.cash_orders) + Number(rep.summary.upi_orders));
    const collected = allOrders.filter((o) => o.agent_id === g.id && o.status === 'delivered' && o.collected_via === 'cash').reduce((x, o) => x + Number(o.total), 0);
    const dep = deposits.filter((d) => d.agent_id === g.id).reduce((x, d) => x + Number(d.amount), 0);
    check(`Partner app · ${g.code}`, 'cash in hand (UPI never sits with the rider)', collected - dep, rep.settlement.cash_in_hand);
    // home screen "Today" card
    const feed = await call('/api/agent/feed', t);
    const td = allOrders.filter((o) => o.agent_id === g.id && o.status === 'delivered' && o.dday === today);
    const tsum = (rows) => rows.reduce((x, o) => x + Number(o.total), 0);
    check(`Partner app · ${g.code}`, 'today: deliveries (combined order = one trip)', new Set(td.map((o) => (o.group_id ? -o.group_id : o.id))).size, Number(feed.today.deliveries));
    check(`Partner app · ${g.code}`, 'today: cash', tsum(td.filter((o) => o.collected_via === 'cash')), feed.today.cash_amount);
    check(`Partner app · ${g.code}`, 'today: UPI', tsum(td.filter((o) => o.collected_via === 'upi')), feed.today.upi_amount);
    check(`Partner app · ${g.code}`, 'today: delivery charges', td.reduce((x, o) => x + Number(o.delivery_fee), 0), feed.today.delivery_fees);
    check(`Partner app · ${g.code}`, 'today: cash to hand over', collected - dep, feed.today.cash_in_hand);
  }

  // --- 6. every customer's order list ------------------------------------------------------------
  for (const c of customers) {
    const t = await login('/api/auth/customer/login', { phone: c.phone, password: PASSWORDS.customer });
    const list = await call('/api/customer/orders', t);
    const mine = allOrders.filter((o) => o.customer_id === c.id);
    check(`Customer app · ${c.phone}`, 'orders listed (a combined order once)', new Set(mine.map((o) => (o.group_id ? -o.group_id : o.id))).size, list.length);
    // a combined order shows the parts still going; when every part was called off, the whole order
    const live = (o) => !['cancelled', 'rejected'].includes(o.status);
    const billOf = (o) => { if (!o.group_id) return Number(o.total); const g = mine.filter((x) => x.group_id === o.group_id); if (o.id !== Math.min(...g.map((x) => x.id))) return 0; return (g.some(live) ? g.filter(live) : g).reduce((s, x) => s + Number(x.total), 0); };
    check(`Customer app · ${c.phone}`, 'total of all bills', mine.reduce((s, o) => s + billOf(o), 0), list.reduce((s, o) => s + Number(o.total), 0));
    check(`Customer app · ${c.phone}`, 'no commission or split shown', 'hidden', list.some((o) => 'commission_amount' in o || 'hq_earning' in o) ? 'shown' : 'hidden');
  }

  // --- 7. daily-flower subscriptions: every plan's mornings, and every report about them ------------
  const { rows: subs } = await query(`SELECT s.*, (s.activated_at AT TIME ZONE 'Asia/Kolkata')::date AS aday, (s.closed_at AT TIME ZONE 'Asia/Kolkata')::date AS cday FROM subscriptions s ORDER BY id`);
  const { rows: drops } = await query('SELECT * FROM subscription_deliveries');
  const { rows: subPays } = await query(`SELECT p.*, (p.created_at AT TIME ZONE 'Asia/Kolkata')::date AS pday FROM subscription_shop_payouts p`);
  const ymd = (d) => (d instanceof Date ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` : String(d).slice(0, 10));
  const T = ymd(today);
  const F30 = ymd(new Date(Date.parse(`${T}T00:00:00Z`) - 29 * 86400000).toISOString());
  const inR = (d) => d && ymd(d) >= F30 && ymd(d) <= T;
  let badSubs = 0;
  for (const sb of subs) {
    const mine = drops.filter((d) => d.subscription_id === sb.id);
    const counted = mine.filter((d) => d.status !== 'skipped');
    const started = ['active', 'completed', 'stopped'].includes(sb.status);
    const dowOk = mine.every((d) => sb.days_of_week.includes(new Date(`${ymd(d.day)}T00:00:00Z`).getUTCDay() || 7));
    const countOk = !started ? mine.length === 0 : counted.length === sb.deliveries_planned;
    const endOk = !started || sb.status === 'stopped' || ymd(sb.end_date) === mine.map((d) => ymd(d.day)).sort().at(-1);
    const moneyOk = !sb.price || Number(sb.shop_pack_price) * sb.deliveries_planned <= Number(sb.price);
    const payOk = !started || (sb.pay_method && sb.activated_at);
    const pastOk = mine.every((d) => ymd(d.day) >= T || !['planned', 'packed'].includes(d.status));
    if (!(dowOk && countOk && endOk && moneyOk && payOk && pastOk)) {
      badSubs++;
      console.log(`  plan ${sb.sub_no}: weekdays ${dowOk} count ${countOk} end ${endOk} money ${moneyOk} paid ${payOk} past ${pastOk}`);
    }
  }
  check('Subscriptions', `${subs.length} plans: mornings on the chosen weekdays, one per planned day (+ skipped days at the end), shop money ≤ price`, 0, badSubs);
  const subExpect = (fidX) => {
    const S = subs.filter((x) => fidX == null || x.franchise_id === fidX);
    const ids = new Set(S.map((x) => x.id));
    const D = drops.filter((d) => ids.has(d.subscription_id));
    const paid = S.filter((x) => x.activated_at && inR(x.aday));
    const sum = (rows, k) => rows.reduce((t, r) => t + Number(r[k] || 0), 0);
    const delivered = D.filter((d) => d.status === 'delivered');
    const P = subPays.filter((p) => fidX == null || p.franchise_id === fidX);
    return {
      active: S.filter((x) => x.status === 'active').length, requested: S.filter((x) => x.status === 'requested').length,
      activated: paid.length, collected: sum(paid, 'price'), collected_upi: sum(paid.filter((x) => x.pay_method === 'upi'), 'price'),
      collected_cash: sum(paid.filter((x) => x.pay_method === 'cash'), 'price'),
      refunds: sum(S.filter((x) => x.status === 'stopped' && inR(x.cday)), 'refund_amount'),
      packs_delivered: delivered.filter((d) => inR(d.day)).length, packs_skipped: D.filter((d) => d.status === 'skipped' && inR(d.day)).length,
      packs_missed: D.filter((d) => d.status === 'missed' && inR(d.day)).length,
      shop_cost: sum(delivered.filter((d) => inR(d.day)), 'shop_amount'), shop_paid: sum(P.filter((p) => inR(p.pday)), 'amount'),
      shop_due: sum(delivered, 'shop_amount') - sum(P, 'amount'),
    };
  };
  const subRange = `from=${F30}&to=${T}`;
  const cmpSubs = (group, exp, got) => { for (const k of Object.keys(exp)) check(group, `subscriptions: ${k.replace(/_/g, ' ')}`, exp[k], got[k]); };
  const hqSub = await call(`/api/super/subscriptions-report?${subRange}`, superT);
  cmpSubs('Head office · subscriptions', subExpect(null), hqSub.summary);
  for (const f of franchises) {
    const exp = subExpect(f.id);
    const row = hqSub.cities.find((c) => c.id === f.id);
    for (const k of ['active', 'activated', 'collected', 'packs_delivered', 'shop_cost', 'shop_due']) check('Head office · subscriptions', `${f.code} by city: ${k.replace(/_/g, ' ')}`, exp[k], row?.[k]);
    const a = admins.find((x) => x.franchise_id === f.id && x.role === 'manager');
    if (!a) continue;
    const t = await login('/api/auth/admin/login', { email: a.email, password: PASSWORDS.admin });
    const rep = await call(`/api/admin/subscriptions-report?${subRange}`, t);
    cmpSubs(`City admin · ${f.code} · subscriptions`, exp, rep.summary);
    check(`City admin · ${f.code} · subscriptions`, 'shop dues table adds up to "still due"', exp.shop_due, rep.shops.reduce((x, r) => x + Number(r.due), 0));
    const list = await call('/api/admin/subscriptions?tab=all', t);
    check(`City admin · ${f.code} · subscriptions`, 'plans listed', subs.filter((x) => x.franchise_id === f.id).length, list.subscriptions.length);
  }
  for (const sh of shops.filter((x) => x.status === 'approved' && drops.some((d) => d.shop_id === x.id))) {
    const t = await login('/api/auth/shop/login', { phone: sh.phone, password: PASSWORDS.shop });
    const got = (await call('/api/shop/subscription-packs', t)).totals;
    const mine = drops.filter((d) => d.shop_id === sh.id && d.status === 'delivered');
    const earned = mine.reduce((x, d) => x + Number(d.shop_amount), 0);
    const paidTo = subPays.filter((p) => p.shop_id === sh.id).reduce((x, p) => x + Number(p.amount), 0);
    check(`Shop app · ${sh.code} · daily packs`, 'packs delivered', mine.length, got.delivered);
    check(`Shop app · ${sh.code} · daily packs`, 'earned', earned, got.earned);
    check(`Shop app · ${sh.code} · daily packs`, 'due', earned - paidTo, got.due);
  }
  for (const c of customers.filter((x) => subs.some((sb) => sb.customer_id === x.id))) {
    const t = await login('/api/auth/customer/login', { phone: c.phone, password: PASSWORDS.customer });
    const list = await call('/api/customer/subscriptions', t);
    check(`Customer app · ${c.phone} · plans`, 'plans listed', subs.filter((x) => x.customer_id === c.id).length, list.length);
    check(`Customer app · ${c.phone} · plans`, 'shop money per pack hidden', 'hidden', list.some((x) => 'shop_pack_price' in x) ? 'shown' : 'hidden');
  }

  // --- report ----------------------------------------------------------------------------------
  const groups = [...new Set(results.map((r) => r.group))];
  const table = groups.map((g) => {
    const rows = results.filter((r) => r.group === g);
    return { area: g, checks: rows.length, passed: rows.filter((r) => r.ok).length, result: rows.every((r) => r.ok) ? 'PASS' : 'FAIL' };
  });
  console.table(table);
  const failed = results.filter((r) => !r.ok);
  if (failed.length) { console.log('\nFailed checks:'); console.table(failed); }
  console.log(`\n${results.length - failed.length} / ${results.length} checks passed`);
  console.log(`Totals (${from} → ${today}): ${all.orders} orders, ${all.delivered} delivered, sales ₹${r2(all.gross_sales)} = shops ₹${r2(all.shop_earnings)} + partners ₹${r2(all.agent_earnings)} + franchises ₹${r2(all.franchise_earnings)} + head office ₹${r2(all.hq_earnings)}`);
  if (process.argv.includes('--json')) console.log(JSON.stringify({ table, totals: all, failed }, null, 2));
  if (failed.length) process.exitCode = 1;
}

main().catch((e) => { console.error(`✗ ${e.message}`); process.exitCode = 1; }).finally(() => pool.end());
