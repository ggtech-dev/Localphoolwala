// Loads the master catalogue (flowers, fruits and pooja items) (backend/seed/catalog.json) and its photos into the database.
// Safe to re-run: existing categories/products (matched by slug) keep any changes made in the super admin app.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pool, tx } from '../src/db.js';
import { PUBLIC_DIR } from '../src/lib/uploads.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const seedDir = path.resolve(here, '../seed');
const catalog = JSON.parse(fs.readFileSync(path.join(seedDir, 'catalog.json'), 'utf8'));

// /uploads/products/flowers-loose/x.webp  →  copy to uploads/public/catalog/products/flowers-loose/x.webp
function copyImage(url) {
  if (!url) return null;
  const rel = url.replace(/^\/uploads\//, '');
  const src = path.join(seedDir, 'images', rel);
  if (!fs.existsSync(src)) { console.warn('  missing photo', rel); return null; }
  const dest = path.join(PUBLIC_DIR, 'catalog', rel);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
  return `/uploads/public/catalog/${rel.split(path.sep).join('/')}`;
}

const stats = await tx(async (c) => {
  let cats = 0, prods = 0;
  const catId = {};
  for (const cat of catalog.categories) {
    const { rows: [r] } = await c.query(
      `INSERT INTO categories (slug, name, name_te, description, icon, image_url, sort_order, department)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       ON CONFLICT (slug) DO UPDATE SET image_url = COALESCE(categories.image_url, EXCLUDED.image_url)
       RETURNING id, (xmax = 0) AS inserted`,
      [cat.slug, cat.name, cat.name_te, cat.description, cat.icon, copyImage(cat.image_url), cat.sort_order, cat.department || 'flowers'],
    );
    catId[cat.slug] = r.id;
    if (r.inserted) cats++;
  }
  for (const p of catalog.products) {
    const { rows: [r] } = await c.query(
      `INSERT INTO products (slug, name, name_te, description, sell_unit, unit_label, unit_grams, suggested_price, max_qty, image_url, sort_order, department, mrp)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
       ON CONFLICT (slug) DO UPDATE SET image_url = COALESCE(products.image_url, EXCLUDED.image_url), mrp = COALESCE(products.mrp, EXCLUDED.mrp)
       RETURNING id, (xmax = 0) AS inserted`,
      [p.slug, p.name, p.name_te, p.description, p.sell_unit, p.unit_label, p.unit_grams, p.suggested_price, p.max_qty, copyImage(p.image_url), p.sort_order, p.department || 'flowers', p.mrp ?? null],
    );
    if (r.inserted) {
      prods++;
      for (const slug of p.categories) {
        if (catId[slug]) await c.query('INSERT INTO product_categories (product_id, category_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [r.id, catId[slug]]);
      }
    }
  }
  return { cats, prods };
});

console.log(`Catalogue: ${stats.cats} new categories, ${stats.prods} new products (of ${catalog.categories.length} / ${catalog.products.length}).`);
await pool.end();
