// Ready-made pooja lists for "Get a price for your pooja" (customer) / Admin → Price requests → Pooja lists.
//   npm run seed:pooja
// SAFE TO RE-RUN: a list that already exists (same slug) is never changed — the owner edits them in the admin.
import { pool } from '../src/db.js';

// [product slug, quantity] — quantities for an average family pooja; the customer changes them before sending
const LISTS = [
  {
    slug: 'ayyappa-padi-pooja',
    name: 'Ayyappa Padi Pooja',
    name_te: 'అయ్యప్ప పడి పూజ',
    description: 'Flowers, garlands, leaves and fruits for the 18 holy steps (padi) and Swamy pooja. Tell us the number of steps and swamis in the note.',
    icon: '🪔',
    category_slug: 'god-seasonal-flowers',
    min_notice_hours: 24,
    sort_order: 0,
    items: [
      ['marigold-banti-loose', 3], ['loose-marigold-yellow', 2], ['chrysanthemum-chamanthi-loose', 1], ['loose-desi-roses', 1],
      ['loose-jasmine-buds', 0.5], ['lotus-tamara', 18], ['marigold-garland-big', 1], ['tulsi-mala', 2], ['mixed-flower-garland', 4],
      ['jasmine-malle-string', 6], ['tulasi-leaves', 3], ['mango-leaves', 2], ['banana-leaves', 2],
      ['banana-robusta', 3], ['apple-shimla', 2], ['pomegranate', 1], ['tender-coconut-pooja', 18],
    ],
  },
  {
    slug: 'satyanarayana-vratham',
    name: 'Satyanarayana Vratham',
    name_te: 'సత్యనారాయణ వ్రతం',
    description: 'Garlands, loose flowers, leaves, fruits and coconuts for Satyanarayana Swamy vratham at home.',
    icon: '🙏',
    category_slug: 'god-seasonal-flowers',
    min_notice_hours: 24,
    sort_order: 1,
    items: [
      ['marigold-garland', 2], ['rose-garland-temple', 1], ['jasmine-malle-string', 4], ['marigold-banti-loose', 1],
      ['chrysanthemum-chamanthi-loose', 0.5], ['loose-desi-roses', 0.25], ['tulasi-leaves', 2], ['mango-leaves', 2],
      ['banana-leaves', 1], ['banana-robusta', 2], ['apple-shimla', 1], ['pooja-fruit-pack', 1], ['tender-coconut-pooja', 5],
    ],
  },
  {
    slug: 'gruhapravesam',
    name: 'Gruhapravesam',
    name_te: 'గృహప్రవేశం',
    description: 'Mango-leaf and marigold torans, garlands, pooja flowers and fruits for the house-warming.',
    icon: '🏠',
    category_slug: 'god-seasonal-flowers',
    min_notice_hours: 24,
    sort_order: 2,
    items: [
      ['mango-leaves', 4], ['marigold-banti-loose', 2], ['marigold-garland', 4], ['rose-garland-temple', 2], ['jasmine-malle-string', 6],
      ['loose-desi-roses', 0.5], ['lotus-tamara', 5], ['banana-leaves', 2], ['banana-robusta', 2], ['pooja-fruit-pack', 2],
      ['tender-coconut-pooja', 5],
    ],
  },
];

async function main() {
  for (const l of LISTS) {
    const { rows: products } = await pool.query('SELECT id, slug FROM products WHERE slug = ANY($1) AND deleted_at IS NULL', [l.items.map(([s]) => s)]);
    const idOf = Object.fromEntries(products.map((p) => [p.slug, p.id]));
    const missing = l.items.filter(([s]) => !idOf[s]).map(([s]) => s);
    if (missing.length) console.log(`  ${l.name}: skipped missing products ${missing.join(', ')}`);
    const items = l.items.filter(([s]) => idOf[s]).map(([s, q]) => ({ product_id: idOf[s], quantity: q }));
    const { rowCount } = await pool.query(
      `INSERT INTO pooja_templates (slug, name, name_te, description, icon, category_slug, items, min_notice_hours, sort_order)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) ON CONFLICT (slug) DO NOTHING`,
      [l.slug, l.name, l.name_te, l.description, l.icon, l.category_slug, JSON.stringify(items), l.min_notice_hours, l.sort_order],
    );
    console.log(`${rowCount ? 'Added' : 'Already there'}: ${l.name} (${items.length} items)`);
  }
  await pool.end();
}

main().catch(async (err) => {
  console.error(`Failed: ${err.message}`);
  await pool.end();
  process.exit(1);
});
