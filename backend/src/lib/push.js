import * as webpush from 'web-push';
import { config } from '../config.js';
import { query } from '../db.js';

/** Web Push (phone alerts). Turned off when the VAPID keys are not in backend/.env. */
export const pushEnabled = Boolean(config.vapid.publicKey && config.vapid.privateKey);
if (pushEnabled) webpush.setVapidDetails(config.vapid.subject, config.vapid.publicKey, config.vapid.privateKey);

/** Send one alert to every phone of a rider or shop. Dead subscriptions (410/404) are removed. */
export async function pushTo(role, ownerId, build) {
  if (!pushEnabled) return 0;
  const { rows } = await query('SELECT id, endpoint, p256dh, auth, lang FROM push_subscriptions WHERE role = $1 AND owner_id = $2', [role, ownerId]);
  let sent = 0;
  await Promise.all(rows.map(async (s) => {
    const payload = JSON.stringify(build(s.lang));
    try {
      // TTL 60 s: an order offer is worth nothing after it runs out; urgency high wakes a sleeping phone
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 60, urgency: 'high' });
      sent += 1;
      await query('UPDATE push_subscriptions SET last_ok_at = now(), fail_count = 0 WHERE id = $1', [s.id]);
    } catch (err) {
      if (err.statusCode === 404 || err.statusCode === 410) await query('DELETE FROM push_subscriptions WHERE id = $1', [s.id]);
      else {
        await query('UPDATE push_subscriptions SET fail_count = fail_count + 1 WHERE id = $1', [s.id]);
        console.error('[push] send failed:', err.statusCode || '', err.message);
      }
    }
  }));
  return sent;
}

/** Routes for one app: GET /push/key, POST /push/subscribe, POST /push/unsubscribe */
export function mountPush(router, role) {
  router.get('/push/key', (_req, res) => res.json({ enabled: pushEnabled, key: config.vapid.publicKey || null }));
  router.post('/push/subscribe', async (req, res) => {
    const s = req.body?.subscription || {};
    const lang = req.body?.lang === 'te' ? 'te' : 'en';
    if (typeof s.endpoint !== 'string' || !/^https:\/\//.test(s.endpoint) || s.endpoint.length > 1000 || !s.keys?.p256dh || !s.keys?.auth) {
      return res.status(400).json({ error: 'This browser did not give a valid alert subscription.' });
    }
    await query(
      `INSERT INTO push_subscriptions (role, owner_id, endpoint, p256dh, auth, lang) VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (endpoint) DO UPDATE SET role = EXCLUDED.role, owner_id = EXCLUDED.owner_id, p256dh = EXCLUDED.p256dh,
         auth = EXCLUDED.auth, lang = EXCLUDED.lang, fail_count = 0`,
      [role, req.user.id, s.endpoint, String(s.keys.p256dh).slice(0, 200), String(s.keys.auth).slice(0, 100), lang]);
    res.json({ ok: true });
  });
  router.post('/push/unsubscribe', async (req, res) => {
    const endpoint = req.body?.endpoint;
    if (typeof endpoint === 'string') await query('DELETE FROM push_subscriptions WHERE endpoint = $1 AND role = $2 AND owner_id = $3', [endpoint, role, req.user.id]);
    res.json({ ok: true });
  });
}
