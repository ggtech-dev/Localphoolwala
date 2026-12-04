// Shared logic for importing product photos from a folder (used by import-fruit-photos.js and import-flower-photos.js).
//
// For each image whose file name (without extension) is a key in `items`:
// - resize to a 900px WebP in uploads/products/<folder>/<slug>.webp (~60–100 KB instead of ~2 MB)
// - create the product if its slug does not exist (never overwrites prices or text an admin changed)
// - optionally rename an existing sample product (and its size text: newLabel), but only if it still has its original sample name
// - extra: true adds the photo to the gallery of an existing product instead of making it the main picture
// - link the photo as the main picture (once), and drop generated sample illustrations from that product
import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { withTransaction } from '../../src/db.js';
import { UPLOAD_ROOT } from '../../src/lib/uploads.js';

export async function importPhotos({ srcDir, items, department, folder, sortBase = -100 }) {
  if (!srcDir) throw new Error('Give the photo folder as the first argument');
  const outDir = path.join(UPLOAD_ROOT, 'products', folder);
  await fs.mkdir(outDir, { recursive: true });

  const files = (await fs.readdir(srcDir)).filter((f) => /\.(png|jpe?g|webp)$/i.test(f));
  const keys = Object.keys(items);
  const summary = { matched: 0, created: 0, renamed: 0, photos: 0, skipped: [] };

  for (const file of files) {
    const key = path.parse(file).name.toLowerCase();
    const def = items[key];
    if (!def) { summary.skipped.push(file); continue; }
    summary.matched += 1;

    const outName = `${def.slug}.webp`;
    await sharp(path.join(srcDir, file))
      .rotate()
      .resize({ width: 900, height: 900, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 80 })
      .toFile(path.join(outDir, outName));
    const url = `/uploads/products/${folder}/${outName}`;

    await withTransaction(async (c) => {
      let { rows } = await c.query('SELECT id, name, name_te FROM products WHERE slug = $1', [def.slug]);
      if (!rows.length) {
        if (!def.name) throw new Error(`Product ${def.slug} does not exist — run npm run db:seed first`);
        ({ rows } = await c.query(
          `INSERT INTO products (department, slug, name, name_te, short_description, unit, unit_label, price, min_qty, qty_step, max_qty,
                                 track_stock, default_daily_stock, occasion_tags, colors, available_months, attributes, sort_order, lead_time_hours)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, TRUE, $12, $13, $14, $15, $16, $17, $18)
           ON CONFLICT (slug) DO NOTHING
           RETURNING id, name`,
          [department, def.slug, def.name, def.name_te, def.short || null, def.unit, def.unit_label, def.price, def.min_qty || 1, def.qty_step || 1,
            def.max_qty || 50, def.stock, def.tags || [], def.colors || [], def.months || null, JSON.stringify(def.attrs || {}), sortBase + keys.indexOf(key), def.lead || 0],
        ));
        for (const cat of def.cats || []) {
          await c.query(
            `INSERT INTO product_categories (product_id, category_id)
             SELECT $1, id FROM categories WHERE slug = $2 AND department = $3 ON CONFLICT DO NOTHING`,
            [rows[0].id, cat, department],
          );
        }
        summary.created += 1;
      } else if (def.renameFrom && rows[0].name === def.renameFrom && (rows[0].name !== def.newName || rows[0].name_te !== def.newNameTe)) {
        // Sample product still untouched by the admin: give it the local name and move it up the list
        await c.query('UPDATE products SET name = $2, name_te = $3, sort_order = $4, unit_label = COALESCE($5, unit_label) WHERE id = $1', [rows[0].id, def.newName, def.newNameTe, sortBase + keys.indexOf(key), def.newLabel || null]);
        rows[0].name = def.newName;
        summary.renamed += 1;
      }
      const product = rows[0];
      const { rowCount } = await c.query('SELECT 1 FROM product_images WHERE product_id = $1 AND url = $2', [product.id, url]);
      if (!rowCount && def.extra) {
        // extra: add as another gallery photo after the existing ones (main photo stays)
        await c.query('INSERT INTO product_images (product_id, url, alt, sort_order) SELECT $1, $2, $3, COALESCE(MAX(sort_order), -1) + 1 FROM product_images WHERE product_id = $1', [product.id, url, product.name]);
        summary.photos += 1;
      } else if (!rowCount) {
        await c.query("DELETE FROM product_images WHERE product_id = $1 AND url LIKE '/uploads/samples/%'", [product.id]);
        await c.query('UPDATE product_images SET sort_order = sort_order + 1 WHERE product_id = $1', [product.id]);
        await c.query('INSERT INTO product_images (product_id, url, alt, sort_order) VALUES ($1, $2, $3, 0)', [product.id, url, product.name]);
        summary.photos += 1;
      }
    });
  }
  return summary;
}

export function printSummary(s) {
  console.log(`Matched ${s.matched} photos: ${s.created} new products, ${s.renamed} sample products renamed, ${s.photos} photos linked.`);
  if (s.skipped.length) console.log(`Not matched (no product defined): ${s.skipped.join(', ')}`);
}
