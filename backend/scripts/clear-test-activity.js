// Before real shops join: clear the test activity, keep the shops as "(Test)" accounts.
//
//   npm run db:clear-test -- --yes [--keep-rider 9000020001]
//
// Removes   every customer with their addresses, orders (and combined-order groups, items, timelines, ratings,
//           rider offers), pooja price requests, daily-flower subscriptions, cash hand-overs, payouts, alert logs,
//           and the audit-log lines about them; every delivery partner except one.
// Keeps     cities, admins, head office, the catalogue, every shop with its menu, prices, photos, documents and
//           item requests — each shop's name gets " (Test)" so the city admin can tell them apart and remove them
//           (admin panel → Shops → the shop → "Remove test account") once real local shops are on board.
//           The one kept rider is also marked " (Test)".
// Everything runs in one transaction: it all happens or nothing does.
import pg from 'pg';
import { config } from '../src/config.js';

const args = process.argv.slice(2);
const keepAt = args.indexOf('--keep-rider');
const keepPhone = keepAt >= 0 ? args[keepAt + 1] : '9000020001';
if (!args.includes('--yes')) {
  console.log('This deletes all customers, orders and riders except one. Run again with --yes to go ahead.');
  process.exit(1);
}
if (config.env === 'production' && !args.includes('--production')) {
  console.log('Refusing on a production database without --production.');
  process.exit(1);
}

const client = new pg.Client({ ...config.db, options: `-c timezone=${config.timezone}` });
await client.connect();
try {
  await client.query(`SET search_path = ${config.schema}`);
  await client.query('BEGIN');
  const { rows: [keep] } = await client.query('SELECT id, name FROM agents WHERE phone = $1', [keepPhone]);
  if (!keep) throw new Error(`no delivery partner with mobile ${keepPhone}`);
  const count = async (t) => Number((await client.query(`SELECT count(*) AS n FROM ${t}`)).rows[0].n);
  const before = { customers: await count('customers'), orders: await count('orders'), riders: await count('agents'), shops: await count('shops') };

  // all customer activity (order_groups ↔ orders point at each other, so they go in one statement)
  await client.query(`TRUNCATE order_ratings, order_items, order_events, dispatch_offers, push_log,
                               price_offers, price_requests, subscription_deliveries, subscription_shop_payouts, subscriptions,
                               cash_deposits, payouts, order_groups, orders, customer_addresses, customers`);
  await client.query(`DELETE FROM audit_log WHERE entity IN ('order', 'price_request', 'subscription', 'customer', 'collection', 'payout')
                         OR (entity = 'agent' AND entity_id <> $1)`, [keep.id]);

  // one test rider
  await client.query(`DELETE FROM push_subscriptions WHERE role = 'agent' AND owner_id <> $1`, [keep.id]);
  await client.query('DELETE FROM agents WHERE id <> $1', [keep.id]);
  await client.query(`UPDATE agents SET name = CASE WHEN name ILIKE '%(test)%' THEN name ELSE name || ' (Test)' END,
                                        is_online = FALSE, rating_sum = 0, rating_count = 0, updated_at = now() WHERE id = $1`, [keep.id]);

  // shops stay, marked as test accounts, with no ratings from test orders
  await client.query(`UPDATE shops SET shop_name = CASE WHEN shop_name ILIKE '%(test)%' THEN shop_name ELSE shop_name || ' (Test)' END,
                                       rating_sum = 0, rating_count = 0, updated_at = now()`);

  await client.query('COMMIT');
  const after = { customers: await count('customers'), orders: await count('orders'), riders: await count('agents'), shops: await count('shops') };
  console.table({ before, after });
  const { rows: shops } = await client.query(`SELECT s.code, s.shop_name, s.shop_type, s.phone, s.status,
                                                     (SELECT count(*) FROM shop_products sp WHERE sp.shop_id = s.id) AS menu_items
                                                FROM shops s ORDER BY s.franchise_id, s.code`);
  console.table(shops);
  const { rows: riders } = await client.query('SELECT code, name, phone, status FROM agents');
  console.table(riders);
} catch (e) {
  await client.query('ROLLBACK').catch(() => {});
  console.error(`✗ ${e.message} — nothing was changed`);
  process.exitCode = 1;
} finally {
  await client.end();
}
