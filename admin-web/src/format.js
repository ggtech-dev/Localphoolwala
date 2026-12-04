const TZ = 'Asia/Kolkata';

/** ₹1,299 or ₹1,299.50 — Indian digit grouping */
export function inr(value) {
  const n = Number(value || 0);
  const hasPaise = Math.round(n * 100) % 100 !== 0;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: hasPaise ? 2 : 0,
    maximumFractionDigits: hasPaise ? 2 : 0,
  }).format(n);
}

function toDate(d) {
  if (!d) return null;
  return typeof d === 'string' && d.length === 10 ? new Date(`${d}T12:00:00+05:30`) : new Date(d);
}

export const fmtDate = (d, opts = {}) =>
  new Intl.DateTimeFormat('en-IN', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short', ...opts }).format(toDate(d));

export const fmtTime = (d) => new Intl.DateTimeFormat('en-IN', { timeZone: TZ, hour: 'numeric', minute: '2-digit' }).format(toDate(d));

export const fmtDateTime = (d) =>
  new Intl.DateTimeFormat('en-IN', { timeZone: TZ, day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(toDate(d));

export function addDays(dateStr, n) {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function dayLabel(dateStr, today) {
  if (dateStr === today) return 'Today';
  if (dateStr === addDays(today, 1)) return 'Tomorrow';
  return fmtDate(dateStr, { weekday: 'short', day: 'numeric', month: 'short' });
}

const UNIT_NAMES = {
  piece: ['piece', 'pieces'], stem: ['stem', 'stems'], bunch: ['bunch', 'bunches'], garland: ['garland', 'garlands'],
  string: ['string', 'strings'], set: ['set', 'sets'], basket: ['basket', 'baskets'], kg: ['kg', 'kg'], box: ['box', 'boxes'],
  dozen: ['dozen', 'dozen'], pack: ['pack', 'packs'], tray: ['tray', 'trays'], metre: ['metre', 'metres'],
};

export function unitName(unit, qty = 1) {
  const n = UNIT_NAMES[unit] || [unit, unit];
  return Number(qty) === 1 ? n[0] : n[1];
}

export function qtyText(qty, unit) {
  const q = Number(qty);
  // Weights: 0.25 kg → "250 g", 1.5 kg → "1.5 kg"
  if (unit === 'kg') return q < 1 ? `${Math.round(q * 1000)} g` : `${Number(q.toFixed(2))} kg`;
  return `${Number.isInteger(q) ? q : q.toFixed(2).replace(/0$/, '')} ${unitName(unit, q)}`;
}

export const STATUS_TEXT = {
  placed: 'Order Placed',
  accepted: 'Order Received',
  preparing: 'Order Preparing',
  out_for_delivery: 'Out for Delivery',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
  rejected: 'Not accepted',
};

export const PAYMENT_TEXT = {
  pending: 'Payment pending',
  awaiting_verification: 'Verifying payment',
  paid: 'Paid',
  refund_pending: 'Refund pending',
  refunded: 'Refunded',
  failed: 'Payment failed',
};
