import { query } from '../db.js';
import { pushEnabled, pushTo } from '../lib/push.js';

const inr = (n) => `₹${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;
const TEXT = {
  offer: {
    // salaried riders earn ₹0 per drop: tell them the cash to collect instead
    en: (r) => ({ title: r.shops > 1 ? `New order offer · ${r.shops} shops` : 'New order offer', body: `${r.shop_name}${r.shops > 1 ? ` + ${r.shops - 1} more` : ''} → ${r.area || 'customer'} · ${Number(r.distance_km || 0).toFixed(1)} km to the shop · ${Number(r.agent_earning) > 0 ? `earn ${inr(r.agent_earning)}` : `collect ${inr(r.total)}`}. Accept within a minute.` }),
    te: (r) => ({ title: r.shops > 1 ? `కొత్త ఆర్డర్ ఆఫర్ · ${r.shops} షాపులు` : 'కొత్త ఆర్డర్ ఆఫర్', body: `${r.shop_name}${r.shops > 1 ? ` + ${r.shops - 1}` : ''} → ${r.area || 'కస్టమర్'} · షాప్‌కు ${Number(r.distance_km || 0).toFixed(1)} కి.మీ · ${Number(r.agent_earning) > 0 ? `సంపాదన ${inr(r.agent_earning)}` : `వసూలు ${inr(r.total)}`}. ఒక నిమిషంలో అంగీకరించండి.` }),
  },
  assigned: {
    en: (r) => ({ title: 'Order assigned to you', body: `Order ${r.order_no}: pick up from ${r.shop_name}.` }),
    te: (r) => ({ title: 'మీకు ఆర్డర్ ఇవ్వబడింది', body: `ఆర్డర్ ${r.order_no}: ${r.shop_name} నుండి తీసుకోండి.` }),
  },
  shop_order: {
    en: (r) => ({ title: 'New order', body: `Order ${r.order_no} · ${r.item_count} item${r.item_count === 1 ? '' : 's'} · ${inr(r.items_total)}. Please accept it.` }),
    te: (r) => ({ title: 'కొత్త ఆర్డర్', body: `ఆర్డర్ ${r.order_no} · ${r.item_count} వస్తువులు · ${inr(r.items_total)}. దయచేసి అంగీకరించండి.` }),
  },
};

// Each query claims the alerts it sends (INSERT ... ON CONFLICT DO NOTHING RETURNING), so nothing is sent twice.
const CLAIM = {
  offer: `
    WITH c AS (
      INSERT INTO push_log (kind, ref_id)
      SELECT 'offer', d.id FROM dispatch_offers d
       WHERE d.status = 'offered' AND d.expires_at > now() + interval '5 seconds'
      ON CONFLICT DO NOTHING RETURNING ref_id)
    SELECT d.id, d.agent_id AS owner_id, d.distance_km, d.order_id, o.order_no, o.agent_earning, s.shop_name,
           -- combined order: the cash for every shop's part, and how many shops to visit
           COALESCE((SELECT sum(x.total) FROM orders x WHERE x.group_id = o.group_id AND x.status NOT IN ('cancelled','rejected')), o.total) AS total,
           COALESCE((SELECT count(*)::int FROM orders x WHERE x.group_id = o.group_id AND x.status NOT IN ('cancelled','rejected')), 1) AS shops,
           left(COALESCE(NULLIF(o.address->>'landmark', ''), NULLIF(o.address->>'line1', ''), o.address->>'city'), 40) AS area
      FROM c JOIN dispatch_offers d ON d.id = c.ref_id JOIN orders o ON o.id = d.order_id JOIN shops s ON s.id = o.shop_id`,
  // a city admin gave the order to a rider directly (no offer the rider accepted)
  assigned: `
    WITH c AS (
      INSERT INTO push_log (kind, ref_id)
      SELECT 'assigned', o.id FROM orders o
       WHERE o.agent_id IS NOT NULL AND o.status IN ('accepted', 'ready') AND o.assigned_at > now() - interval '10 minutes'
         AND NOT EXISTS (SELECT 1 FROM dispatch_offers d WHERE d.order_id = o.id AND d.agent_id = o.agent_id AND d.status = 'accepted')
         -- a combined order alerts once, for its lead part (the other parts come with it)
         AND (o.group_id IS NULL OR o.id = (SELECT g.lead_order_id FROM order_groups g WHERE g.id = o.group_id))
         AND NOT EXISTS (SELECT 1 FROM dispatch_offers d JOIN order_groups g ON g.lead_order_id = d.order_id
                          WHERE g.id = o.group_id AND d.agent_id = o.agent_id AND d.status = 'accepted')
      ON CONFLICT DO NOTHING RETURNING ref_id)
    SELECT o.id, o.agent_id AS owner_id, o.order_no, s.shop_name, o.id AS order_id
      FROM c JOIN orders o ON o.id = c.ref_id JOIN shops s ON s.id = o.shop_id`,
  shop_order: `
    WITH c AS (
      INSERT INTO push_log (kind, ref_id)
      SELECT 'shop_order', o.id FROM orders o WHERE o.status = 'placed' AND o.placed_at > now() - interval '10 minutes'
      ON CONFLICT DO NOTHING RETURNING ref_id)
    SELECT o.id, o.shop_id AS owner_id, o.order_no, o.items_total, o.id AS order_id,
           (SELECT count(*)::int FROM order_items i WHERE i.order_id = o.id) AS item_count
      FROM c JOIN orders o ON o.id = c.ref_id`,
};
const ROLE = { offer: 'agent', assigned: 'agent', shop_order: 'shop' };
const URL = { offer: () => '/', assigned: () => '/', shop_order: () => '/' };

/** Every couple of seconds: alert riders about new offers and shops about new orders. */
export function startNotifier(seconds = 2) {
  if (!pushEnabled) { console.log('[push] VAPID keys not set: phone alerts are off'); return () => {}; }
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      for (const kind of Object.keys(CLAIM)) {
        const { rows } = await query(CLAIM[kind]);
        for (const r of rows) {
          const sent = await pushTo(ROLE[kind], r.owner_id, (lang) => ({
            ...(TEXT[kind][lang] || TEXT[kind].en)(r),
            tag: `${kind}-${r.order_id}`, url: URL[kind](r), kind, order_id: r.order_id,
          }));
          if (sent) console.log(`[push] ${kind} ${r.order_no} → ${ROLE[kind]} ${r.owner_id} (${sent} device${sent === 1 ? '' : 's'})`);
        }
      }
      await query(`DELETE FROM push_log WHERE sent_at < now() - interval '2 days'`);
    } catch (err) {
      console.error('[push] tick failed:', err.message);
    } finally {
      running = false;
    }
  };
  const handle = setInterval(tick, seconds * 1000);
  handle.unref();
  return () => clearInterval(handle);
}
