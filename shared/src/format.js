// Formatting helpers (Indian rupees, India time, weights, statuses)

const inr0 = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
const inr2 = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2, maximumFractionDigits: 2 });
const num = new Intl.NumberFormat('en-IN');

/** ₹1,190 (whole rupees) or ₹86.80 (paise shown when present) */
export function money(v, { exact = false } = {}) {
  const n = Number(v || 0);
  if (exact || !Number.isInteger(Math.round(n * 100) / 100)) return inr2.format(n);
  return inr0.format(n);
}
export const fmtNum = (v) => num.format(Number(v || 0));
export function compact(v) {
  const n = Number(v || 0);
  if (Math.abs(n) >= 1e7) return `${(n / 1e7).toFixed(1).replace(/\.0$/, '')}Cr`;
  if (Math.abs(n) >= 1e5) return `${(n / 1e5).toFixed(1).replace(/\.0$/, '')}L`;
  if (Math.abs(n) >= 1e3) return `${(n / 1e3).toFixed(1).replace(/\.0$/, '')}K`;
  return String(Math.round(n));
}

const TZ = 'Asia/Kolkata';
export const fmtTime = (d) => (d ? new Date(d).toLocaleTimeString('en-IN', { timeZone: TZ, hour: 'numeric', minute: '2-digit' }) : '');
export const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { timeZone: TZ, day: 'numeric', month: 'short', year: 'numeric' }) : '');
export const fmtDay = (d) => (d ? new Date(`${String(d).slice(0, 10)}T00:00:00+05:30`).toLocaleDateString('en-IN', { timeZone: TZ, day: 'numeric', month: 'short' }) : '');
export const fmtDateTime = (d) => (d ? `${fmtDate(d)}, ${fmtTime(d)}` : '');
export function ago(d) {
  if (!d) return '';
  const s = Math.round((Date.now() - new Date(d).getTime()) / 1000);
  if (s < 45) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return fmtDate(d);
}
export function todayIST(offset = 0) {
  return new Date(Date.now() + 5.5 * 3600e3 + offset * 86400e3).toISOString().slice(0, 10);
}

/** Quantity of one line: weight items show grams/kg, others "2 × 12 stems" */
/** grams in one unit: loose weight items, or packs labelled "100 g" / "50 g"; null for everything else */
export function gramsOf(unitLabel, unitGrams) {
  if (Number(unitGrams) > 0) return Number(unitGrams);
  const m = /^\s*(\d+)\s*g\s*$/i.exec(unitLabel || '');
  return m ? Number(m[1]) : null;
}
/** quick amounts a customer can tap for a gram item: 250 g, 500 g, 1 kg, 2 kg (those the unit and the limit allow) */
export function weightPicks(unitLabel, unitGrams, maxQty = 50) {
  const g = gramsOf(unitLabel, unitGrams);
  if (!g) return [];
  return [250, 500, 1000, 2000].filter((t) => t > g && t % g === 0 && t / g <= maxQty).map((t) => ({ grams: t, qty: t / g, label: t >= 1000 ? `${t / 1000} kg` : `${t} g` }));
}
export function qtyLabel(qty, unitLabel, unitGrams) {
  unitGrams = gramsOf(unitLabel, unitGrams);
  if (unitGrams) {
    const g = qty * unitGrams;
    return g >= 1000 ? `${g % 1000 ? (g / 1000).toFixed(2).replace(/0+$/, '').replace(/\.$/, '') : g / 1000} kg` : `${g} g`;
  }
  return `${qty} × ${unitLabel}`;
}
/** "50 g", "½ kg", "1 kg" — the weight of one unit */
export const gramsText = (g) => (Number(g) === 500 ? '½ kg' : Number(g) >= 1000 && Number(g) % 1000 === 0 ? `${Number(g) / 1000} kg` : `${g} g`);
export const perUnit = (unitLabel, unitGrams) => (unitGrams ? `/ ${gramsText(unitGrams)}` : `/ ${unitLabel}`);
export const km = (v) => (v == null ? '' : Number(v) < 1 ? `${Math.round(Number(v) * 1000)} m` : `${Number(v).toFixed(1)} km`);

export const ORDER_STATUS = {
  placed: { label: 'Waiting for shop', tone: 'gold', icon: '🕒' },
  accepted: { label: 'Preparing', tone: 'blue', icon: '🌸' },
  ready: { label: 'Packed', tone: 'violet', icon: '📦' },
  picked_up: { label: 'On the way', tone: 'brand', icon: '🛵' },
  delivered: { label: 'Delivered', tone: 'green', icon: '✅' },
  cancelled: { label: 'Cancelled', tone: 'red', icon: '✕' },
  rejected: { label: 'Rejected by shop', tone: 'red', icon: '✕' },
};
export const DISPATCH_STATUS = {
  not_started: { label: '—', tone: '' },
  searching: { label: 'Finding partner', tone: 'gold' },
  assigned: { label: 'Partner assigned', tone: 'green' },
  no_agent: { label: 'No partner free', tone: 'red' },
  cancelled: { label: '—', tone: '' },
};
export const ACCOUNT_STATUS = {
  pending: { label: 'Pending review', tone: 'gold' },
  approved: { label: 'Approved', tone: 'green' },
  rejected: { label: 'Rejected', tone: 'red' },
  suspended: { label: 'Suspended', tone: 'dark' },
};
export const VEHICLES = { bike: 'Motorbike', scooter: 'Scooter', ev_scooter: 'Electric scooter', cycle: 'Bicycle' };
export const PAYMENT = { cod: 'Cash on delivery', upi_on_delivery: 'UPI on delivery' };
export const EVENT_LABEL = {
  placed: 'Order placed', accepted: 'Shop accepted', offered_to_partners: 'Sent to nearby delivery partners', no_partner_free: 'No delivery partner free',
  partner_declined: 'A partner declined', partner_assigned: 'Delivery partner assigned', ready: 'Packed and ready', picked_up: 'Picked up from shop',
  delivered: 'Delivered', cancelled: 'Cancelled', rejected: 'Rejected by shop',
};
export const initials = (name = '') => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';

/** Who keeps the delivery charge (per city, set by head office) */
export const DELIVERY_FEE_TO = {
  franchise: 'City keeps the whole delivery charge (own salaried riders)',
  shared: 'Freelance partners: partner pay per delivery, the rest shared',
};

/**
 * The same money split the database uses (fn_money_split), for previews in the consoles.
 *  franchise mode: city = commission × share% + delivery fee − partner pay ; HQ = the rest of the commission
 *  shared mode:    city = (commission + delivery fee − partner pay) × share% ; HQ = the rest
 */
export function moneySplit(items, fee, payout, commissionPct, sharePct, mode = 'shared') {
  const r = (v) => Math.round((Number(v) + Number.EPSILON) * 100) / 100;
  const comm = r((Number(items) * Number(commissionPct)) / 100);
  const platform = r(comm + Number(fee) - Number(payout));
  const city = mode === 'franchise' ? r(r((comm * Number(sharePct)) / 100) + Number(fee) - Number(payout)) : r((platform * Number(sharePct)) / 100);
  return { total: r(Number(items) + Number(fee)), commission: comm, shop: r(Number(items) - comm), partner: r(payout), platform, city, hq: r(platform - city) };
}

/** Delivery charge for a flowers total, the same rule as the database (fn_delivery_fee). Empty slabs = flat fee. */
export function deliveryFeeFor(itemsTotal, slabs, flatFee) {
  if (!Array.isArray(slabs) || !slabs.length) return Number(flatFee);
  const s = slabs.find((x) => x.up_to == null || Number(itemsTotal) <= Number(x.up_to));
  return Number((s || slabs[slabs.length - 1]).fee);
}

/** "₹29–₹69" for slabs, "₹50" for a flat fee */
export function feeRange(slabs, flatFee) {
  if (!Array.isArray(slabs) || !slabs.length) return money(flatFee);
  const fees = slabs.map((s) => Number(s.fee));
  const lo = Math.min(...fees); const hi = Math.max(...fees);
  return lo === hi ? money(lo) : `${money(lo)}–${money(hi)}`;
}

/** Rows for showing slabs: [{ label: 'Up to ₹250', fee: 29 }, { label: '₹251 – ₹500', fee: 39 }, …, { label: 'Above ₹1,000', fee: 69 }] */
export function slabRows(slabs) {
  if (!Array.isArray(slabs)) return [];
  return slabs.map((s, i) => {
    const prev = i ? Number(slabs[i - 1].up_to) : null;
    const label = s.up_to == null ? `Above ${money(prev ?? 0)}` : prev == null ? `Up to ${money(s.up_to)}` : `${money(prev + 1)} – ${money(s.up_to)}`;
    return { label, fee: Number(s.fee), up_to: s.up_to };
  });
}

/** Which slab an order falls in, in words: "orders up to ₹250" / "orders ₹251 – ₹500" / "orders above ₹1,000" */
export function slabFor(itemsTotal, slabs) {
  const rows = slabRows(slabs);
  const r = rows.find((x) => x.up_to == null || Number(itemsTotal) <= Number(x.up_to));
  return r ? `orders ${r.label.charAt(0).toLowerCase()}${r.label.slice(1)}` : '';
}
