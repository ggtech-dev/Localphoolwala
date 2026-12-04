// Imports the category tile icons (transparent PNGs) for "What do you need flowers for?".
//
//   npm run import:icons -- "C:\Users\...\telangana_flower_category_icons"
//
// Each icon becomes a 192px transparent WebP in uploads/categories/<category-slug>.webp and is set as the
// category's image_url — only when the admin has not set another picture. send_a_gift.png becomes
// uploads/categories/send-a-gift.webp (the "Send a gift" tile, which is not a category).
// SAFE TO RE-RUN.
import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { pool } from '../src/db.js';
import { UPLOAD_ROOT } from '../src/lib/uploads.js';

// file name (without .png) → category slug in our database
const ICONS = {
  vidi_poolu: 'loose-flowers',
  dandalu: 'garlands',
  pooja_aakulu: 'pooja-leaves',
  daily_pooja: 'daily-pooja',
  bouquets: 'bouquets',
  weddings: 'weddings',
  functions_ceremonies: 'functions',
  telangana_festivals: 'festivals',
  home_door_decorations: 'decorations',
  temple_offerings: 'temple-offerings',
  other_occasions: 'other-occasions',
  custom_bulk: 'custom-bulk',
  send_a_gift: 'send-a-gift', // not a category: used by the home page gift tile
};

async function main() {
  const srcDir = process.argv.slice(2).find((a) => !a.startsWith('--'));
  if (!srcDir) throw new Error('Give the icon folder, e.g. npm run import:icons -- "C:\\path\\to\\icons"');
  const outDir = path.join(UPLOAD_ROOT, 'categories');
  await fs.mkdir(outDir, { recursive: true });

  let linked = 0;
  const skipped = [];
  for (const file of (await fs.readdir(srcDir)).filter((f) => /\.(png|webp)$/i.test(f))) {
    const slug = ICONS[path.parse(file).name.toLowerCase()];
    if (!slug) { skipped.push(file); continue; }
    await sharp(path.join(srcDir, file))
      .resize({ width: 192, height: 192, fit: 'inside' })
      .webp({ quality: 86, alphaQuality: 90 })
      .toFile(path.join(outDir, `${slug}.webp`));
    const url = `/uploads/categories/${slug}.webp`;
    const { rowCount } = await pool.query(
      `UPDATE categories SET image_url = $2
        WHERE slug = $1 AND (image_url IS NULL OR image_url = '') AND image_url IS DISTINCT FROM $2`,
      [slug, url],
    );
    linked += rowCount;
  }
  console.log(`Icons saved to uploads/categories; ${linked} categories linked.`);
  if (skipped.length) console.log(`Not matched: ${skipped.join(', ')}`);
  await pool.end();
}

main().catch(async (err) => {
  console.error(`Import failed: ${err.message}`);
  await pool.end();
  process.exit(1);
});
