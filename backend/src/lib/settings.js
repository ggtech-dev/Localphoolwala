import { query } from '../db.js';

export const DEFAULT_SETTINGS = {
  store: {
    name: 'LocalPhoolwala',
    tagline: 'Fresh flowers for every pooja, festival and celebration in Siddipet',
    support_phone: '+91 86886 87412',
    support_whatsapp: '+91 86886 87412',
    support_email: '',
    notice: '', // short message shown first in the shop's scrolling top strip (empty = none)
  },
  hours: { open_time: '06:00', close_time: '21:00' },
  ordering: {
    max_days_ahead: 30,
    max_orders_per_day: 200,
    asap_enabled: false, // express delivery off while one person delivers (Admin → Settings to switch on)
    asap_daily_capacity: 40,
    queue_now_hours: 4, // Delivery queue: orders due within this many hours are in "Now", the rest in "Later"
    low_stock_alert: true,
    first_order_free_delivery: true, // offer: free delivery on the first order, once per mobile number
  },
  // Order alerts on the owner's phone (services/ownerAlerts.js)
  alerts: {
    whatsapp_enabled: false, whatsapp_phone: '+91 86886 87412', whatsapp_apikey: '', // owner's WhatsApp
    telegram_enabled: false, telegram_bot_token: '', telegram_chat_ids: '',
    on_orders: true, on_price_requests: true, on_enquiries: true, on_reviews: true,
  },
  payments: {
    cod: { enabled: true, label: 'Cash on delivery' },
    upi: {
      enabled: true,
      label: 'UPI (pay manually)',
      upi_id: 'yourshop@upi',
      payee_name: 'LocalPhoolwala',
      instructions: 'Pay the order total to this UPI ID and enter the UTR / reference number. We confirm payment manually.',
    },
  },
};

/** Merge stored settings over defaults so new keys always exist */
export async function getSettings(client) {
  const runner = client || { query };
  const { rows } = await runner.query('SELECT key, value FROM settings');
  const merged = structuredClone(DEFAULT_SETTINGS);
  for (const row of rows) {
    merged[row.key] = { ...(merged[row.key] || {}), ...row.value };
    if (row.key === 'payments') {
      for (const m of Object.keys(DEFAULT_SETTINGS.payments)) {
        merged.payments[m] = { ...DEFAULT_SETTINGS.payments[m], ...(row.value[m] || {}) };
      }
    }
  }
  return merged;
}

export function enabledPaymentMethods(settings) {
  return Object.entries(settings.payments)
    .filter(([, v]) => v.enabled)
    .map(([code, v]) => ({ code, ...v }));
}
