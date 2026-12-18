import { one } from '../db.js';

/**
 * Runs fn_dispatch_tick() every few seconds:
 *  - expires partner offers that ran out and offers the order to the next nearest partners
 *  - retries orders where no partner was free
 *  - cancels new orders a shop did not accept in time
 * The work itself is a database function, so several API processes can run this safely.
 */
export function startDispatchTimer(seconds) {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      // an offer that reached a rider in the same moment they took another order goes back to the free riders
      const { w } = await one('SELECT fn_withdraw_busy_offers() AS w');
      if (w) console.log('[dispatch] withdrew', w, 'offer(s) of riders who became busy');
      const { r } = await one('SELECT fn_dispatch_tick() AS r');
      if (r.offers_sent || r.shop_timeouts || r.expired_offers) console.log('[dispatch]', JSON.stringify(r));
      // daily-flower subscriptions: yesterday's undelivered drops → missed, finished plans → completed
      const { t } = await one('SELECT fn_sub_tick() AS t');
      if (t.missed || t.completed) console.log('[subscriptions]', JSON.stringify(t));
    } catch (err) {
      console.error('[dispatch] tick failed:', err.message);
    } finally {
      running = false;
    }
  };
  const handle = setInterval(tick, seconds * 1000);
  handle.unref();
  return () => clearInterval(handle);
}
