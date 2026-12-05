// Imports flower photos from a folder and creates the matching flower products (Siddipet / Telangana names).
//
//   npm run import:flowers -- loose "C:\Users\...\loose_flowers_telugu"
//
// Sets (one per photo folder, file names from docs/flower_image_list.csv):
//   loose     → Vidi poolu (loose flowers & petals)
//   garlands  → Dandalu (garlands & strings) + Pooja aakulu (leaves)
//   festivals → Telangana festival flowers & pooja sets (Bathukamma, Vinayaka Chavithi, Varalakshmi …)
//   bouquets  → Poola jada, vehicle / tribute garlands, wreath, daily & temple pooja packs, bouquets
//   wedding   → Wedding stage / car / house-warming decoration, pula muggu, more bouquets, flower basket
//   more      → photos for the remaining sample products (docs/missing_photos.csv)
//   ayyappa   → God's seasonal flowers: Ayyappa Mandala season garlands & loose flowers (+ category icon and home banner)
// Add the next set to SETS below with the same shape.
// SAFE TO RE-RUN: never overwrites prices or names an admin changed; each photo is linked once.
import { pool } from '../src/db.js';
import { importPhotos, printSummary } from './lib/photo-import.js';

// unit must be one of: piece stem bunch garland string set basket kg box dozen pack tray metre
// Prices are Siddipet sample prices in INR; the admin can change everything later.
// Loose flowers are sold by weight. `price` is per kg (= price per 50 g × 20); the shop shows it per 50 g
// and the customer picks 50 g, 100 g, 250 g … 1 kg, 2 kg, 3 kg, 5 kg (bigger orders go through Events & bulk orders)
const BY_WEIGHT = { unit: 'kg', unit_label: 'any weight · 50 g to 5 kg', min_qty: 0.05, qty_step: 0.05, max_qty: 5 };

const LOOSE = {
  // existing sample products: attach the photo and give them the local name
  vidi_banthi_poolu: { slug: 'marigold-banti-loose', renameFrom: 'Marigold (Banti) – Loose', newName: 'Loose Marigold (orange)', newNameTe: 'విడి బంతి పూలు' },
  vidi_tella_chamanthi: { slug: 'chrysanthemum-chamanthi-loose', renameFrom: 'Chrysanthemum (Chamanthi) – Loose', newName: 'Loose Chrysanthemum (white)', newNameTe: 'విడి తెల్ల చామంతి పూలు' },
  gulabi_rekkalu: { slug: 'rose-petals-pack', renameFrom: 'Rose Petals', newName: 'Rose Petals', newNameTe: 'గులాబీ రేకులు' },
  tamara_puvvu: { slug: 'lotus-tamara', renameFrom: 'Lotus (Tamara Puvvu)', newName: 'Lotus', newNameTe: 'తామర పువ్వు' },

  // new products
  vidi_pasupu_banthi_poolu: { slug: 'loose-marigold-yellow', name: 'Loose Marigold (yellow)', name_te: 'విడి పసుపు బంతి పూలు', ...BY_WEIGHT, price: 400, stock: 50, cats: ['loose-flowers', 'daily-pooja', 'festivals'], tags: ['pooja', 'festival'], colors: ['yellow'] },
  vidi_gulabilu: { slug: 'loose-desi-roses', name: 'Loose Roses (desi / paneer)', name_te: 'విడి గులాబీలు', ...BY_WEIGHT, price: 600, stock: 10, cats: ['loose-flowers', 'daily-pooja', 'temple-offerings'], tags: ['pooja'], colors: ['pink', 'red'] },
  vidi_pasupu_chamanthi: { slug: 'loose-chamanthi-yellow', name: 'Loose Chrysanthemum (yellow)', name_te: 'విడి పసుపు చామంతి పూలు', ...BY_WEIGHT, price: 500, stock: 30, cats: ['loose-flowers', 'daily-pooja', 'festivals'], tags: ['pooja', 'festival'], colors: ['yellow'] },
  kanakambaralu: { slug: 'kanakambaralu', name: 'Kanakambaram', name_te: 'కనకాంబరాలు', short: 'For hair, garlands and pooja', ...BY_WEIGHT, price: 800, stock: 5, cats: ['loose-flowers', 'daily-pooja', 'weddings'], tags: ['pooja', 'wedding'], colors: ['orange'] },
  vidi_malle_poolu: { slug: 'loose-jasmine-buds', name: 'Loose Jasmine buds', name_te: 'విడి మల్లె పూలు', short: 'Fresh buds — they open by evening', ...BY_WEIGHT, price: 700, stock: 8, cats: ['loose-flowers', 'daily-pooja', 'weddings'], tags: ['pooja', 'wedding'], colors: ['white'] },
  jaji_poolu: { slug: 'jaji-poolu', name: 'Jaji Jasmine', name_te: 'జాజి పూలు', ...BY_WEIGHT, price: 700, stock: 3, cats: ['loose-flowers', 'daily-pooja', 'weddings'], tags: ['pooja'], colors: ['white'] },
  sannajaji_poolu: { slug: 'sannajaji-poolu', name: 'Sannajaji Jasmine', name_te: 'సన్నజాజి పూలు', ...BY_WEIGHT, price: 700, stock: 3, cats: ['loose-flowers', 'daily-pooja', 'weddings'], tags: ['pooja'], colors: ['white'] },
  sampangi_poolu: { slug: 'sampangi-tuberose', name: 'Tuberose', name_te: 'సంపంగి పూలు', ...BY_WEIGHT, price: 600, stock: 5, cats: ['loose-flowers', 'daily-pooja', 'weddings'], tags: ['pooja', 'wedding'], colors: ['white'] },
  mandara_poolu: { slug: 'mandara-hibiscus', name: 'Hibiscus', name_te: 'మందార పూలు', short: 'Favourite of Ammavaru and Ganapati', unit: 'pack', unit_label: 'pack of 11', price: 40, stock: 30, cats: ['loose-flowers', 'daily-pooja', 'temple-offerings'], tags: ['pooja'], colors: ['red'] },
  ganneru_poolu: { slug: 'ganneru-oleander', name: 'Oleander', name_te: 'గన్నేరు పూలు', ...BY_WEIGHT, price: 400, stock: 3, cats: ['loose-flowers', 'daily-pooja', 'temple-offerings'], tags: ['pooja'], colors: ['pink', 'red'] },
  nandivardhanam_poolu: { slug: 'nandivardhanam-poolu', name: 'Crape Jasmine', name_te: 'నందివర్ధనం పూలు', ...BY_WEIGHT, price: 400, stock: 3, cats: ['loose-flowers', 'daily-pooja'], tags: ['pooja'], colors: ['white'] },
  parijatham_poolu: { slug: 'parijatham-poolu', name: 'Night Jasmine', name_te: 'పారిజాతం పూలు', short: 'Collected fresh at dawn', ...BY_WEIGHT, price: 500, stock: 2, cats: ['loose-flowers', 'daily-pooja', 'temple-offerings'], tags: ['pooja'], colors: ['white', 'orange'] },
  mishrama_pula_rekkalu: { slug: 'mixed-petals-rangoli', name: 'Mixed Petals for Rangoli', name_te: 'మిశ్రమ పూల రేకులు', short: 'For pula muggu, welcome and decoration', ...BY_WEIGHT, price: 500, stock: 10, cats: ['loose-flowers', 'decorations', 'functions'], tags: ['decoration', 'wedding', 'festival'], colors: ['mixed'] },
};

const GARLANDS = {
  // Dandalu — existing sample products get the photo and the local name
  malle_dandalu: { slug: 'jasmine-malle-string', cat: 'garlands', renameFrom: 'Jasmine (Malle) String', newName: 'Jasmine String (Malle Danda)', newNameTe: 'మల్లె పూల దండ' },
  gulabi_dandalu: { slug: 'rose-garland-temple', cat: 'garlands', renameFrom: 'Rose Garland', newName: 'Rose Garland', newNameTe: 'గులాబీ దండ' },
  tulasi_mala: { slug: 'tulsi-mala', cat: 'garlands', renameFrom: 'Tulsi Mala', newName: 'Tulasi Garland', newNameTe: 'తులసి మాల' },
  pelli_dandalu: { slug: 'varmala-rose-jasmine', cat: 'garlands', renameFrom: 'Varmala / Jaimala (Pair)', newName: 'Wedding Garlands (pair)', newNameTe: 'పెళ్ళి దండలు' },
  // Dandalu — new products
  malle_kanakambaram_dandalu: { slug: 'malle-kanakambaram-string', name: 'Jasmine & Kanakambaram String', name_te: 'మల్లె కనకాంబరం దండ', short: 'For hair and for Ammavaru', unit: 'string', unit_label: '1 mura (approx. 1.2 m)', price: 80, stock: 20, cats: ['garlands', 'daily-pooja', 'weddings'], tags: ['pooja', 'wedding'], colors: ['white', 'orange'] },
  banthi_poola_dandalu: { slug: 'marigold-garland', name: 'Marigold Garland', name_te: 'బంతి పూల దండ', unit: 'garland', unit_label: 'approx. 3 ft', price: 120, stock: 20, cats: ['garlands', 'daily-pooja', 'festivals', 'temple-offerings'], tags: ['pooja', 'festival'], colors: ['orange', 'yellow'] },
  chamanthi_dandalu: { slug: 'chamanthi-garland', name: 'Chrysanthemum Garland', name_te: 'చామంతి దండ', unit: 'garland', unit_label: 'approx. 3 ft', price: 150, stock: 15, cats: ['garlands', 'daily-pooja', 'functions'], tags: ['pooja'], colors: ['white', 'yellow'] },
  devudi_patala_dandalu: { slug: 'god-photo-garlands-5', name: 'Small Garlands for God Photos', name_te: 'దేవుడి పటాల దండలు', short: 'Five small garlands for the pooja room photos', unit: 'set', unit_label: 'set of 5', price: 100, stock: 20, cats: ['garlands', 'daily-pooja'], tags: ['pooja'], colors: ['mixed'] },

  // Pooja aakulu (leaves)
  tulasi_dalalu: { slug: 'tulasi-leaves', name: 'Tulasi Leaves', name_te: 'తులసి దళాలు', unit: 'bunch', unit_label: 'bunch', price: 20, stock: 30, cats: ['pooja-leaves', 'daily-pooja'], tags: ['pooja'], colors: ['green'] },
  maredu_dalalu: { slug: 'bilva-leaves', name: 'Bilva Leaves (Maredu)', name_te: 'మారేడు దళాలు', short: 'For Shiva pooja', unit: 'bunch', unit_label: 'bunch', price: 30, stock: 30, cats: ['pooja-leaves', 'daily-pooja', 'temple-offerings'], tags: ['pooja'], colors: ['green'] },
  garika: { slug: 'durva-grass', name: 'Durva Grass (Garika)', name_te: 'గరిక', short: 'For Ganapati pooja', unit: 'bunch', unit_label: 'bunch', price: 20, stock: 30, cats: ['pooja-leaves', 'daily-pooja'], tags: ['pooja'], colors: ['green'] },
  mamidi_aakulu: { slug: 'mango-leaves', name: 'Mango Leaves', name_te: 'మామిడి ఆకులు', short: 'For toranam, kalasham and festivals', unit: 'bunch', unit_label: 'bunch of 25', price: 30, stock: 30, cats: ['pooja-leaves', 'festivals', 'decorations'], tags: ['pooja', 'festival'], colors: ['green'] },
  vepa_aakulu: { slug: 'neem-leaves', name: 'Neem Leaves (Vepa)', name_te: 'వేప ఆకులు', short: 'For Ugadi and Bonalu', unit: 'bunch', unit_label: 'bunch', price: 20, stock: 30, cats: ['pooja-leaves', 'festivals'], tags: ['pooja', 'festival'], colors: ['green'] },
  arati_aakulu: { slug: 'banana-leaves', name: 'Banana Leaves', name_te: 'అరటి ఆకులు', short: 'For naivedyam and festival meals', unit: 'pack', unit_label: 'pack of 10', price: 60, stock: 20, cats: ['pooja-leaves', 'festivals', 'functions'], tags: ['pooja', 'festival'], colors: ['green'] },
};

const FESTIVALS = {
  // existing sample products: attach the photo and give them the local name
  bathukamma_poola_set: { slug: 'bathukamma-flower-set', cat: 'festivals', renameFrom: 'Bathukamma Flower Set', newName: 'Bathukamma Flower Set', newNameTe: 'బతుకమ్మ పూల సెట్' },
  mamidi_aakula_toranam: { slug: 'ugadi-mango-leaf-toran', cat: 'festivals', renameFrom: 'Ugadi Mango Leaf & Marigold Toran', newName: 'Mango Leaf Toran', newNameTe: 'మామిడి ఆకుల తోరణం' },
  banthi_poola_toranam: { slug: 'diwali-dasara-marigold-toran', cat: 'festivals', renameFrom: 'Dasara & Diwali Marigold Toran', newName: 'Marigold Door Toran', newNameTe: 'బంతి పూల తోరణం' },
  // new products
  tangedu_poolu: { slug: 'tangedu-poolu', name: 'Tangedu Flowers', name_te: 'తంగేడు పూలు', short: 'The golden flower of Bathukamma', ...BY_WEIGHT, price: 400, stock: 20, cats: ['festivals', 'loose-flowers'], tags: ['festival', 'bathukamma'], colors: ['yellow'], months: [9, 10] },
  gunugu_poolu: { slug: 'gunugu-poolu', name: 'Gunugu Flowers', name_te: 'గునుగు పూలు', short: 'For the Bathukamma layers — natural or coloured', ...BY_WEIGHT, price: 400, stock: 20, cats: ['festivals', 'loose-flowers'], tags: ['festival', 'bathukamma'], colors: ['white', 'pink'], months: [9, 10] },
  gummadi_poolu: { slug: 'gummadi-poolu', name: 'Pumpkin Flowers', name_te: 'గుమ్మడి పూలు', short: 'For Bathukamma and Gowramma', unit: 'pack', unit_label: 'pack of 10', price: 50, stock: 15, cats: ['festivals'], tags: ['festival', 'bathukamma'], colors: ['yellow'], months: [9, 10] },
  vinayaka_chavithi_patri: { slug: 'vinayaka-chavithi-patri', name: 'Vinayaka Chavithi Patri (21 leaves)', name_te: 'వినాయక చవితి పత్రి', short: 'All 21 kinds of patri for Ganapati pooja', unit: 'set', unit_label: 'set of 21 leaves', price: 149, stock: 30, cats: ['festivals', 'pooja-leaves', 'daily-pooja'], tags: ['festival', 'pooja'], colors: ['green'] },
  varalakshmi_vratham_poolu: { slug: 'varalakshmi-vratham-set', name: 'Varalakshmi Vratham Flower Set', name_te: 'వరలక్ష్మీ వ్రతం పూల సెట్', short: 'Lotus, roses, jasmine string and marigold for the vratham', unit: 'set', unit_label: 'complete pooja set', price: 499, stock: 15, cats: ['festivals', 'daily-pooja'], tags: ['festival', 'pooja'], colors: ['mixed'] },
};

// Where a sample product keeps its name, renameFrom = newName (photo only, no rename)
const BOUQUETS = {
  // Jada & garlands
  pelli_kuthuru_poola_jada: { slug: 'bridal-hair-flowers-jada', cat: 'garlands', renameFrom: 'Bridal Hair Flowers (Poola Jada)', newName: 'Bridal Flower Jada', newNameTe: 'పెళ్ళికూతురు పూల జడ' },
  pillala_poola_jada: { slug: 'kids-flower-jada', name: 'Kids Flower Jada', name_te: 'పిల్లల పూల జడ', short: 'For half-saree functions, festivals and school events', unit: 'set', unit_label: 'short jada for girls', price: 499, stock: 5, lead: 12, cats: ['garlands', 'functions'], tags: ['function', 'festival'], colors: ['white', 'orange'] },
  vahana_pooja_danda: { slug: 'vehicle-pooja-garland', name: 'Vehicle Pooja Garland', name_te: 'వాహన పూజ దండ', short: 'For a new bike or car, and Dasara Ayudha pooja', unit: 'garland', unit_label: 'marigold & rose', price: 150, stock: 15, cats: ['garlands', 'festivals', 'other-occasions'], tags: ['pooja', 'festival'], colors: ['orange', 'red'] },
  shraddhanjali_haram: { slug: 'tribute-garland', name: 'Tribute Garland', name_te: 'శ్రద్ధాంజలి హారం', short: 'White chrysanthemum and rose, for paying respects', unit: 'garland', unit_label: 'approx. 3 ft', price: 399, stock: 5, cats: ['garlands', 'other-occasions'], tags: ['condolence'], colors: ['white'] },
  pushpa_chakram: { slug: 'condolence-white-wreath', cat: 'garlands', renameFrom: 'Condolence White Wreath', newName: 'Floral Wreath', newNameTe: 'పుష్ప చక్రం' },
  // Pooja sets
  roju_pooja_poolu: { slug: 'daily-pooja-set-small', renameFrom: 'Daily Pooja Set – Small', newName: 'Daily Pooja Flower Pack', newNameTe: 'రోజువారీ పూజ పూలు' },
  gudi_archana_poolu: { slug: 'temple-flower-basket', renameFrom: 'Temple Flower Basket', newName: 'Temple Archana Pack', newNameTe: 'గుడి అర్చన పూలు' },
  // Bouquets
  gulabi_bouquet: { slug: 'red-roses-bouquet', renameFrom: 'Classic Red Roses Bouquet', newName: 'Rose Bouquet', newNameTe: 'గులాబీ బొకే' },
  gerbera_bouquet: { slug: 'birthday-bright-bouquet', renameFrom: 'Birthday Bright Bouquet', newName: 'Birthday Bright Bouquet', newNameTe: 'పుట్టినరోజు బొకే' },
  mishrama_poola_bouquet: { slug: 'mixed-flower-bouquet', renameFrom: 'Mixed Flower Bouquet', newName: 'Mixed Flower Bouquet', newNameTe: 'మిశ్రమ పూల బొకే' },
  carnation_bouquet: { slug: 'thank-you-carnations', renameFrom: 'Thank You Carnations', newName: 'Thank You Carnations', newNameTe: 'ధన్యవాదాల బొకే' },
  sunflower_bouquet: { slug: 'get-well-sunshine-bouquet', renameFrom: 'Get Well Soon Sunshine Bouquet', newName: 'Get Well Soon Sunshine Bouquet', newNameTe: 'త్వరగా కోలుకోండి బొకే' },
  lily_bouquet: { slug: 'lily-bouquet', name: 'Lily Bouquet', name_te: 'లిల్లీ బొకే', unit: 'bunch', unit_label: '5 lily stems', price: 799, stock: 5, lead: 3, cats: ['bouquets', 'other-occasions'], tags: ['birthday', 'anniversary'], colors: ['white', 'pink'] },
  orchid_bouquet: { slug: 'orchid-bouquet', name: 'Orchid Bouquet', name_te: 'ఆర్కిడ్ బొకే', unit: 'bunch', unit_label: '10 orchid stems', price: 999, stock: 5, lead: 3, cats: ['bouquets', 'other-occasions'], tags: ['anniversary', 'congratulations'], colors: ['purple'] },
  pelli_bouquet: { slug: 'bridal-bouquet', name: 'Bridal Bouquet', name_te: 'పెళ్లి బొకే', short: 'Hand-tied roses for the bride', unit: 'bunch', unit_label: 'hand-tied', price: 1299, stock: 3, lead: 12, cats: ['bouquets', 'weddings'], tags: ['wedding'], colors: ['white', 'pink'] },
};

const WEDDING_DECOR = {
  // Decorations (alankarana)
  pelli_mandapam_alankarana: { slug: 'wedding-mandap-decoration', renameFrom: 'Wedding Mandap Decoration Set', newName: 'Wedding Stage Decoration', newNameTe: 'పెళ్ళి మండప అలంకరణ' },
  gruhapravesam_alankarana: { slug: 'housewarming-pooja-set', renameFrom: 'Gruhapravesam Toran & Pooja Set', newName: 'Gruhapravesam Toran & Pooja Set', newNameTe: 'గృహప్రవేశం సెట్' },
  pelli_car_alankarana: { slug: 'wedding-car-decoration', name: 'Wedding Car Decoration', name_te: 'పెళ్ళి కారు అలంకరణ', short: 'Bonnet and front decorated with fresh roses and flower strings', unit: 'set', unit_label: 'one car, real flowers', price: 3499, stock: 2, lead: 24, cats: ['weddings', 'decorations'], tags: ['wedding'], colors: ['red', 'white', 'orange'] },
  pula_muggu: { slug: 'flower-rangoli', name: 'Flower Rangoli (Pula Muggu)', name_te: 'పూల ముగ్గు', short: 'Made fresh at your home or venue', unit: 'set', unit_label: 'approx. 4 ft round', price: 1999, stock: 3, lead: 24, cats: ['decorations', 'functions', 'festivals', 'weddings'], tags: ['wedding', 'festival', 'decoration'], colors: ['mixed'] },
  // Bouquets
  erra_gulabi_bokey: { slug: 'anniversary-hearts-bouquet', renameFrom: 'Anniversary Hearts Bouquet', newName: 'Red Rose Bouquet', newNameTe: 'ఎర్ర గులాబీ బొకే', newLabel: '20 red roses' },
  mishrama_poola_bokey: { slug: 'congratulations-bouquet', renameFrom: 'Congratulations Bouquet', newName: 'Congratulations Bouquet', newNameTe: 'అభినందనల బొకే' },
  gerbera_bokey: { slug: 'build-your-own-bouquet', renameFrom: 'Build Your Own Bouquet', newName: 'Build Your Own Bouquet', newNameTe: 'మీకు నచ్చిన బొకే' },
  lily_bokey: { slug: 'lily-bouquet', extra: true },
  poola_buttu: { slug: 'flower-basket', name: 'Flower Basket', name_te: 'పూల బుట్ట', short: 'Roses, marigold and chamanthi in a cane basket', unit: 'basket', unit_label: 'medium cane basket', price: 699, stock: 5, lead: 3, cats: ['bouquets', 'functions', 'other-occasions'], tags: ['birthday', 'congratulations'], colors: ['mixed'] },
};

// Photos for the remaining sample products (file names from docs/missing_photos.csv) — photo only
const MORE = {
  bonalu_poola_set: { slug: 'bonalu-offering-set' },
  nitya_pooja_set_pedda: { slug: 'daily-pooja-set-large' },
  gummam_banthi_dandalu: { slug: 'entrance-marigold-strings' },
  poolu_pandla_pooja_combo: { slug: 'flower-fruit-pooja-combo' },
  vinayaka_chavithi_poolu: { slug: 'ganesh-chaturthi-pooja-flowers' },
  malle_gulabi_toranam: { slug: 'jasmine-rose-door-toran' },
  pedda_banthi_danda: { slug: 'marigold-garland-big' },
  barasala_uyyala_alankarana: { slug: 'naming-ceremony-cradle-decor' },
  orchid_lily_bokey: { slug: 'premium-orchid-lily-bouquet' },
  sankranti_poola_pack: { slug: 'sankranti-festive-pack' },
  swagatha_dandalu: { slug: 'welcome-rose-garlands-10' },
};

// God's seasonal flowers — Lord Ayyappa Mandala season (folder has garlands/ and loose_flowers/ subfolders).
// Most are products the shop already sells: the new photo goes into their gallery and they join the category.
const GOD_SEASONAL = 'god-seasonal-flowers';
const AYYAPPA = {
  // garlands/
  tulasi_mala: { slug: 'tulsi-mala', extra: true, cat: GOD_SEASONAL },
  malle_poola_danda: { slug: 'jasmine-malle-string', extra: true, cat: GOD_SEASONAL },
  chamanthi_danda: { slug: 'chamanthi-garland', extra: true, cat: GOD_SEASONAL },
  banthi_poola_danda: { slug: 'marigold-garland', extra: true, cat: GOD_SEASONAL },
  gulabi_danda: { slug: 'rose-garland-temple', extra: true, cat: GOD_SEASONAL },
  pedda_banthi_danda: { slug: 'marigold-garland-big', extra: true, cat: GOD_SEASONAL },
  tamara_poola_danda: { slug: 'lotus-garland', name: 'Lotus Garland', name_te: 'తామర పూల దండ', short: 'For Ayyappa Swamy, Lakshmi Devi and temple pooja', unit: 'garland', unit_label: 'approx. 3 ft', price: 350, stock: 5, lead: 12, cats: [GOD_SEASONAL, 'garlands', 'temple-offerings'], tags: ['pooja', 'festival'], colors: ['pink'] },
  mishrama_poola_danda: { slug: 'mixed-flower-garland', name: 'Mixed Flower Garland', name_te: 'మిశ్రమ పూల దండ', short: 'Marigold, chamanthi, rose and jasmine', unit: 'garland', unit_label: 'approx. 3 ft', price: 180, stock: 15, cats: [GOD_SEASONAL, 'garlands', 'daily-pooja'], tags: ['pooja', 'festival'], colors: ['mixed'] },
  // loose_flowers/
  malle_poolu: { slug: 'loose-jasmine-buds', extra: true, cat: GOD_SEASONAL },
  tamara_poolu: { slug: 'lotus-tamara', extra: true, cat: GOD_SEASONAL },
  chamanthi_poolu: { slug: 'chrysanthemum-chamanthi-loose', extra: true, cat: GOD_SEASONAL },
  ganneru_poolu: { slug: 'ganneru-oleander', extra: true, cat: GOD_SEASONAL },
  banthi_poolu: { slug: 'marigold-banti-loose', extra: true, cat: GOD_SEASONAL },
  mandara_poolu: { slug: 'mandara-hibiscus', extra: true, cat: GOD_SEASONAL },
  gulabi_poolu: { slug: 'loose-desi-roses', extra: true, cat: GOD_SEASONAL },
};

// New "What do you need flowers for?" tiles a set brings with it (created once, never overwritten)
const CATEGORIES = {
  ayyappa: [
    { slug: GOD_SEASONAL, name: "God's Seasonal Flowers", name_te: 'దేవుడి సీజన్ పూలు', icon: '🪔', sort_order: -1, description: 'Flowers and garlands for the deeksha seasons — Ayyappa Swamy Mandala pooja (November–January): tulasi mala, jasmine, marigold, lotus and temple garlands.' },
  ],
  garlands: [
    { slug: 'garlands', name: 'Dandalu (Garlands)', name_te: 'దండలు', icon: '🌼', sort_order: -2, description: 'Malle dandalu, banthi and gulabi garlands, tulasi mala, poola jada and wedding garlands.' },
    { slug: 'pooja-leaves', name: 'Pooja Aakulu (Leaves)', name_te: 'పూజ ఆకులు', icon: '🌿', sort_order: -1, description: 'Tulasi, maredu, garika, mango, neem and banana leaves, and Vinayaka Chavithi patri.' },
  ],
};

const SETS = {
  loose: { items: LOOSE, folder: 'flowers-loose' },
  garlands: { items: GARLANDS, folder: 'flowers-garlands' },
  festivals: { items: FESTIVALS, folder: 'flowers-festivals' },
  bouquets: { items: BOUQUETS, folder: 'flowers-bouquets' },
  wedding: { items: WEDDING_DECOR, folder: 'flowers-wedding-decor' },
  more: { items: MORE, folder: 'flowers-more' },
  ayyappa: { items: AYYAPPA, folder: 'flowers-ayyappa', subdirs: ['garlands', 'loose_flowers'] },
};

// Ayyappa set extras: category picture, and the home page advertisement banner for the Mandala season
async function ayyappaExtras(srcDir) {
  const path = (await import('node:path')).default;
  const fs = (await import('node:fs/promises')).default;
  const sharp = (await import('sharp')).default;
  const { UPLOAD_ROOT } = await import('../src/lib/uploads.js');
  const iconDir = path.join(UPLOAD_ROOT, 'categories');
  await fs.mkdir(iconDir, { recursive: true });
  await sharp(path.join(srcDir, 'garlands', 'tulasi_mala.png')).resize(192, 192, { fit: 'cover' }).webp({ quality: 82 }).toFile(path.join(iconDir, `${GOD_SEASONAL}.webp`));
  await pool.query("UPDATE categories SET image_url = $2 WHERE slug = $1 AND (image_url IS NULL OR image_url = '')", [GOD_SEASONAL, `/uploads/categories/${GOD_SEASONAL}.webp`]);

  const img = (slug) => `/uploads/products/flowers-ayyappa/${slug}.webp`;
  const { rowCount } = await pool.query("SELECT 1 FROM home_banners WHERE link_url = $1", [`/flowers/${GOD_SEASONAL}`]);
  if (!rowCount) {
    // Mandala season: Vrischikam 1 (mid-November) to Makaravilakku (14 January)
    await pool.query(
      `INSERT INTO home_banners (title, title_te, subtitle, subtitle_te, cta_label, link_url, images, theme, starts_on, ends_on, sort_order)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'night', '2026-11-15', '2027-01-20', 0)`,
      [
        'Lord Ayyappa Season Flowers',
        'అయ్యప్ప స్వామి సీజన్ పూలు',
        'Tulasi mala, jasmine, marigold & lotus garlands for Swamy pooja — fresh every morning',
        'స్వామి పూజకు తులసి మాల, మల్లె, బంతి, తామర దండలు — ప్రతి ఉదయం తాజాగా',
        'Order for Swamy pooja',
        `/flowers/${GOD_SEASONAL}`,
        JSON.stringify([img('marigold-garland-big'), img('tulsi-mala'), img('jasmine-malle-string'), img('lotus-tamara')]),
      ],
    );
    console.log('Home banner added: Lord Ayyappa Season Flowers (15 Nov – 20 Jan)');
  }
}

const [setName, srcDir] = process.argv.slice(2).filter((a) => !a.startsWith('--'));

async function main() {
  const set = SETS[setName];
  if (!set) throw new Error(`Choose a set: ${Object.keys(SETS).join(', ')}  e.g. npm run import:flowers -- loose "C:\\path\\to\\photos"`);
  for (const c of CATEGORIES[setName] || []) {
    await pool.query(
      `INSERT INTO categories (department, slug, name, name_te, icon, is_purpose, sort_order, description)
       VALUES ('flowers', $1, $2, $3, $4, TRUE, $5, $6) ON CONFLICT (slug) DO NOTHING`,
      [c.slug, c.name, c.name_te, c.icon, c.sort_order, c.description || null],
    );
  }
  let summary;
  for (const dir of set.subdirs ? set.subdirs.map((d) => `${srcDir}/${d}`) : [srcDir]) {
    const s = await importPhotos({ srcDir: dir, items: set.items, department: 'flowers', folder: set.folder });
    summary = summary ? { matched: summary.matched + s.matched, created: summary.created + s.created, renamed: summary.renamed + s.renamed, photos: summary.photos + s.photos, skipped: [...summary.skipped, ...s.skipped] } : s;
  }
  if (setName === 'ayyappa') await ayyappaExtras(srcDir);

  // Existing sample products marked with `cat` also go into the set's tile
  for (const def of Object.values(set.items).filter((d) => d.cat)) {
    await pool.query(
      `INSERT INTO product_categories (product_id, category_id)
       SELECT p.id, c.id FROM products p, categories c WHERE p.slug = $1 AND c.slug = $2 ON CONFLICT DO NOTHING`,
      [def.slug, def.cat],
    );
  }
  if (setName === 'garlands') {
    // First tiles: Vidi poolu, Dandalu, Pooja aakulu, then Daily pooja …
    await pool.query("UPDATE categories SET sort_order = -3 WHERE slug = 'loose-flowers' AND sort_order = -1");
  }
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
