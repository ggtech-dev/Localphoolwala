// Imports real fruit photos from a folder and creates the matching fruit products.
//
//   npm run import:fruits -- "F:\Images\Fruits"            (or set FRUIT_PHOTOS_DIR)
//   add --enable-fruits to switch the Fruits tab on as well
//
// SAFE TO RE-RUN:
// - a product is created only if its slug does not exist (prices and names an admin changed are never overwritten)
// - each photo is resized to an 900px WebP in uploads/products/fruits/ and linked only once
// - the photo becomes the product's main picture; older pictures are kept behind it
import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { pool, withTransaction } from '../src/db.js';
import { UPLOAD_ROOT } from '../src/lib/uploads.js';

// file name (without .png) → product. `slug` alone = attach the photo to an existing product.
// Prices are Hyderabad sample prices in INR; the admin can change everything later.
const FRUITS = {
  banganapalli_mango: { slug: 'banganapalle-mango' },
  himayat_mango: { slug: 'himayat-mango', name: 'Himayat Mangoes', name_te: 'హిమాయత్ మామిడి', price: 280, unit: 'kg', unit_label: 'per kg', min_qty: 1, qty_step: 0.5, stock: 25, months: [4, 5, 6], tags: ['seasonal', 'gift'], attrs: { ripeness: 'Ripe' }, short: 'The Hyderabad favourite — sweet, fibre-less, aromatic' },
  totapuri_mango: { slug: 'totapuri-mango', name: 'Totapuri Mangoes', name_te: 'తోతాపురి మామిడి', price: 90, unit: 'kg', unit_label: 'per kg', min_qty: 1, qty_step: 0.5, stock: 30, months: [5, 6, 7], tags: ['seasonal'], short: 'Tangy-sweet, good for eating raw and for pickles' },
  yelakki_banana: { slug: 'yelakki-banana', name: 'Yelakki Bananas', name_te: 'ఏలకుల అరటిపండు', price: 80, unit: 'dozen', unit_label: '12 small bananas', stock: 30, tags: ['daily', 'pooja'], attrs: { ripeness: 'Ready to eat' }, short: 'Small, sweet bananas — ideal for pooja and naivedyam' },
  red_banana: { slug: 'red-banana', name: 'Red Bananas', name_te: 'ఎర్ర అరటిపండు', price: 120, unit: 'dozen', unit_label: '12 pieces', stock: 20, tags: ['daily', 'pooja'], attrs: { ripeness: 'Ready to eat' } },
  ice_apple: { slug: 'ice-apple-munjalu', name: 'Ice Apple (Thati Munjalu)', name_te: 'తాటి ముంజలు', price: 120, unit: 'dozen', unit_label: '12 pieces, peeled fresh', stock: 15, months: [3, 4, 5, 6], tags: ['seasonal'], short: 'Cooling summer palm fruit, delivered the same day it is cut' },
  wood_apple: { slug: 'wood-apple-velaga', name: 'Wood Apple (Velaga)', name_te: 'వెలగ పండు', price: 40, unit: 'piece', unit_label: '1 fruit', stock: 25, tags: ['pooja'], short: 'Offered on Vinayaka Chavithi' },
  // remaining sample fruits (file names from docs/missing_photos.csv) — photo only
  apple: { slug: 'apple-shimla' },
  arati_pandlu: { slug: 'banana-robusta' },
  seethaphalam: { slug: 'custard-apple-seetaphal' },
  pandla_poola_butta: { slug: 'fruit-flower-gift-basket' },
  shubhakarya_pandla_tray: { slug: 'function-fruit-tray' },
  jama_pandlu: { slug: 'guava' },
  danimma: { slug: 'pomegranate' },
  pooja_pandla_pack: { slug: 'pooja-fruit-pack' },
  sapota: { slug: 'sapota-chikoo' },
  pandla_bahumathi_butta: { slug: 'seasonal-fruit-gift-basket' },
  kobbari_kaya: { slug: 'tender-coconut-pooja' },
  bael_fruit: { slug: 'bael-fruit-maredu', name: 'Bael Fruit (Maredu)', name_te: 'మారేడు పండు', price: 60, unit: 'piece', unit_label: '1 fruit', stock: 20, tags: ['pooja'], short: 'Sacred to Lord Shiva — for Shivaratri and Monday pooja' },
  ambarella: { slug: 'ambarella-hog-plum', name: 'Ambarella (Hog Plum)', name_te: 'అంబరెల్లా', price: 160, unit: 'kg', unit_label: 'per kg', min_qty: 0.5, qty_step: 0.5, stock: 10, tags: ['seasonal'] },
  rose_apple: { slug: 'rose-apple', name: 'Rose Apple', name_te: 'రోజ్ ఆపిల్', price: 200, unit: 'kg', unit_label: 'per kg', min_qty: 0.5, qty_step: 0.5, stock: 10, tags: ['seasonal'] },
  star_fruit: { slug: 'star-fruit', name: 'Star Fruit', name_te: 'స్టార్ ఫ్రూట్', price: 160, unit: 'kg', unit_label: 'per kg', min_qty: 0.5, qty_step: 0.5, stock: 10, tags: ['exotic'] },
  phalsa: { slug: 'phalsa-berries', name: 'Phalsa Berries', name_te: 'ఫాల్సా పండ్లు', price: 80, unit: 'box', unit_label: '250 g box', stock: 15, months: [4, 5, 6], tags: ['seasonal'] },
  mulberry: { slug: 'mulberry', name: 'Mulberries', name_te: 'తూటి పండు', price: 120, unit: 'box', unit_label: '200 g box', stock: 12, months: [2, 3, 4, 5], tags: ['seasonal'] },
  kokum: { slug: 'kokum', name: 'Kokum', name_te: 'కోకం', price: 70, unit: 'box', unit_label: '250 g box', stock: 10, tags: ['seasonal'] },
  longan: { slug: 'longan', name: 'Longan', name_te: 'లాంగన్', price: 350, unit: 'kg', unit_label: 'per kg', min_qty: 0.5, qty_step: 0.5, stock: 8, tags: ['exotic'] },
  litchi: { slug: 'litchi', name: 'Litchi', name_te: 'లిచీ', price: 320, unit: 'kg', unit_label: 'per kg', min_qty: 0.5, qty_step: 0.5, stock: 12, months: [5, 6, 7], tags: ['seasonal'] },
  dates: { slug: 'dates-khajur', name: 'Dates (Khajur)', name_te: 'ఖర్జూరం', price: 249, unit: 'box', unit_label: '500 g box', stock: 20, tags: ['daily', 'gift'] },
  fig: { slug: 'fresh-fig', name: 'Fresh Figs (Anjeer)', name_te: 'అంజీర', price: 150, unit: 'box', unit_label: '250 g box (8–10 pcs)', stock: 10, tags: ['seasonal'] },
  pear: { slug: 'pear', name: 'Pears', name_te: 'బేరి పండు', price: 200, unit: 'kg', unit_label: 'approx. 5–6 pieces', min_qty: 0.5, qty_step: 0.5, stock: 15, tags: ['daily'] },
  peach: { slug: 'peach', name: 'Peaches', name_te: 'పీచ్ పండు', price: 280, unit: 'kg', unit_label: 'approx. 6–8 pieces', min_qty: 0.5, qty_step: 0.5, stock: 8, tags: ['exotic'] },
  plum: { slug: 'plum', name: 'Plums (Aloo Bukhara)', name_te: 'ఆల్‌బుకారా', price: 260, unit: 'kg', unit_label: 'per kg', min_qty: 0.5, qty_step: 0.5, stock: 8, tags: ['exotic'] },
  cherry: { slug: 'cherries', name: 'Cherries', name_te: 'చెర్రీ పండ్లు', price: 299, unit: 'box', unit_label: '250 g box', stock: 8, tags: ['exotic', 'gift'] },
  strawberry: { slug: 'strawberries', name: 'Strawberries', name_te: 'స్ట్రాబెర్రీ', price: 149, unit: 'box', unit_label: '200 g box', stock: 15, tags: ['exotic', 'gift'] },
  kiwi: { slug: 'kiwi', name: 'Kiwi', name_te: 'కివీ', price: 99, unit: 'pack', unit_label: '3 pieces', stock: 15, tags: ['exotic'] },
  avocado: { slug: 'avocado', name: 'Avocado', name_te: 'అవకాడో', price: 120, unit: 'piece', unit_label: '1 fruit (approx. 200 g)', stock: 12, tags: ['exotic'] },
  passion_fruit: { slug: 'passion-fruit', name: 'Passion Fruit', name_te: 'పాషన్ ఫ్రూట్', price: 300, unit: 'kg', unit_label: 'per kg', min_qty: 0.5, qty_step: 0.5, stock: 6, tags: ['exotic'] },
};

const args = process.argv.slice(2);
const enableFruits = args.includes('--enable-fruits');
const srcDir = args.find((a) => !a.startsWith('--')) || process.env.FRUIT_PHOTOS_DIR;

async function main() {
  if (!srcDir) throw new Error('Give the photo folder: npm run import:fruits -- "F:\\Images\\Fruits"');
  const outDir = path.join(UPLOAD_ROOT, 'products', 'fruits');
  await fs.mkdir(outDir, { recursive: true });

  const files = (await fs.readdir(srcDir)).filter((f) => /\.(png|jpe?g|webp)$/i.test(f));
  const summary = { created: 0, photos: 0, skipped: [] };

  for (const file of files) {
    const key = path.parse(file).name.toLowerCase();
    const def = FRUITS[key];
    if (!def) { summary.skipped.push(file); continue; }

    // Resize once: 900px square-ish WebP (~50–100 KB instead of ~2 MB)
    const outName = `${def.slug}.webp`;
    const outPath = path.join(outDir, outName);
    await sharp(path.join(srcDir, file))
      .rotate()
      .resize({ width: 900, height: 900, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 80 })
      .toFile(outPath);
    const url = `/uploads/products/fruits/${outName}`;

    await withTransaction(async (c) => {
      let { rows } = await c.query('SELECT id, name FROM products WHERE slug = $1', [def.slug]);
      if (!rows.length) {
        if (!def.name) throw new Error(`Product ${def.slug} does not exist — run npm run db:seed first`);
        // Negative sort order: fruits with real photos list before the sample illustrations
        ({ rows } = await c.query(
          `INSERT INTO products (department, slug, name, name_te, short_description, unit, unit_label, price, min_qty, qty_step,
                                 track_stock, default_daily_stock, occasion_tags, available_months, attributes, sort_order)
           VALUES ('fruits', $1, $2, $3, $4, $5, $6, $7, $8, $9, TRUE, $10, $11, $12, $13, $14)
           ON CONFLICT (slug) DO NOTHING
           RETURNING id, name`,
          [def.slug, def.name, def.name_te, def.short || null, def.unit, def.unit_label, def.price, def.min_qty || 1, def.qty_step || 1,
            def.stock, def.tags || [], def.months || null, JSON.stringify(def.attrs || {}), Object.keys(FRUITS).indexOf(key) - 100],
        ));
        summary.created += 1;
      }
      const product = rows[0];
      const { rowCount } = await c.query('SELECT 1 FROM product_images WHERE product_id = $1 AND url = $2', [product.id, url]);
      if (!rowCount) {
        // New photo goes first (= main picture); existing pictures move one place back
        // and the generated sample drawing is removed (a real photo replaces it)
        await c.query("DELETE FROM product_images WHERE product_id = $1 AND url LIKE '/uploads/samples/%'", [product.id]);
        await c.query('UPDATE product_images SET sort_order = sort_order + 1 WHERE product_id = $1', [product.id]);
        await c.query('INSERT INTO product_images (product_id, url, alt, sort_order) VALUES ($1, $2, $3, 0)', [product.id, url, product.name]);
        summary.photos += 1;
      }
    });
  }

  if (enableFruits) {
    await pool.query("UPDATE departments SET is_enabled = TRUE WHERE code = 'fruits'");
    console.log('Fruits tab switched ON (admin can switch it off in Settings).');
  }
  console.log(`Processed ${files.length - summary.skipped.length} photos: ${summary.created} new fruit products, ${summary.photos} photos linked.`);
  if (summary.skipped.length) console.log(`Not matched (no product defined): ${summary.skipped.join(', ')}`);
  await pool.end();
}

main().catch(async (err) => {
  console.error(`Import failed: ${err.message}`);
  await pool.end();
  process.exit(1);
});
