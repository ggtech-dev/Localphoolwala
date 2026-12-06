// Alerts on the owner's phone — so no order is missed even when the admin page is closed.
// Two free channels, set up in Admin → Settings → "Order alerts on your phone":
//   • WhatsApp via CallMeBot (free, for your own number): https://www.callmebot.com/blog/free-api-whatsapp-messages/
//   • Telegram bot (free, official): make a bot with @BotFather, press Start in it, then "Find my chat" in the admin.
// Sending never blocks or breaks an order: every failure is only logged.
import { query } from '../db.js';
import { config } from '../config.js';
import { getSettings } from '../lib/settings.js';

const TIMEOUT_MS = 10000;
const rupees = (n) => `₹${Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const fmtDay = (d) => new Date(`${String(d).slice(0, 10)}T00:00:00+05:30`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });

/** https://admin.<domain> taken from CORS_ORIGINS, so alerts can link straight to the order */
function adminBase() {
  return config.corsOrigins.find((o) => /\/\/admin\./i.test(o)) || '';
}

const SECRET_KEYS = ['whatsapp_apikey', 'telegram_bot_token'];
/** Staff and managers see that a key is set, never the key itself */
export function maskAlertSecrets(alerts) {
  const out = { ...alerts };
  for (const k of SECRET_KEYS) out[k] = out[k] ? '••••••' : '';
  return out;
}

async function sendWhatsApp(a, text) {
  const phone = String(a.whatsapp_phone || '').replace(/[^\d]/g, '');
  const url = `https://api.callmebot.com/whatsapp.php?phone=${encodeURIComponent(phone)}&text=${encodeURIComponent(text)}&apikey=${encodeURIComponent(a.whatsapp_apikey)}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  const body = await res.text();
  // CallMeBot answers with a small HTML page: "Message queued…" when it worked, otherwise what went wrong
  const said = body.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  if (!res.ok || !/queued|sent/i.test(said)) throw new Error(`WhatsApp (CallMeBot) said: ${said.slice(0, 160) || res.status}`);
}

async function sendTelegram(a, text) {
  const ids = String(a.telegram_chat_ids || '').split(/[\s,]+/).filter(Boolean);
  if (!ids.length) throw new Error('Telegram: no chat ID yet — press Start in your bot, then "Find my chat"');
  for (const chatId of ids) {
    const res = await fetch(`https://api.telegram.org/bot${a.telegram_bot_token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const j = await res.json().catch(() => ({}));
    if (!j.ok) throw new Error(`Telegram said: ${j.description || res.status}`);
  }
}

/** Send one text to every channel that is switched on. Returns [{channel, ok, error}] (used by "Send test"). */
export async function sendOwnerAlert(text, alerts) {
  const a = alerts || (await getSettings()).alerts;
  const jobs = [];
  if (a.whatsapp_enabled && a.whatsapp_phone && a.whatsapp_apikey) jobs.push(['WhatsApp', sendWhatsApp(a, text)]);
  if (a.telegram_enabled && a.telegram_bot_token) jobs.push(['Telegram', sendTelegram(a, text)]);
  const results = await Promise.allSettled(jobs.map(([, p]) => p));
  return results.map((r, i) => {
    if (r.status === 'rejected') console.error(`[alerts] ${jobs[i][0]} failed:`, r.reason?.message || r.reason);
    return { channel: jobs[i][0], ok: r.status === 'fulfilled', error: r.status === 'rejected' ? String(r.reason?.message || r.reason) : null };
  });
}

/** Fire-and-forget wrapper: never throws, never slows the request that triggered it */
function fire(kind, build) {
  (async () => {
    const { alerts } = await getSettings();
    if (!alerts[kind]) return;
    if (!(alerts.whatsapp_enabled || alerts.telegram_enabled)) return;
    const text = await build();
    if (text) await sendOwnerAlert(text, alerts);
  })().catch((e) => console.error('[alerts]', e.message));
}

/** New order (shop checkout, accepted price request or quotation) */
export function alertNewOrder(orderId) {
  fire('on_orders', async () => {
    const { rows: [o] } = await query(
      `SELECT o.id, o.order_number, o.source, o.total, o.delivery_type, o.delivery_date, o.slot_label, o.payment_method,
              o.first_order_offer, o.address, o.customer_note,
              (SELECT string_agg(i.product_name || ' × ' || trim(to_char(i.quantity, 'FM999990.##')), ', ' ORDER BY i.id)
                 FROM order_items i WHERE i.order_id = o.id) AS items,
              (SELECT count(*)::int FROM order_items i WHERE i.order_id = o.id) AS item_count
         FROM orders o WHERE o.id = $1`, [orderId]);
    if (!o) return null;
    const ad = o.address || {};
    const items = (o.items || '').length > 300 ? `${o.items.slice(0, 300)}… (${o.item_count} items)` : o.items;
    const when = o.delivery_type === 'asap' ? '⚡ EXPRESS — deliver now' : `${fmtDay(o.delivery_date)}, ${o.slot_label || ''}`;
    const base = adminBase();
    return [
      `🌼 NEW ORDER ${o.order_number} — ${rupees(o.total)}${o.source === 'price_request' ? ' (agreed price)' : ''}`,
      `🕒 ${when}`,
      `👤 ${ad.contact_name || ''} ${ad.contact_phone || ''}`.trim(),
      `📍 ${[ad.line1, ad.landmark, ad.city, ad.pincode].filter(Boolean).join(', ')}`,
      items ? `🧺 ${items}` : null,
      `💰 ${String(o.payment_method).toUpperCase()}${o.first_order_offer ? ' · first order, free delivery' : ''}`,
      o.customer_note ? `📝 ${o.customer_note.slice(0, 200)}` : null,
      base ? `${base}/orders/${o.id}` : null,
    ].filter(Boolean).join('\n');
  });
}

/** Pooja / event price talk: a new list, or the customer's counter-offer */
export function alertPriceRequest(id, kind, amount) {
  fire('on_price_requests', async () => {
    const { rows: [r] } = await query(
      `SELECT r.request_number, r.title, r.pooja_date, r.slot_label, r.address, r.current_amount, c.name AS customer_name, c.phone
         FROM price_requests r LEFT JOIN customers c ON c.id = r.customer_id WHERE r.id = $1`, [id]);
    if (!r) return null;
    const base = adminBase();
    const head = kind === 'counter'
      ? `💬 BARGAIN ${r.request_number}: customer offers ${rupees(amount)} (your price ${rupees(r.current_amount)})`
      : `🪔 NEW PRICE REQUEST ${r.request_number} — ${r.title}`;
    return [
      head,
      `🗓 ${fmtDay(r.pooja_date)}, ${r.slot_label || ''}`,
      `👤 ${r.customer_name || r.address?.contact_name || ''} ${r.phone || r.address?.contact_phone || ''}`.trim(),
      kind === 'counter' ? 'Answer within the day in Admin → Price requests.' : 'Send the price in Admin → Price requests.',
      base ? `${base}/price-requests/${id}` : null,
    ].filter(Boolean).join('\n');
  });
}

/** Event / bulk enquiry form */
export function alertEnquiry(id, name, occasion, phone) {
  fire('on_enquiries', async () => {
    const base = adminBase();
    return [`🎉 NEW EVENT ENQUIRY — ${occasion || 'event'}`, `👤 ${name} ${phone || ''}`.trim(), base ? `${base}/enquiries/${id}` : null].filter(Boolean).join('\n');
  });
}

/** A customer rated a delivered order (low ratings first in the message, so they stand out) */
export function alertReview(orderId) {
  fire('on_reviews', async () => {
    const { rows: [r] } = await query(
      `SELECT rv.id, rv.rating, rv.comment, rv.suggestion, o.order_number, c.name AS customer_name, c.phone
         FROM order_reviews rv JOIN orders o ON o.id = rv.order_id LEFT JOIN customers c ON c.id = rv.customer_id
        WHERE rv.order_id = $1`, [orderId]);
    if (!r) return null;
    const base = adminBase();
    const cut = (s) => (s && s.length > 200 ? `${s.slice(0, 200)}…` : s);
    return [
      `${r.rating <= 2 ? '⚠️ LOW RATING' : '⭐ NEW REVIEW'} ${'★'.repeat(r.rating)}${'☆'.repeat(5 - r.rating)} — order ${r.order_number}`,
      `👤 ${r.customer_name || ''} ${r.phone || ''}`.trim(),
      r.comment ? `💬 ${cut(r.comment)}` : null,
      r.suggestion ? `💡 ${cut(r.suggestion)}` : null,
      base ? `${base}/reviews` : null,
    ].filter(Boolean).join('\n');
  });
}
