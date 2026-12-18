// Adds the Siddipet "(Test)" showcase shops back, with their menus and prices, so customers see a full app
// until real shops join. Safe on the live server:
//   * no customers, partners, orders or money rows are created
//   * a shop whose phone already exists is skipped (running it twice changes nothing)
//   * each shop gets a long random password that is never printed (nobody can sign in as it)
//   * the city admin can switch any of them off, or remove it, from Shops in the admin app
//
//   docker compose exec api node scripts/add-showcase-shops.js
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
import bcrypt from 'bcryptjs';
import { pool, tx } from '../src/db.js';

const CORE_OF = {
  flowers: ['Rose Bouquet', 'Red Rose Bouquet', 'Loose Roses (desi / paneer)', 'Jasmine String (Malle Danda)', 'Loose Jasmine buds', 'Marigold Garland', 'Loose Marigold (orange)', 'Rose Garland', 'Daily Pooja Flower Pack', 'Lotus'],
  fruits: ['Bananas (Robusta)', 'Apples (Shimla)', 'Pomegranate', 'Guava (Jama)', 'Coconut (for pooja)', 'Pooja Fruit Pack (5 fruits)', 'Yelakki Bananas'],
  pooja: ['Kumkum', 'Pasupu (Turmeric)', 'Camphor (Karpuram)', 'Agarbatti (Incense Sticks)', 'Cotton Wicks (Vattulu)', 'Coconut', 'Betel Leaves (Tamalapaku)', 'Betel Nuts (Vakkalu)', 'Pure Cow Ghee', 'Sesame Oil (Deepam Oil)', 'Clay Diyas (Pramidalu)', 'Satyanarayana Vratham Kit'],
};

export const SHOWCASE_SHOPS = [
  { type: 'flowers', phone: '9000010001', shop_name: 'Sri Lakshmi Flowers', owner_name: 'K. Srinivas', address_line: 'Shop 4, Old Bus Stand Road', landmark: 'Opp. Old Bus Stand', lat: 18.1035, lng: 78.8496, prep: 10, share: 0.75, photo: 'flowers-bouquets/red-roses-bouquet.webp' },
  { type: 'flowers', phone: '9000010002', shop_name: 'Rajarajeshwari Pushpalayam', owner_name: 'P. Rajeshwari', address_line: '2-45, Mustabad Chowrasta', landmark: 'Near Hanuman Temple', lat: 18.111, lng: 78.856, prep: 15, share: 0.6, photo: 'flowers-garlands/marigold-garland.webp' },
  { type: 'flowers', phone: '9000010003', shop_name: 'Gulabi Garden Florists', owner_name: 'M. Ravinder', address_line: '7-112, Hyderabad Road', landmark: 'Beside Petrol Bunk', lat: 18.095, lng: 78.845, prep: 20, share: 0.55, photo: 'flowers-bouquets/mixed-flower-bouquet.webp' },
  { type: 'flowers', phone: '9000010004', shop_name: 'Venkateshwara Flower Mart', owner_name: 'B. Venkatesh', address_line: '5-9, Karimnagar Road', landmark: 'Near Collectorate', lat: 18.099, lng: 78.861, prep: 12, share: 0.65, photo: 'flowers-bouquets/temple-flower-basket.webp' },
  { type: 'flowers', phone: '9000010005', shop_name: 'Mallepula Kotha', owner_name: 'S. Padma', address_line: '11-3, Medak Road', landmark: 'Jasmine specialists', lat: 18.088, lng: 78.84, prep: 10, share: 0.45, photo: 'flowers-garlands/jasmine-malle-string.webp', jasmine: true },
  { type: 'fruits', phone: '9000010021', shop_name: 'Sri Venkateswara Fruits', owner_name: 'D. Venkat Rao', address_line: 'Shop 9, Old Bus Stand Road', landmark: 'Near Old Bus Stand', lat: 18.1031, lng: 78.8502, prep: 10, share: 0.8, photo: 'fruits/seasonal-fruit-gift-basket.webp' },
  { type: 'fruits', phone: '9000010022', shop_name: 'Siddipet Fresh Fruits Mandi', owner_name: 'Mohd. Saleem', address_line: '4-18, Market Yard Road', landmark: 'Opp. Rythu Bazar', lat: 18.0985, lng: 78.8535, prep: 12, share: 0.7, photo: 'fruits/pomegranate.webp' },
  { type: 'fruits', phone: '9000010023', shop_name: 'Gayatri Fruit Centre', owner_name: 'R. Gayatri', address_line: '6-2, Karimnagar Road', landmark: 'Near Collectorate', lat: 18.1005, lng: 78.8598, prep: 15, share: 0.55, photo: 'fruits/banganapalle-mango.webp' },
  { type: 'pooja', phone: '9000010041', shop_name: 'Sri Durga Pooja Stores', owner_name: 'V. Durga Prasad', address_line: 'Shop 6, Old Bus Stand Road', landmark: 'Near Old Bus Stand', lat: 18.1033, lng: 78.8499, prep: 8, share: 0.8, photo: 'pooja/satyanarayana-vratham-kit.webp' },
  { type: 'pooja', phone: '9000010042', shop_name: 'Vasavi Pooja Samagri', owner_name: 'G. Vasavi', address_line: '2-51, Mustabad Chowrasta', landmark: 'Near Hanuman Temple', lat: 18.1105, lng: 78.8555, prep: 10, share: 0.6, photo: 'pooja/brass-deepam.webp' },
  { type: 'pooja', phone: '9000010043', shop_name: 'Sai Ganesh Pooja Bhandar', owner_name: 'A. Ganesh', address_line: '5-14, Karimnagar Road', landmark: 'Near Collectorate', lat: 18.0995, lng: 78.8605, prep: 10, share: 0.5, photo: 'pooja/ganesha-idol.webp' },
];

// same picks every run, so a rerun after a removal gives the same menu
function seeded(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
}

/** Adds the shops with the given client (inside a transaction). Returns one line per shop. */
export async function addShowcaseShops(c, { cityCode = 'SDP' } = {}) {
  const city = (await c.query(`SELECT id, status FROM franchises WHERE code = $1`, [cityCode])).rows[0];
  if (!city) throw new Error(`City ${cityCode} not found`);
  const out = [];
  for (const s of SHOWCASE_SHOPS) {
    const name = `${s.shop_name} (Test)`;
    const had = (await c.query('SELECT id, code, status FROM shops WHERE phone = $1', [s.phone])).rows[0];
    if (had) { out.push({ shop: name, result: `already there (${had.code}, ${had.status}), left as it is` }); continue; }

    const area = (await c.query(
      `SELECT id, pincode FROM areas WHERE franchise_id = $1 AND is_active ORDER BY fn_distance_km(lat, lng, $2, $3) LIMIT 1`,
      [city.id, s.lat, s.lng])).rows[0];
    const photo = (await c.query('SELECT image_url FROM products WHERE image_url LIKE $1 LIMIT 1', [`%/${s.photo}`])).rows[0]?.image_url ?? null;
    const hash = await bcrypt.hash(crypto.randomBytes(24).toString('base64url'), 10);
    const shop = (await c.query(
      `INSERT INTO shops (franchise_id, code, shop_name, owner_name, phone, password_hash, address_line, landmark, pincode, lat, lng,
                          photo_url, opens_at, closes_at, prep_minutes, is_open, status, status_reason, reviewed_at, shop_type, area_id)
       VALUES ($1, fn_next_code($1,'S'), $2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'00:00','23:59',$12, TRUE, 'approved',
               'Showcase shop: the city team can switch it off or remove it', now(), $13, $14)
       RETURNING id, code`,
      [city.id, name, s.owner_name, s.phone, hash, s.address_line, s.landmark, area?.pincode || '502103', s.lat, s.lng,
       photo, s.prep, s.type, area?.id ?? null])).rows[0];

    const rnd = seeded(Number(s.phone.slice(-5)));
    const between = (a, b) => a + Math.floor(rnd() * (b - a + 1));
    const products = (await c.query(
      `SELECT id, name, sell_unit, suggested_price, mrp FROM products WHERE is_active AND department = $1 ORDER BY sort_order, id`, [s.type])).rows;
    let items = 0;
    for (const p of products) {
      const keep = CORE_OF[s.type].includes(p.name) || (s.jasmine && /jasmine|malle|jaji/i.test(p.name)) || rnd() < s.share;
      if (!keep) continue;
      const base = Number(p.suggested_price || p.mrp || 100);
      const price = Math.min(Number(p.mrp) || Infinity, Math.max(5, Math.round((base * (0.9 + rnd() * 0.25)) / 5) * 5));
      const stock = p.sell_unit === 'weight' ? between(20, 80) : ['basket', 'tray'].includes(p.sell_unit) ? between(2, 6) : between(8, 40);
      // already looked at: listed as approved and checked, so it does not fill the admin's "Shop items to check" list
      await c.query(
        `INSERT INTO shop_products (shop_id, product_id, price, stock_qty, is_available, review_status, photo_status, submitted_at, reviewed_at)
         VALUES ($1, $2, $3, $4, TRUE, 'approved', 'approved', now(), now())`,
        [shop.id, p.id, price, stock]);
      items++;
    }
    await c.query(
      `INSERT INTO audit_log (franchise_id, actor_type, action, entity, entity_id, details) VALUES ($1, 'system', 'showcase_shop_added', 'shop', $2, $3)`,
      [city.id, shop.id, { items }]);
    out.push({ shop: name, result: `added ${shop.code}, ${items} items` });
  }
  return out;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const rows = await tx((c) => addShowcaseShops(c));
    console.table(rows);
  } finally {
    await pool.end();
  }
}
