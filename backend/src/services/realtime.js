import pg from 'pg';
import { config } from '../config.js';
import { broadcastAdmin } from '../lib/events.js';
import { alertNewOrder } from './ownerAlerts.js';

// A dedicated connection LISTENs for the 'new_order' NOTIFY raised by the orders trigger,
// so admins are alerted no matter which process created the order. Reconnects on failure.
export async function startOrderListener() {
  let client;
  const connect = async () => {
    try {
      client = new pg.Client({ ...config.db, options: `-c timezone=${config.timezone}` });
      client.on('notification', (msg) => {
        try {
          const order = JSON.parse(msg.payload);
          broadcastAdmin('order.created', order);
          alertNewOrder(order.id); // WhatsApp / Telegram to the owner's phone
        } catch {
          /* ignore malformed payload */
        }
      });
      client.on('error', () => retry());
      client.on('end', () => retry());
      await client.connect();
      await client.query('LISTEN new_order');
      console.log('[realtime] listening for new orders');
    } catch (err) {
      console.error('[realtime] listener failed:', err.message);
      retry();
    }
  };
  let retrying = false;
  const retry = () => {
    if (retrying) return;
    retrying = true;
    client?.removeAllListeners();
    client?.end().catch(() => {});
    setTimeout(() => {
      retrying = false;
      connect();
    }, 5000);
  };
  await connect();
}
