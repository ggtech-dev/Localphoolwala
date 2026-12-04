// Seeds sample categories, products, delivery areas/slots, a festival collection and the first admin.
// SAFE: it only seeds an EMPTY catalogue and never overwrites existing data.
// Sample product pictures are generated as SVG illustrations; replace them with real photos from the admin portal.
import fs from 'node:fs/promises';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import { pool, withTransaction } from '../src/db.js';
import { UPLOAD_ROOT } from '../src/lib/uploads.js';
import { DEFAULT_SETTINGS } from '../src/lib/settings.js';
import { todayIST, addDays } from '../src/lib/time.js';

// ---------------------------------------------------------------------------
// Categories
// ---------------------------------------------------------------------------
const CATEGORIES = [
  ['daily-pooja', 'Daily Pooja', 'నిత్య పూజ', '🪔', true, 'Loose flowers, small garlands and ready pooja sets for every day.'],
  ['bouquets', 'Bouquets', 'బొకేలు', '💐', true, 'Birthday, anniversary, congratulations and just-because bouquets.'],
  ['weddings', 'Weddings', 'పెళ్ళి', '💍', true, 'Varmala, bridal hair flowers and wedding decoration sets.'],
  ['functions', 'Functions & Ceremonies', 'శుభకార్యాలు', '🎉', true, 'Housewarming, naming ceremony, birthdays and family events.'],
  ['festivals', 'Telangana Festivals', 'పండుగలు', '🌼', true, 'Bathukamma, Bonalu, Ugadi, Sankranti, Dasara, Diwali and more.'],
  ['decorations', 'Home & Door Decorations', 'అలంకరణ', '🏵️', true, 'Torans, entrance garlands and flower strings.'],
  ['temple-offerings', 'Temple Offerings', 'గుడి పూజ', '🛕', false, 'Garlands, baskets and larger flower sets for the temple.'],
  ['loose-flowers', 'Loose Flowers & Petals', 'విడి పూలు', '🌸', false, 'Fresh loose flowers by weight, string or piece.'],
  ['other-occasions', 'Other Occasions', 'ఇతర సందర్భాలు', '🕊️', false, 'Congratulations, thank-you and condolence flowers.'],
  ['custom-bulk', 'Custom & Bulk Orders', 'ప్రత్యేక ఆర్డర్లు', '📋', false, 'Large orders for weddings, temples and functions — ask us for a quote.'],
];

// ---------------------------------------------------------------------------
// Products  [slug, name, name_te, price, unit, unit_label, categories, extra]
// ---------------------------------------------------------------------------
const BOUQUET_SIZES = [['Size', 'Small (6 stems)', -200], ['Size', 'Regular (12 stems)', 0, true], ['Size', 'Large (24 stems)', 450]];
const WRAPS = [['Wrapping', 'Kraft paper', 0, true], ['Wrapping', 'Premium satin wrap', 100], ['Wrapping', 'Cane basket', 150]];
const COLOURS = (list) => list.map((c, i) => ['Colour', c, 0, i === 0]);

const FLOWERS = [
  // ----- Loose flowers / daily pooja -----
  { slug: 'marigold-banti-loose', name: 'Marigold (Banti) – Loose', name_te: 'బంతి పూలు', price: 120, unit: 'kg', unit_label: 'per kg', min_qty: 0.25, qty_step: 0.25, max_qty: 20,
    cats: ['loose-flowers', 'daily-pooja', 'festivals'], colors: ['orange', 'yellow'], tags: ['pooja', 'festival', 'diwali', 'dasara'], stock: 40, featured: true,
    short: 'Fresh orange & yellow marigolds for pooja and decoration', emoji: '🌼', bg: ['#ffb703', '#fb8500'] },
  { slug: 'jasmine-malle-string', name: 'Jasmine (Malle) String', name_te: 'మల్లెపూల దండ', price: 60, unit: 'string', unit_label: '1 mura (approx. 1.2 m)', max_qty: 30,
    cats: ['loose-flowers', 'daily-pooja', 'weddings'], colors: ['white'], tags: ['pooja', 'hair', 'wedding'], stock: 60, featured: true,
    short: 'Hand-strung fragrant jasmine for pooja or hair', emoji: '🤍', bg: ['#f1faee', '#a8dadc'], delivery_note: 'Best delivered in the early morning slot.' },
  { slug: 'chrysanthemum-chamanthi-loose', name: 'Chrysanthemum (Chamanthi) – Loose', name_te: 'చామంతి పూలు', price: 200, unit: 'kg', unit_label: 'per kg', min_qty: 0.25, qty_step: 0.25, max_qty: 20,
    cats: ['loose-flowers', 'daily-pooja', 'festivals'], colors: ['yellow', 'white'], tags: ['pooja', 'bathukamma'], stock: 25, emoji: '🌻', bg: ['#ffe066', '#f4a261'] },
  { slug: 'rose-petals-pack', name: 'Rose Petals', name_te: 'గులాబీ రేకులు', price: 90, unit: 'pack', unit_label: '250 g', max_qty: 40,
    cats: ['loose-flowers', 'weddings', 'functions'], colors: ['red', 'pink'], tags: ['wedding', 'welcome', 'pooja'], stock: 30, emoji: '🌹', bg: ['#ff8fab', '#c9184a'] },
  { slug: 'lotus-tamara', name: 'Lotus (Tamara Puvvu)', name_te: 'తామర పువ్వు', price: 40, unit: 'piece', unit_label: '1 flower', max_qty: 50,
    cats: ['loose-flowers', 'temple-offerings', 'daily-pooja'], colors: ['pink'], tags: ['pooja', 'lakshmi', 'temple'], stock: 40, emoji: '🪷', bg: ['#ffc8dd', '#e56b6f'] },
  { slug: 'tulsi-mala', name: 'Tulsi Mala', name_te: 'తులసి మాల', price: 50, unit: 'garland', unit_label: 'approx. 2 ft', max_qty: 20,
    cats: ['daily-pooja', 'temple-offerings'], colors: ['green'], tags: ['pooja', 'temple', 'vishnu'], stock: 20, emoji: '🌿', bg: ['#b7e4c7', '#2d6a4f'] },
  { slug: 'daily-pooja-set-small', name: 'Daily Pooja Set – Small', name_te: 'నిత్య పూజ సెట్ – చిన్నది', price: 99, unit: 'set', unit_label: 'for a home altar',
    cats: ['daily-pooja'], colors: ['mixed'], tags: ['pooja', 'daily'], stock: 50, featured: true, emoji: '🪔', bg: ['#ffd166', '#ef476f'],
    short: 'Everything for a simple daily pooja', contents: 'Marigold 100 g, half mura jasmine, 5 roses, 5 chamanthi, tulsi sprig' },
  { slug: 'daily-pooja-set-large', name: 'Daily Pooja Set – Large', name_te: 'నిత్య పూజ సెట్ – పెద్దది', price: 199, unit: 'set', unit_label: 'for larger pooja rooms',
    cats: ['daily-pooja', 'temple-offerings'], colors: ['mixed'], tags: ['pooja', 'daily', 'friday'], stock: 30, emoji: '🛕', bg: ['#f77f00', '#d62828'],
    contents: 'Marigold 250 g, 1 mura jasmine, 10 roses, chamanthi 100 g, 2 lotus, small rose garland' },
  // ----- Temple -----
  { slug: 'rose-garland-temple', name: 'Rose Garland', name_te: 'గులాబీ దండ', price: 250, unit: 'garland', unit_label: 'approx. 3 ft',
    cats: ['temple-offerings', 'functions'], colors: ['red'], tags: ['temple', 'welcome', 'pooja'], stock: 15, emoji: '🌹', bg: ['#e63946', '#9d0208'] },
  { slug: 'temple-flower-basket', name: 'Temple Flower Basket', name_te: 'గుడి పూల బుట్ట', price: 349, unit: 'basket', unit_label: 'medium cane basket',
    cats: ['temple-offerings'], colors: ['mixed'], tags: ['temple', 'offering'], stock: 12, emoji: '🧺', bg: ['#ffb4a2', '#b5838d'],
    contents: 'Roses, marigold, jasmine string, lotus, betel leaves, in a reusable basket' },
  { slug: 'marigold-garland-big', name: 'Big Marigold Garland (Temple)', name_te: 'పెద్ద బంతి దండ', price: 450, unit: 'garland', unit_label: 'approx. 5 ft, thick',
    cats: ['temple-offerings', 'decorations', 'festivals'], colors: ['orange'], tags: ['temple', 'deity', 'festival'], stock: 10, lead: 4, emoji: '🏵️', bg: ['#ff9f1c', '#e85d04'] },
  // ----- Bouquets -----
  { slug: 'red-roses-bouquet', name: 'Classic Red Roses Bouquet', name_te: 'ఎర్ర గులాబీ బొకే', price: 549, unit: 'bunch', unit_label: '12 stems, regular',
    cats: ['bouquets'], colors: ['red', 'pink', 'yellow', 'white'], tags: ['birthday', 'anniversary', 'love', 'just-because'], stock: 20, featured: true, custom: true,
    options: [...BOUQUET_SIZES, ...WRAPS, ...COLOURS(['Red', 'Pink', 'Yellow', 'White', 'Mixed'])], emoji: '🌹', bg: ['#ff4d6d', '#800f2f'],
    short: 'Choose size, colour and wrapping', contents: 'Fresh roses, seasonal fillers, wrapping of your choice, message card' },
  { slug: 'mixed-flower-bouquet', name: 'Mixed Flower Bouquet', name_te: 'మిక్స్ పూల బొకే', price: 699, unit: 'bunch', unit_label: 'regular',
    cats: ['bouquets', 'other-occasions'], colors: ['mixed'], tags: ['birthday', 'congratulations', 'thank-you', 'just-because'], stock: 15, featured: true, custom: true,
    options: [['Size', 'Regular', 0, true], ['Size', 'Large', 400], ...WRAPS], emoji: '💐', bg: ['#c77dff', '#ff6d00'],
    contents: 'Gerberas, roses, carnations and seasonal greens' },
  { slug: 'premium-orchid-lily-bouquet', name: 'Premium Orchid & Lily Bouquet', name_te: 'ఆర్కిడ్ & లిల్లీ బొకే', price: 1499, compare: 1699, unit: 'bunch', unit_label: 'premium',
    cats: ['bouquets'], colors: ['purple', 'white'], tags: ['anniversary', 'premium', 'congratulations'], stock: 6, lead: 3, custom: true,
    options: [['Wrapping', 'Premium satin wrap', 0, true], ['Wrapping', 'Glass vase', 350]], emoji: '🌺', bg: ['#7b2cbf', '#e0aaff'],
    contents: 'Purple orchids, white Asiatic lilies, eucalyptus, satin ribbon' },
  { slug: 'birthday-bright-bouquet', name: 'Birthday Bright Bouquet', name_te: 'పుట్టినరోజు బొకే', price: 649, unit: 'bunch', unit_label: '10 gerberas',
    cats: ['bouquets', 'functions'], colors: ['orange', 'yellow', 'pink'], tags: ['birthday'], stock: 12, custom: true, options: [...WRAPS], emoji: '🎂', bg: ['#ffbe0b', '#fb5607'] },
  { slug: 'anniversary-hearts-bouquet', name: 'Anniversary Hearts Bouquet', name_te: 'వార్షికోత్సవ బొకే', price: 899, unit: 'bunch', unit_label: '20 roses in heart wrap',
    cats: ['bouquets'], colors: ['red'], tags: ['anniversary', 'love'], stock: 8, lead: 2, emoji: '❤️', bg: ['#ff006e', '#8338ec'] },
  { slug: 'get-well-sunshine-bouquet', name: 'Get Well Soon Sunshine Bouquet', name_te: 'త్వరగా కోలుకోండి బొకే', price: 749, unit: 'bunch', unit_label: '5 sunflowers + fillers',
    cats: ['bouquets', 'other-occasions'], colors: ['yellow'], tags: ['get-well-soon'], stock: 6, emoji: '🌻', bg: ['#ffd60a', '#ff9e00'] },
  { slug: 'thank-you-carnations', name: 'Thank You Carnations', name_te: 'ధన్యవాదాల బొకే', price: 499, unit: 'bunch', unit_label: '12 carnations',
    cats: ['bouquets', 'other-occasions'], colors: ['pink'], tags: ['thank-you'], stock: 10, emoji: '🌸', bg: ['#ffafcc', '#cdb4db'] },
  { slug: 'congratulations-bouquet', name: 'Congratulations Bouquet', name_te: 'అభినందనల బొకే', price: 799, unit: 'bunch', unit_label: 'large mixed',
    cats: ['bouquets', 'other-occasions'], colors: ['mixed'], tags: ['congratulations'], stock: 8, emoji: '🎊', bg: ['#06d6a0', '#118ab2'] },
  { slug: 'build-your-own-bouquet', name: 'Build Your Own Bouquet', name_te: 'మీకు నచ్చిన బొకే', price: 399, unit: 'bunch', unit_label: 'base bouquet',
    cats: ['bouquets'], colors: ['mixed'], tags: ['custom', 'birthday', 'just-because'], stock: 20, custom: true, emoji: '🎨', bg: ['#4cc9f0', '#f72585'],
    options: [['Flower', 'Roses', 0, true], ['Flower', 'Gerberas', 50], ['Flower', 'Lilies', 250], ['Flower', 'Orchids', 450],
      ...COLOURS(['Red', 'Pink', 'Yellow', 'White', 'Mixed']), ['Size', 'Small', 0, true], ['Size', 'Medium', 250], ['Size', 'Large', 550], ...WRAPS],
    short: 'Pick the flower, colour, size and wrapping — price updates as you choose' },
  { slug: 'condolence-white-wreath', name: 'Condolence White Wreath', name_te: 'సంతాప పుష్పగుచ్ఛం', price: 1299, unit: 'piece', unit_label: 'approx. 2 ft wreath',
    cats: ['other-occasions'], colors: ['white'], tags: ['condolence', 'sympathy'], stock: 4, lead: 3, emoji: '🕊️', bg: ['#e9ecef', '#6c757d'] },
  // ----- Weddings -----
  { slug: 'varmala-rose-jasmine', name: 'Varmala / Jaimala (Pair)', name_te: 'వరమాల (జత)', price: 2999, unit: 'set', unit_label: 'pair of garlands',
    cats: ['weddings'], colors: ['red', 'white'], tags: ['wedding', 'varmala'], stock: 3, lead: 24, featured: true, custom: true,
    options: [['Style', 'Rose & jasmine', 0, true], ['Style', 'Orchid & rose', 1200], ['Style', 'Carnation & tuberose', -500]], emoji: '💍', bg: ['#d00000', '#ffba08'],
    delivery_note: 'Made to order — needs 24 hours notice.' },
  { slug: 'bridal-hair-flowers-jada', name: 'Bridal Hair Flowers (Poola Jada)', name_te: 'పూల జడ', price: 1499, unit: 'set', unit_label: 'full-length jada',
    cats: ['weddings'], colors: ['white', 'red'], tags: ['wedding', 'bride', 'hair'], stock: 4, lead: 24, emoji: '👰', bg: ['#fefae0', '#bc6c25'],
    delivery_note: 'Made to order — needs 24 hours notice.' },
  { slug: 'wedding-mandap-decoration', name: 'Wedding Mandap Decoration Set', name_te: 'పెళ్ళి మండపం అలంకరణ', price: 14999, unit: 'set', unit_label: 'standard mandap',
    cats: ['weddings', 'custom-bulk'], colors: ['mixed'], tags: ['wedding', 'decoration', 'mandap'], stock: 1, lead: 48, track: true, emoji: '🎪', bg: ['#9d0208', '#f48c06'],
    contents: 'Marigold & rose strings, entrance toran, mandap pillar garlands, stage backdrop flowers', delivery_note: 'Our team installs on site. Needs 48 hours notice.' },
  // ----- Functions -----
  { slug: 'housewarming-pooja-set', name: 'Gruhapravesam Toran & Pooja Set', name_te: 'గృహప్రవేశం సెట్', price: 899, unit: 'set', unit_label: 'complete set',
    cats: ['functions', 'decorations'], colors: ['orange', 'green'], tags: ['housewarming', 'gruhapravesam', 'pooja'], stock: 8, lead: 6, emoji: '🏠', bg: ['#ffb703', '#2a9d8f'],
    contents: 'Mango leaf & marigold toran, 2 garlands, loose flowers 500 g, jasmine 2 mura' },
  { slug: 'naming-ceremony-cradle-decor', name: 'Naming Ceremony Cradle Decoration', name_te: 'బారసాల ఉయ్యాల అలంకరణ', price: 2499, unit: 'set', unit_label: 'one cradle',
    cats: ['functions'], colors: ['pink', 'white'], tags: ['naming-ceremony', 'barasala', 'baby'], stock: 2, lead: 24, emoji: '👶', bg: ['#ffc8dd', '#bde0fe'] },
  { slug: 'welcome-rose-garlands-10', name: 'Guest Welcome Garlands (10)', name_te: 'స్వాగత దండలు (10)', price: 1199, unit: 'set', unit_label: '10 small garlands',
    cats: ['functions', 'weddings'], colors: ['red', 'orange'], tags: ['welcome', 'function', 'birthday'], stock: 6, lead: 6, emoji: '🙏', bg: ['#e76f51', '#f4a261'] },
  // ----- Festivals -----
  { slug: 'bathukamma-flower-set', name: 'Bathukamma Flower Set', name_te: 'బతుకమ్మ పూల సెట్', price: 599, unit: 'set', unit_label: 'for one medium Bathukamma',
    cats: ['festivals'], colors: ['yellow', 'pink', 'orange'], tags: ['bathukamma', 'festival', 'telangana'], stock: 25, months: [9, 10], emoji: '🌼', bg: ['#ffd60a', '#e5383b'],
    contents: 'Tangedu, gunugu, chamanthi, banti, lotus and seasonal flowers' },
  { slug: 'bonalu-offering-set', name: 'Bonalu Offering Flower Set', name_te: 'బోనాలు పూల సెట్', price: 449, unit: 'set', unit_label: 'one bonam',
    cats: ['festivals', 'temple-offerings'], colors: ['red', 'yellow'], tags: ['bonalu', 'festival', 'telangana'], stock: 20, months: [6, 7, 8], emoji: '🏺', bg: ['#f77f00', '#9d0208'] },
  { slug: 'ugadi-mango-leaf-toran', name: 'Ugadi Mango Leaf & Marigold Toran', name_te: 'ఉగాది తోరణం', price: 349, unit: 'piece', unit_label: 'approx. 5 ft',
    cats: ['festivals', 'decorations'], colors: ['green', 'orange'], tags: ['ugadi', 'festival', 'toran'], stock: 20, months: [3, 4], emoji: '🥭', bg: ['#80b918', '#f48c06'] },
  { slug: 'sankranti-festive-pack', name: 'Sankranti Festive Flower Pack', name_te: 'సంక్రాంతి పూల ప్యాక్', price: 499, unit: 'pack', unit_label: 'for 3 days of pooja',
    cats: ['festivals'], colors: ['yellow', 'orange'], tags: ['sankranti', 'pongal', 'festival'], stock: 30, months: [12, 1], featured: true, emoji: '🪁', bg: ['#ffbe0b', '#3a86ff'],
    contents: 'Marigold 500 g, chamanthi 250 g, 3 mura jasmine, 2 small garlands, rose petals for rangoli' },
  { slug: 'diwali-dasara-marigold-toran', name: 'Dasara & Diwali Marigold Toran', name_te: 'దసరా దీపావళి తోరణం', price: 299, unit: 'piece', unit_label: 'approx. 5 ft',
    cats: ['festivals', 'decorations'], colors: ['orange', 'yellow'], tags: ['diwali', 'dasara', 'toran'], stock: 30, emoji: '🪔', bg: ['#ff9f1c', '#6a040f'] },
  { slug: 'ganesh-chaturthi-pooja-flowers', name: 'Ganesh Chaturthi Pooja Flowers', name_te: 'వినాయక చవితి పూలు', price: 399, unit: 'set', unit_label: 'with 21 patri leaves',
    cats: ['festivals', 'daily-pooja'], colors: ['red', 'orange'], tags: ['ganesh-chaturthi', 'vinayaka', 'festival'], stock: 25, months: [8, 9], emoji: '🐘', bg: ['#e63946', '#ffb703'] },
  // ----- Decorations -----
  { slug: 'entrance-marigold-strings', name: 'Entrance Marigold Strings', name_te: 'గుమ్మం బంతి దండలు', price: 249, unit: 'set', unit_label: '5 strings × 5 ft',
    cats: ['decorations', 'functions'], colors: ['orange', 'yellow'], tags: ['decoration', 'function', 'festival'], stock: 20, emoji: '🎏', bg: ['#fb8500', '#ffb703'] },
  { slug: 'jasmine-rose-door-toran', name: 'Jasmine & Rose Door Toran', name_te: 'మల్లె గులాబీ తోరణం', price: 599, unit: 'piece', unit_label: 'approx. 4 ft',
    cats: ['decorations', 'weddings'], colors: ['white', 'red'], tags: ['decoration', 'wedding', 'toran'], stock: 8, lead: 6, emoji: '🚪', bg: ['#f8edeb', '#e5989b'] },
  // ----- Flower + fruit combo (shown only once Fruits is enabled) -----
  { slug: 'flower-fruit-pooja-combo', name: 'Flower & Fruit Pooja Combo', name_te: 'పూలు & పండ్ల పూజ కాంబో', price: 239, unit: 'set', unit_label: 'ready for pooja',
    cats: ['daily-pooja'], colors: ['mixed'], tags: ['pooja', 'combo', 'friday'], stock: 20, combo: true, includes_fruits: true, emoji: '🍌', bg: ['#ffd166', '#06d6a0'],
    short: 'Flowers + fruits for pooja in one box — save ₹31',
    combo_items: [['Marigold', '100 g', 30], ['Jasmine', '1 mura', 60], ['Roses', '5 stems', 50], ['Bananas', '6 pcs', 30], ['Apples', '2 pcs', 60], ['Coconut', '1 pc', 40]] },
];

const FRUITS = [
  { slug: 'banana-robusta', name: 'Bananas (Robusta)', name_te: 'అరటిపండ్లు', price: 60, unit: 'dozen', unit_label: '12 pieces', stock: 40, tags: ['daily', 'pooja'], emoji: '🍌', bg: ['#ffe066', '#ffd43b'], attrs: { ripeness: 'Ready to eat' } },
  { slug: 'apple-shimla', name: 'Apples (Shimla)', name_te: 'ఆపిల్', price: 220, unit: 'kg', unit_label: 'approx. 5–6 pieces', min_qty: 0.5, qty_step: 0.5, stock: 30, tags: ['daily'], emoji: '🍎', bg: ['#ff6b6b', '#c92a2a'], attrs: { grade: 'A' } },
  { slug: 'pomegranate', name: 'Pomegranate', name_te: 'దానిమ్మ', price: 180, unit: 'kg', unit_label: 'approx. 3–4 pieces', min_qty: 0.5, qty_step: 0.5, stock: 25, tags: ['daily'], emoji: '❤️', bg: ['#e03131', '#862e9c'] },
  { slug: 'guava', name: 'Guava (Jama)', name_te: 'జామపండ్లు', price: 80, unit: 'kg', unit_label: 'per kg', min_qty: 0.5, qty_step: 0.5, stock: 25, tags: ['daily', 'seasonal'], emoji: '🍐', bg: ['#a9e34b', '#5c940d'] },
  { slug: 'sapota-chikoo', name: 'Sapota (Chikoo)', name_te: 'సపోటా', price: 90, unit: 'kg', unit_label: 'per kg', min_qty: 0.5, qty_step: 0.5, stock: 20, tags: ['daily'], emoji: '🥔', bg: ['#d9a066', '#8b5e34'] },
  { slug: 'banganapalle-mango', name: 'Banganapalle Mangoes', name_te: 'బంగినపల్లి మామిడి', price: 150, unit: 'kg', unit_label: 'per kg', min_qty: 1, qty_step: 0.5, stock: 40, months: [4, 5, 6], tags: ['seasonal'], emoji: '🥭', bg: ['#ffd43b', '#f08c00'], attrs: { ripeness: 'Ripe' } },
  { slug: 'custard-apple-seetaphal', name: 'Custard Apple (Seetaphal)', name_te: 'సీతాఫలం', price: 120, unit: 'kg', unit_label: 'per kg', min_qty: 0.5, qty_step: 0.5, stock: 15, months: [9, 10, 11, 12], tags: ['seasonal'], emoji: '🍏', bg: ['#b2f2bb', '#2b8a3e'] },
  { slug: 'tender-coconut-pooja', name: 'Coconut (for pooja)', name_te: 'కొబ్బరికాయ', price: 40, unit: 'piece', unit_label: '1 coconut', stock: 60, tags: ['pooja'], emoji: '🥥', bg: ['#e9ecef', '#795548'] },
  { slug: 'pooja-fruit-pack', name: 'Pooja Fruit Pack (5 fruits)', name_te: 'పూజ పండ్ల ప్యాక్', price: 249, unit: 'pack', unit_label: '5 varieties', stock: 25, combo: true, tags: ['pooja'], emoji: '🍇', bg: ['#9775fa', '#f783ac'],
    combo_items: [['Bananas', '6 pcs', 30], ['Apples', '2 pcs', 60], ['Pomegranate', '1 pc', 50], ['Guava', '2 pcs', 30], ['Seasonal fruit', '2 pcs', 60], ['Coconut', '1 pc', 40]] },
  { slug: 'seasonal-fruit-gift-basket', name: 'Seasonal Fruit Gift Basket', name_te: 'పండ్ల బహుమతి బుట్ట', price: 1199, compare: 1399, unit: 'basket', unit_label: 'approx. 4 kg', stock: 6, lead: 3, tags: ['gift', 'get-well-soon'], emoji: '🧺', bg: ['#ff922b', '#51cf66'],
    contents: 'Seasonal fruits arranged in a cane basket with cellophane wrap and card' },
  { slug: 'fruit-flower-gift-basket', name: 'Fruit & Flower Gift Basket', name_te: 'పండ్లు & పూల బుట్ట', price: 1599, unit: 'basket', unit_label: 'large', stock: 4, lead: 4, combo: true, includes_fruits: true, tags: ['gift', 'anniversary'], emoji: '🎁', bg: ['#f06595', '#fcc419'],
    combo_items: [['Seasonal fruits', '3 kg', 900], ['Mixed flower bunch', 'regular', 600], ['Cane basket & wrap', '1', 250]] },
  { slug: 'function-fruit-tray', name: 'Fruit Tray for Functions', name_te: 'శుభకార్య పండ్ల ట్రే', price: 1999, unit: 'tray', unit_label: 'serves 20', stock: 5, lead: 24, tags: ['function', 'wedding'], emoji: '🍉', bg: ['#ff8787', '#69db7c'],
    delivery_note: 'Cut fresh on the day — needs 24 hours notice.' },
];

// ---------------------------------------------------------------------------
// Delivery areas and slots (sample — edit in Admin → Delivery)
// ---------------------------------------------------------------------------
const AREAS = [
  ['Hyderabad Central', 'Hyderabad', ['500001', '500002', '500004', '500012', '500020', '500027', '500028', '500029', '500034', '500082'], 40, 999, 199, true, 90, 30],
  ['Secunderabad', 'Secunderabad', ['500003', '500015', '500017', '500025', '500026', '500061', '500080', '500094'], 50, 999, 199, true, 90, 30],
  ['Gachibowli & HITEC City', 'Hyderabad', ['500019', '500032', '500046', '500081', '500084', '500089', '500033'], 60, 1199, 299, true, 120, 40],
  ['Kukatpally & Miyapur', 'Hyderabad', ['500018', '500049', '500072', '500085', '500090'], 60, 1199, 249, true, 120, 40],
  ['LB Nagar & Dilsukhnagar', 'Hyderabad', ['500035', '500036', '500060', '500068', '500074'], 50, 999, 199, true, 90, 30],
  ['Warangal', 'Warangal', ['506001', '506002', '506007'], 80, 1499, 299, false, 120, 0],
];
const SLOTS = [
  ['Early morning 6–8 AM (pooja)', '06:00', '08:00', 20, 600],
  ['Morning 8–11 AM', '08:00', '11:00', 15, 90],
  ['Afternoon 11 AM–2 PM', '11:00', '14:00', 15, 90],
  ['Afternoon 2–5 PM', '14:00', '17:00', 15, 90],
  ['Evening 5–9 PM', '17:00', '21:00', 15, 120],
];

// ---------------------------------------------------------------------------
function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
function svgFor(p) {
  const [a, b] = p.bg;
  const words = p.name.split(' ');
  const lines = [];
  let cur = '';
  for (const w of words) {
    if ((cur + ' ' + w).trim().length > 22) {
      lines.push(cur.trim());
      cur = w;
    } else cur += ` ${w}`;
  }
  lines.push(cur.trim());
  const text = lines.slice(0, 3).map((l, i) => `<text x="300" y="${470 + i * 40}" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="32" font-weight="600" fill="#ffffff">${esc(l)}</text>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600" viewBox="0 0 600 600">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>
<radialGradient id="r" cx="0.5" cy="0.38" r="0.45"><stop offset="0" stop-color="#ffffff" stop-opacity="0.55"/><stop offset="1" stop-color="#ffffff" stop-opacity="0"/></radialGradient></defs>
<rect width="600" height="600" fill="url(#g)"/><circle cx="300" cy="240" r="200" fill="url(#r)"/>
<text x="300" y="300" text-anchor="middle" font-size="190">${p.emoji}</text>
<rect x="0" y="420" width="600" height="180" fill="#000000" fill-opacity="0.18"/>${text}</svg>`;
}

async function insertProduct(c, department, p, catIds, imgDir) {
  const { rows } = await c.query(
    `INSERT INTO products (department, slug, name, name_te, short_description, contents, unit, unit_label, price, compare_at_price,
                           min_qty, qty_step, max_qty, is_featured, is_customizable, is_combo, includes_fruits, track_stock,
                           default_daily_stock, occasion_tags, colors, available_months, lead_time_hours, delivery_note, attributes, sort_order)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, TRUE, $18, $19, $20, $21, $22, $23, $24, $25)
     RETURNING id`,
    [department, p.slug, p.name, p.name_te, p.short || null, p.contents || null, p.unit, p.unit_label, p.price, p.compare || null,
      p.min_qty || 1, p.qty_step || 1, p.max_qty || 50, !!p.featured, !!p.custom, !!p.combo, !!p.includes_fruits,
      p.stock, p.tags || [], p.colors || [], p.months || null, p.lead || 0, p.delivery_note || null, JSON.stringify(p.attrs || {}), p.sort || 0],
  );
  const id = rows[0].id;
  for (const slug of p.cats || []) await c.query('INSERT INTO product_categories VALUES ($1, $2)', [id, catIds[slug]]);
  for (const [i, [group, name, delta, def]] of (p.options || []).entries()) {
    await c.query('INSERT INTO product_options (product_id, group_name, name, price_delta, is_default, sort_order) VALUES ($1, $2, $3, $4, $5, $6)', [id, group, name, delta, !!def, i]);
  }
  for (const [i, [name, qty, value]] of (p.combo_items || []).entries()) {
    await c.query('INSERT INTO combo_items (product_id, item_name, quantity_label, value, sort_order) VALUES ($1, $2, $3, $4, $5)', [id, name, qty, value, i]);
  }
  const file = `${p.slug}.svg`;
  await fs.writeFile(path.join(imgDir, file), svgFor(p));
  await c.query('INSERT INTO product_images (product_id, url, alt) VALUES ($1, $2, $3)', [id, `/uploads/samples/${file}`, p.name]);
  return id;
}

async function main() {
  const { rows: existing } = await pool.query('SELECT (SELECT COUNT(*) FROM products) AS products, (SELECT COUNT(*) FROM admin_users) AS admins');
  const imgDir = path.join(UPLOAD_ROOT, 'samples');
  await fs.mkdir(imgDir, { recursive: true });

  await withTransaction(async (c) => {
    // Default settings (only keys that don't exist yet)
    for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
      await c.query('INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO NOTHING', [key, JSON.stringify(value)]);
    }

    if (existing[0].products > 0) {
      console.log('Catalogue already has products — skipping sample data (nothing overwritten).');
    } else {
      const catIds = {};
      for (const [i, [slug, name, te, icon, purpose, desc]] of CATEGORIES.entries()) {
        const { rows } = await c.query(
          'INSERT INTO categories (department, slug, name, name_te, icon, is_purpose, description, sort_order) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id',
          ['flowers', slug, name, te, icon, purpose, desc, i],
        );
        catIds[slug] = rows[0].id;
      }
      const ids = {};
      for (const [i, p] of FLOWERS.entries()) ids[p.slug] = await insertProduct(c, 'flowers', { ...p, sort: i }, catIds, imgDir);
      for (const [i, p] of FRUITS.entries()) ids[p.slug] = await insertProduct(c, 'fruits', { ...p, sort: i }, catIds, imgDir);

      // Similar substitutes (suggested to customers; never applied silently)
      const subs = [
        ['red-roses-bouquet', 'mixed-flower-bouquet'], ['red-roses-bouquet', 'anniversary-hearts-bouquet'],
        ['mixed-flower-bouquet', 'birthday-bright-bouquet'], ['birthday-bright-bouquet', 'mixed-flower-bouquet'],
        ['marigold-banti-loose', 'chrysanthemum-chamanthi-loose'], ['chrysanthemum-chamanthi-loose', 'marigold-banti-loose'],
        ['daily-pooja-set-small', 'daily-pooja-set-large'], ['rose-garland-temple', 'tulsi-mala'],
        ['premium-orchid-lily-bouquet', 'congratulations-bouquet'], ['apple-shimla', 'pomegranate'], ['guava', 'sapota-chikoo'],
      ];
      for (const [a, b] of subs) await c.query('INSERT INTO product_substitutes VALUES ($1, $2)', [ids[a], ids[b]]);

      for (const [name, city, pins, fee, free, min, asap, eta, asapFee] of AREAS) {
        await c.query(
          `INSERT INTO delivery_areas (name, city, pincodes, delivery_fee, free_delivery_above, min_order_amount, asap_enabled, asap_eta_minutes, asap_fee)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [name, city, pins, fee, free, min, asap, eta, asapFee],
        );
      }
      for (const [i, [label, s, e, cap, cutoff]] of SLOTS.entries()) {
        await c.query('INSERT INTO delivery_slots (label, start_time, end_time, capacity, cutoff_minutes, sort_order) VALUES ($1, $2, $3, $4, $5, $6)', [label, s, e, cap, cutoff, i]);
      }

      // Festival collection active now (Sankranti) — edit dates in Admin → Collections
      const today = todayIST();
      const { rows: col } = await c.query(
        `INSERT INTO collections (slug, name, name_te, description, starts_on, ends_on) VALUES
         ('sankranti-specials', 'Sankranti Specials', 'సంక్రాంతి ప్రత్యేకం', 'Fresh flowers for Bhogi, Sankranti and Kanuma — rangoli petals, torans and pooja packs.', $1, $2) RETURNING id`,
        [today, addDays(today, 60)],
      );
      for (const s of ['sankranti-festive-pack', 'marigold-banti-loose', 'diwali-dasara-marigold-toran', 'rose-petals-pack', 'entrance-marigold-strings']) {
        await c.query('INSERT INTO collection_products VALUES ($1, $2)', [col[0].id, ids[s]]);
      }
      console.log(`Seeded ${CATEGORIES.length} categories, ${FLOWERS.length} flower products, ${FRUITS.length} fruit products, ${AREAS.length} areas, ${SLOTS.length} slots.`);
    }

    if (existing[0].admins > 0) {
      console.log('Admin users already exist — not creating another.');
    } else {
      const email = (process.env.SEED_ADMIN_EMAIL || 'admin@flowers.local').toLowerCase();
      const password = process.env.SEED_ADMIN_PASSWORD;
      if (!password || password.length < 8) throw new Error('Set SEED_ADMIN_PASSWORD (8+ characters) in backend/.env');
      await c.query("INSERT INTO admin_users (email, name, role, password_hash) VALUES ($1, $2, 'owner', $3)", [email, process.env.SEED_ADMIN_NAME || 'Store Owner', await bcrypt.hash(password, 12)]);
      console.log(`Created owner admin: ${email}  (password from SEED_ADMIN_PASSWORD — change it after first login)`);
    }
  });
  await pool.end();
}

main().catch(async (err) => {
  console.error(`Seed failed: ${err.message}`);
  await pool.end();
  process.exit(1);
});
