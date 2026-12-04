// Imports flower photos from a folder and creates the matching flower products (Siddipet / Telangana names).
//
//   npm run import:flowers -- loose "C:\Users\...\loose_flowers_telugu"
//
// Sets (one per photo folder, file names from docs/flower_image_list.csv):
//   loose   → Vidi poolu (loose flowers & petals)
// Add the next set (dandalu, pooja leaves, …) to SETS below with the same shape.
// SAFE TO RE-RUN: never overwrites prices or names an admin changed; each photo is linked once.
import { pool } from '../src/db.js';
import { importPhotos, printSummary } from './lib/photo-import.js';

// unit must be one of: piece stem bunch garland string set basket kg box dozen pack tray metre
// Prices are Siddipet sample prices in INR; the admin can change everything later.
const LOOSE = {
  // existing sample products: attach the photo and give them the local name
  vidi_banthi_poolu: { slug: 'marigold-banti-loose', renameFrom: 'Marigold (Banti) – Loose', newName: 'Loose Marigold (orange)', newNameTe: 'విడి బంతి పూలు' },
  vidi_tella_chamanthi: { slug: 'chrysanthemum-chamanthi-loose', renameFrom: 'Chrysanthemum (Chamanthi) – Loose', newName: 'Loose Chrysanthemum (white)', newNameTe: 'విడి తెల్ల చామంతి పూలు' },
  gulabi_rekkalu: { slug: 'rose-petals-pack', renameFrom: 'Rose Petals', newName: 'Rose Petals', newNameTe: 'గులాబీ రేకులు' },
  tamara_puvvu: { slug: 'lotus-tamara', renameFrom: 'Lotus (Tamara Puvvu)', newName: 'Lotus', newNameTe: 'తామర పువ్వు' },

  // new products
  vidi_pasupu_banthi_poolu: { slug: 'loose-marigold-yellow', name: 'Loose Marigold (yellow)', name_te: 'విడి పసుపు బంతి పూలు', unit: 'kg', unit_label: 'per kg', price: 120, min_qty: 0.25, qty_step: 0.25, stock: 40, cats: ['loose-flowers', 'daily-pooja', 'festivals'], tags: ['pooja', 'festival'], colors: ['yellow'] },
  vidi_gulabilu: { slug: 'loose-desi-roses', name: 'Loose Roses (desi / paneer)', name_te: 'విడి గులాబీలు', unit: 'pack', unit_label: '250 g', price: 70, stock: 40, cats: ['loose-flowers', 'daily-pooja', 'temple-offerings'], tags: ['pooja'], colors: ['pink', 'red'] },
  vidi_pasupu_chamanthi: { slug: 'loose-chamanthi-yellow', name: 'Loose Chrysanthemum (yellow)', name_te: 'విడి పసుపు చామంతి పూలు', unit: 'kg', unit_label: 'per kg', price: 180, min_qty: 0.25, qty_step: 0.25, stock: 30, cats: ['loose-flowers', 'daily-pooja', 'festivals'], tags: ['pooja', 'festival'], colors: ['yellow'] },
  kanakambaralu: { slug: 'kanakambaralu', name: 'Kanakambaram', name_te: 'కనకాంబరాలు', short: 'For hair, garlands and pooja', unit: 'pack', unit_label: '100 g', price: 80, stock: 25, cats: ['loose-flowers', 'daily-pooja', 'weddings'], tags: ['pooja', 'wedding'], colors: ['orange'] },
  vidi_malle_poolu: { slug: 'loose-jasmine-buds', name: 'Loose Jasmine buds', name_te: 'విడి మల్లె పూలు', short: 'Fresh buds — they open by evening', unit: 'pack', unit_label: '100 g', price: 60, stock: 40, cats: ['loose-flowers', 'daily-pooja', 'weddings'], tags: ['pooja', 'wedding'], colors: ['white'] },
  jaji_poolu: { slug: 'jaji-poolu', name: 'Jaji Jasmine', name_te: 'జాజి పూలు', unit: 'pack', unit_label: '100 g', price: 70, stock: 20, cats: ['loose-flowers', 'daily-pooja', 'weddings'], tags: ['pooja'], colors: ['white'] },
  sannajaji_poolu: { slug: 'sannajaji-poolu', name: 'Sannajaji Jasmine', name_te: 'సన్నజాజి పూలు', unit: 'pack', unit_label: '100 g', price: 70, stock: 20, cats: ['loose-flowers', 'daily-pooja', 'weddings'], tags: ['pooja'], colors: ['white'] },
  sampangi_poolu: { slug: 'sampangi-tuberose', name: 'Tuberose', name_te: 'సంపంగి పూలు', unit: 'pack', unit_label: '100 g', price: 40, stock: 25, cats: ['loose-flowers', 'daily-pooja', 'weddings'], tags: ['pooja', 'wedding'], colors: ['white'] },
  mandara_poolu: { slug: 'mandara-hibiscus', name: 'Hibiscus', name_te: 'మందార పూలు', short: 'Favourite of Ammavaru and Ganapati', unit: 'pack', unit_label: 'pack of 11', price: 40, stock: 30, cats: ['loose-flowers', 'daily-pooja', 'temple-offerings'], tags: ['pooja'], colors: ['red'] },
  ganneru_poolu: { slug: 'ganneru-oleander', name: 'Oleander', name_te: 'గన్నేరు పూలు', unit: 'pack', unit_label: '100 g', price: 30, stock: 25, cats: ['loose-flowers', 'daily-pooja', 'temple-offerings'], tags: ['pooja'], colors: ['pink', 'red'] },
  nandivardhanam_poolu: { slug: 'nandivardhanam-poolu', name: 'Crape Jasmine', name_te: 'నందివర్ధనం పూలు', unit: 'pack', unit_label: '100 g', price: 30, stock: 25, cats: ['loose-flowers', 'daily-pooja'], tags: ['pooja'], colors: ['white'] },
  parijatham_poolu: { slug: 'parijatham-poolu', name: 'Night Jasmine', name_te: 'పారిజాతం పూలు', short: 'Collected fresh at dawn', unit: 'pack', unit_label: '100 g', price: 40, stock: 15, cats: ['loose-flowers', 'daily-pooja', 'temple-offerings'], tags: ['pooja'], colors: ['white', 'orange'] },
  mishrama_pula_rekkalu: { slug: 'mixed-petals-rangoli', name: 'Mixed Petals for Rangoli', name_te: 'మిశ్రమ పూల రేకులు', short: 'For pula muggu, welcome and decoration', unit: 'pack', unit_label: '500 g', price: 149, stock: 15, cats: ['loose-flowers', 'decorations', 'functions'], tags: ['decoration', 'wedding', 'festival'], colors: ['mixed'] },
};

const SETS = {
  loose: { items: LOOSE, folder: 'flowers-loose' },
};

const [setName, srcDir] = process.argv.slice(2).filter((a) => !a.startsWith('--'));

async function main() {
  const set = SETS[setName];
  if (!set) throw new Error(`Choose a set: ${Object.keys(SETS).join(', ')}  e.g. npm run import:flowers -- loose "C:\\path\\to\\photos"`);
  const summary = await importPhotos({ srcDir, items: set.items, department: 'flowers', folder: set.folder });

  if (setName === 'loose') {
    // Vidi poolu is what Siddipet buys every day: make it the first "What do you need flowers for?" tile
    await pool.query(
      `UPDATE categories SET name = 'Vidi Poolu (Loose Flowers)', name_te = 'విడి పూలు', is_purpose = TRUE, sort_order = -1
        WHERE slug = 'loose-flowers' AND name = 'Loose Flowers & Petals'`,
    );
  }
  printSummary(summary);
  await pool.end();
}

main().catch(async (err) => {
  console.error(`Import failed: ${err.message}`);
  await pool.end();
  process.exit(1);
});
