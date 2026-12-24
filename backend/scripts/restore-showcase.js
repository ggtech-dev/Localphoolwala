// Brings the "(Test)" showcase shops and riders back on, for demos, without touching any real shop or rider.
//   docker compose exec api node scripts/restore-showcase.js           → shows what it would change (changes nothing)
//   docker compose exec api node scripts/restore-showcase.js --apply   → makes the change
// What counts as test data: a shop or rider whose name ends in "(Test)", or a shop with a showcase phone (9000010001…).
//   * suspended / switched-off test shops → approved and open (sign-up examples still waiting for approval are left alone); their hidden or sold-out items → back on sale
//   * Siddipet showcase shops that were removed → added again (scripts/add-showcase-shops.js)
//   * suspended test riders → approved (they still go online themselves)
// Real shops and riders (any other name / phone) are only listed, never changed. Nothing is printed that is secret.
import { pool, tx } from '../src/db.js';
import { addShowcaseShops, SHOWCASE_SHOPS } from './add-showcase-shops.js';

const APPLY = process.argv.includes('--apply');
const PHONES = SHOWCASE_SHOPS.map((s) => s.phone);
const IS_TEST_SHOP = `(s.shop_name LIKE '%(Test)' OR s.phone = ANY($1::text[]))`;
const NOTE = 'Showcase shop: the city team can switch it off or remove it';

class DryRun extends Error {}

try {
  await tx(async (c) => {
    const shops = (await c.query(
      `SELECT s.id, f.code AS city, s.code, s.shop_name, s.status, s.is_open, ${IS_TEST_SHOP} AS test,
              (SELECT count(*) FROM shop_products sp WHERE sp.shop_id = s.id)::int AS items,
              (SELECT count(*) FROM shop_products sp WHERE sp.shop_id = s.id AND sp.is_available AND sp.review_status = 'approved' AND COALESCE(sp.stock_qty, 1) > 0)::int AS on_sale
         FROM shops s JOIN franchises f ON f.id = s.franchise_id ORDER BY f.code, s.id`, [PHONES])).rows;
    console.log('Real shops (left exactly as they are):');
    console.table(shops.filter((s) => !s.test).map(({ test, id, ...s }) => s));
    console.log('Test shops before:');
    console.table(shops.filter((s) => s.test).map(({ test, id, ...s }) => s));

    const reopened = (await c.query(
      `UPDATE shops s SET status = 'approved', status_reason = $2, is_open = TRUE, reviewed_at = now(), updated_at = now()
        WHERE ${IS_TEST_SHOP} AND (s.status = 'suspended' OR (s.status = 'approved' AND NOT s.is_open)) RETURNING s.id, s.franchise_id`, [PHONES, NOTE])).rows;
    const items = (await c.query(
      `UPDATE shop_products sp SET is_available = TRUE, review_status = 'approved', reviewed_at = now(), updated_at = now(),
              stock_qty = CASE WHEN sp.stock_qty IS NOT NULL AND sp.stock_qty <= 0 THEN 25 ELSE sp.stock_qty END
         FROM shops s WHERE s.id = sp.shop_id AND ${IS_TEST_SHOP}
          AND (NOT sp.is_available OR sp.review_status <> 'approved' OR (sp.stock_qty IS NOT NULL AND sp.stock_qty <= 0))`, [PHONES])).rowCount;
    const added = await addShowcaseShops(c);
    const riders = (await c.query(
      `UPDATE agents SET status = 'approved', status_reason = NULL, reviewed_at = now(), updated_at = now()
        WHERE name LIKE '%(Test)' AND status = 'suspended' RETURNING id, franchise_id`)).rows;
    for (const r of reopened) {
      await c.query(`INSERT INTO audit_log (franchise_id, actor_type, action, entity, entity_id, details) VALUES ($1, 'system', 'showcase_restored', 'shop', $2, '{}')`, [r.franchise_id, r.id]);
    }
    for (const r of riders) {
      await c.query(`INSERT INTO audit_log (franchise_id, actor_type, action, entity, entity_id, details) VALUES ($1, 'system', 'showcase_restored', 'agent', $2, '{}')`, [r.franchise_id, r.id]);
    }

    const after = (await c.query(
      `SELECT f.code AS city, s.code, s.shop_name, s.status, s.is_open,
              (SELECT count(*) FROM shop_products sp WHERE sp.shop_id = s.id AND sp.is_available AND sp.review_status = 'approved' AND COALESCE(sp.stock_qty, 1) > 0)::int AS on_sale
         FROM shops s JOIN franchises f ON f.id = s.franchise_id WHERE ${IS_TEST_SHOP} ORDER BY f.code, s.id`, [PHONES])).rows;
    console.log('Test shops after:');
    console.table(after);
    if (added.some((a) => a.result.startsWith('added'))) console.table(added.filter((a) => a.result.startsWith('added')));
    console.log(`switched back on: ${reopened.length} shops · items back on sale: ${items} · shops added again: ${added.filter((a) => a.result.startsWith('added')).length} · test riders re-approved: ${riders.length}`);
    if (!APPLY) throw new DryRun();
  });
  console.log('DONE: the change is saved.');
} catch (e) {
  if (!(e instanceof DryRun)) throw e;
  console.log('\nThis was a preview: nothing changed. Run again with --apply to make the change.');
} finally {
  await pool.end();
}
