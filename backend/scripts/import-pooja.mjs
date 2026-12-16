// Adds the Pooja Stores catalogue (department 'pooja') to seed/catalog.json and makes its photos.
// Photos come from the AI-generated pooja image folder: each 768px PNG becomes a 512px webp in
// seed/images/products/pooja/ (and one per category in seed/images/categories/), drawn with the installed Chrome.
//
//   node scripts/import-pooja.mjs "F:/Images/pooja_items_telangana_ai_generated"
//   npm run seed:catalog            (then loads them into the database)
//
// Safe to re-run: the pooja entries in catalog.json are replaced, flowers and fruits are left alone.
// Not included on purpose: the "Flowers Decoration" and Bathukamma flowers (flower shops sell those) and crackers (licence).
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const seedDir = path.resolve(here, '../seed');
const SRC = process.argv[2];
if (!SRC || !fs.existsSync(SRC)) { console.error('Give the pooja image folder, e.g. node scripts/import-pooja.mjs "F:/Images/pooja_items_telangana_ai_generated"'); process.exit(1); }

// slug, name, Telugu, icon, cover photo (a product slug), description
const CATS = [
  ['pooja-daily', 'Daily Pooja', 'నిత్య పూజ', '🪔', 'kumkum', 'Kumkum, pasupu, camphor, agarbatti, wicks, ghee and deepam oil.'],
  ['pooja-kits', 'Vratham & Pooja Kits', 'వ్రతం & పూజ కిట్లు', '🎁', 'satyanarayana-vratham-kit', 'Everything for the pooja in one box — just add flowers and fruits.'],
  ['pooja-kalasam', 'Coconut & Kalasam', 'కొబ్బరి & కలశం', '🥥', 'coconut', 'Coconuts, betel leaves and nuts, mango leaves and kalasam pots.'],
  ['pooja-lamps', 'Lamps & Deepam', 'దీపాలు', '✨', 'brass-deepam', 'Brass and silver lamps, akhanda deepam, diyas and harathi.'],
  ['pooja-utensils', 'Pooja Utensils', 'పూజ పాత్రలు', '🔔', 'pooja-bell', 'Bells, panchapatra, plates, trays, kumkum boxes and shankham.'],
  ['pooja-idols', 'Idols & Photo Frames', 'విగ్రహాలు & పటాలు', '🛕', 'ganesha-idol', 'Idols of Ganesha, Lakshmi, Venkateswara and more, and god photos.'],
  ['pooja-naivedyam', 'Grains & Naivedyam', 'ధాన్యాలు & నైవేద్యం', '🌾', 'navadhanyalu', 'Rice, navadhanyalu, sesame, jaggery, rock sugar and dry fruits.'],
  ['pooja-sumangali', 'Sumangali & Vayanam', 'సుమంగళి & వాయనం', '🎀', 'glass-bangles', 'Bangles, blouse pieces, kumkum and turmeric packets for vayanam.'],
  ['pooja-homa', 'Homa & Havan', 'హోమ సామాగ్రి', '🔥', 'havan-samagri', 'Samidhalu, havan samagri, pidakalu and homa kundam.'],
  ['pooja-gruhapravesam', 'Gruhapravesam', 'గృహప్రవేశం', '🏠', 'kalasam-set', 'Kalasam set, navadhanyalu, homa items and mango sticks.'],
  ['pooja-malas', 'Malas & Yantras', 'మాలలు & యంత్రాలు', '📿', 'rudraksha-mala', 'Rudraksha, tulasi and sphatika malas, yantras and Sri Chakram.'],
  ['pooja-books', 'Books & Panchangam', 'పుస్తకాలు & పంచాంగం', '📖', 'telugu-panchangam', 'Bhagavad Gita, sahasranamam, pooja vidhanam and the panchangam.'],
  ['pooja-festival', 'Festival Specials', 'పండుగ ప్రత్యేకం', '🎉', 'clay-ganesh-idol', 'Vinayaka Chavithi, Sankranti, Diwali and Dussehra items.'],
];

// Items the CSV marks fast-moving come first in every list.
const FAST = ['kumkum', 'pasupu', 'camphor', 'agarbatti', 'cotton-wicks', 'coconut', 'betel-leaves', 'betel-nuts', 'pure-ghee',
  'god-photo-frame', 'brass-deepam', 'satyanarayana-vratham-kit', 'telugu-calendar', 'telugu-panchangam'];

// slug, name, Telugu, sell_unit, unit_label, price, MRP (the highest price a store may ask), max per order, categories, photo (folder/file), description
const P = (slug, name, te, unit, label, price, mrp, max, cats, photo, desc = null) => ({ slug, name, te, unit, label, price, mrp, max, cats, photo, desc });
const ITEMS = [
  // daily pooja
  P('kumkum', 'Kumkum', 'కుంకుమ', 'pack', '100 g', 30, 40, 10, ['pooja-daily'], 'Daily Pooja Items/kumkum.png'),
  P('pasupu', 'Pasupu (Turmeric)', 'పసుపు', 'pack', '100 g', 30, 40, 10, ['pooja-daily'], 'Daily Pooja Items/pasupu_turmeric.png'),
  P('vibhuti', 'Vibhuti', 'విభూతి', 'pack', '50 g', 20, 25, 10, ['pooja-daily'], 'Daily Pooja Items/vibhuti.png'),
  P('sandalwood-powder', 'Sandalwood Powder', 'గంధం పొడి', 'pack', '25 g', 60, 75, 5, ['pooja-daily'], 'Daily Pooja Items/sandalwood_powder.png'),
  P('sandal-paste', 'Sandal Paste', 'గంధం', 'box', '40 g', 45, 55, 5, ['pooja-daily'], 'Daily Pooja Items/sandal_paste.png'),
  P('akshatalu', 'Akshatalu', 'అక్షతలు', 'pack', '100 g', 20, 25, 10, ['pooja-daily'], 'Daily Pooja Items/akshatalu.png'),
  P('camphor', 'Camphor (Karpuram)', 'కర్పూరం', 'box', '50 g', 60, 75, 10, ['pooja-daily', 'pooja-gruhapravesam'], 'Daily Pooja Items/camphor.png'),
  P('agarbatti', 'Agarbatti (Incense Sticks)', 'అగరబత్తీలు', 'box', '100 sticks', 50, 60, 10, ['pooja-daily'], 'Daily Pooja Items/incense_sticks.png'),
  P('dhoop-sticks', 'Dhoop Sticks', 'ధూప్ స్టిక్స్', 'box', '20 sticks', 40, 50, 10, ['pooja-daily'], 'Daily Pooja Items/dhoop_sticks.png'),
  P('sambrani', 'Sambrani', 'సాంబ్రాణి', 'pack', '100 g', 40, 50, 10, ['pooja-daily'], 'Daily Pooja Items/sambrani.png'),
  P('cotton-wicks', 'Cotton Wicks (Vattulu)', 'దీపం వత్తులు', 'pack', '100 wicks', 20, 25, 10, ['pooja-daily'], 'Daily Pooja Items/cotton_wicks.png'),
  P('ghee-wicks', 'Ghee Wicks', 'నెయ్యి వత్తులు', 'box', '50 wicks', 60, 75, 10, ['pooja-daily'], 'Daily Pooja Items/ghee_wicks.png'),
  P('match-boxes', 'Match Boxes', 'అగ్గిపెట్టెలు', 'pack', '10 boxes', 20, 20, 5, ['pooja-daily'], 'Daily Pooja Items/match_boxes.png'),
  P('pure-ghee', 'Pure Cow Ghee', 'ఆవు నెయ్యి', 'pack', '200 ml', 160, 190, 5, ['pooja-daily', 'pooja-homa', 'pooja-gruhapravesam'], 'Daily Pooja Items/ghee.png'),
  P('sesame-oil', 'Sesame Oil (Deepam Oil)', 'నువ్వుల నూనె', 'pack', '500 ml', 180, 210, 5, ['pooja-daily', 'pooja-lamps'], 'Daily Pooja Items/sesame_oil.png'),
  P('coconut-oil', 'Coconut Oil', 'కొబ్బరి నూనె', 'pack', '500 ml', 150, 175, 5, ['pooja-daily'], 'Daily Pooja Items/coconut_oil.png'),
  P('rose-water', 'Rose Water (Panneeru)', 'పన్నీరు', 'piece', '200 ml bottle', 50, 60, 5, ['pooja-daily'], 'Daily Pooja Items/rose_water.png'),
  // coconut & kalasam
  P('coconut', 'Coconut', 'కొబ్బరికాయ', 'piece', '1 coconut', 35, 45, 11, ['pooja-kalasam'], 'Coconut Kalasam Items/coconuts.png'),
  P('dry-coconut', 'Dry Coconut (Kudaka)', 'ఎండు కొబ్బరి', 'piece', '1 half', 40, 50, 10, ['pooja-kalasam', 'pooja-gruhapravesam'], 'Coconut Kalasam Items/dry_coconuts.png'),
  P('mango-leaves', 'Mango Leaves', 'మామిడి ఆకులు', 'bunch', '20 leaves', 20, 25, 10, ['pooja-kalasam'], 'Coconut Kalasam Items/mango_leaves.png'),
  P('kalasam-pot', 'Kalasam Pot', 'కలశం చెంబు', 'piece', '1 pot', 120, 150, 5, ['pooja-kalasam'], 'Coconut Kalasam Items/kalash_pots.png'),
  P('copper-kalasam', 'Copper Kalasam', 'రాగి కలశం', 'piece', '1 kalasam', 450, 550, 3, ['pooja-kalasam'], 'Coconut Kalasam Items/copper_kalash.png'),
  P('brass-kalasam', 'Brass Kalasam', 'ఇత్తడి కలశం', 'piece', '1 kalasam', 550, 650, 3, ['pooja-kalasam'], 'Coconut Kalasam Items/brass_kalash.png'),
  P('silver-coated-kalasam', 'Silver-coated Kalasam', 'వెండి పూత కలశం', 'piece', '1 kalasam', 899, 1099, 2, ['pooja-kalasam'], 'Coconut Kalasam Items/silver_coated_kalash.png'),
  P('betel-leaves', 'Betel Leaves (Tamalapaku)', 'తమలపాకులు', 'bunch', '20 leaves', 30, 40, 10, ['pooja-kalasam'], 'Coconut Kalasam Items/betel_leaves.png'),
  P('betel-nuts', 'Betel Nuts (Vakkalu)', 'వక్కలు', 'pack', '100 g', 60, 75, 10, ['pooja-kalasam'], 'Coconut Kalasam Items/betel_nuts.png'),
  P('banana-leaves', 'Banana Leaves', 'అరటి ఆకులు', 'pack', '5 leaves', 30, 40, 10, ['pooja-kalasam'], 'Coconut Kalasam Items/banana_leaves.png'),
  // lamps
  P('brass-deepam', 'Brass Deepam', 'ఇత్తడి దీపం', 'piece', '1 lamp', 349, 449, 4, ['pooja-lamps'], 'Lamps Deepam Items/brass_lamps.png'),
  P('silver-deepam', 'Silver-plated Deepam', 'వెండి దీపం', 'piece', '1 lamp', 699, 899, 2, ['pooja-lamps'], 'Lamps Deepam Items/silver_lamps.png'),
  P('pancharti', 'Pancharti (5-flame Harathi)', 'పంచహారతి', 'piece', '1 piece', 299, 379, 2, ['pooja-lamps'], 'Lamps Deepam Items/pancharti_lamps.png'),
  P('akhanda-deepam', 'Akhanda Deepam', 'అఖండ దీపం', 'piece', '1 lamp', 399, 499, 2, ['pooja-lamps'], 'Lamps Deepam Items/akhanda_deepam.png'),
  P('clay-diyas', 'Clay Diyas (Pramidalu)', 'మట్టి ప్రమిదలు', 'pack', '12 diyas', 60, 80, 10, ['pooja-lamps', 'pooja-festival'], 'Lamps Deepam Items/diyas.png'),
  P('kubera-deepam', 'Kubera Deepam', 'కుబేర దీపం', 'piece', '1 lamp', 249, 299, 3, ['pooja-lamps'], 'Lamps Deepam Items/kuber_deepam.png'),
  P('deepam-stand', 'Deepam Stand (Kundulu)', 'దీపపు కుందులు', 'piece', '1 stand', 299, 379, 3, ['pooja-lamps'], 'Lamps Deepam Items/deepam_stands.png'),
  P('harathi-plate', 'Harathi Plate', 'హారతి పళ్ళెం', 'piece', '1 plate', 149, 199, 3, ['pooja-lamps'], 'Lamps Deepam Items/harathi_plates.png'),
  // utensils
  P('pooja-bell', 'Pooja Bell (Ganta)', 'పూజ గంట', 'piece', '1 bell', 199, 249, 2, ['pooja-utensils'], 'Pooja Utensils/bells.png'),
  P('panchapatra', 'Panchapatra', 'పంచపాత్ర', 'piece', '1 piece', 249, 299, 2, ['pooja-utensils'], 'Pooja Utensils/panchapatra.png'),
  P('uddharani', 'Uddharani Spoon', 'ఉద్ధరిణి', 'piece', '1 spoon', 79, 99, 3, ['pooja-utensils'], 'Pooja Utensils/uddharani_spoons.png'),
  P('copper-glass', 'Copper Glass', 'రాగి గ్లాసు', 'piece', '1 glass', 199, 249, 4, ['pooja-utensils'], 'Pooja Utensils/copper_glasses.png'),
  P('copper-plate', 'Copper Plate', 'రాగి పళ్ళెం', 'piece', '1 plate', 299, 379, 3, ['pooja-utensils'], 'Pooja Utensils/copper_plates.png'),
  P('brass-plate', 'Brass Plate', 'ఇత్తడి పళ్ళెం', 'piece', '1 plate', 349, 449, 3, ['pooja-utensils'], 'Pooja Utensils/brass_plates.png'),
  P('pooja-tray', 'Pooja Tray', 'పూజ ట్రే', 'piece', '1 tray', 249, 299, 3, ['pooja-utensils'], 'Pooja Utensils/pooja_trays.png'),
  P('kumkum-box', 'Kumkum Box (Bharani)', 'కుంకుమ భరిణె', 'piece', '1 box', 99, 129, 4, ['pooja-utensils'], 'Pooja Utensils/kumkum_boxes.png'),
  P('coconut-breaker', 'Coconut Breaker', 'కొబ్బరికాయ కత్తి', 'piece', '1 piece', 149, 199, 2, ['pooja-utensils'], 'Pooja Utensils/coconut_breakers.png'),
  P('shankham', 'Conch (Shankham)', 'శంఖం', 'piece', '1 conch', 299, 399, 2, ['pooja-utensils'], 'Pooja Utensils/conch_shankh.png'),
  P('agarbatti-stand', 'Agarbatti Stand', 'అగరబత్తి స్టాండ్', 'piece', '1 stand', 49, 69, 4, ['pooja-utensils'], 'Pooja Utensils/agarbatti_stands.png'),
  // malas & yantras
  P('rudraksha-mala', 'Rudraksha Mala', 'రుద్రాక్ష మాల', 'piece', '1 mala', 249, 349, 3, ['pooja-malas'], 'Spiritual Items/rudraksha_malas.png'),
  P('tulasi-mala', 'Tulasi Mala', 'తులసి మాల', 'piece', '1 mala', 99, 129, 3, ['pooja-malas'], 'Spiritual Items/tulasi_malas.png'),
  P('sphatika-mala', 'Sphatika (Crystal) Mala', 'స్ఫటిక మాల', 'piece', '1 mala', 299, 399, 3, ['pooja-malas'], 'Spiritual Items/crystal_malas.png'),
  P('navaratna-mala', 'Navaratna Mala', 'నవరత్న మాల', 'piece', '1 mala', 349, 449, 3, ['pooja-malas'], 'Spiritual Items/navaratna_malas.png'),
  P('japa-mala', 'Japa Mala', 'జపమాల', 'piece', '1 mala', 149, 199, 3, ['pooja-malas'], 'Spiritual Items/japamalas.png'),
  P('yantram', 'Yantram', 'యంత్రం', 'piece', '1 yantram', 199, 249, 3, ['pooja-malas'], 'Spiritual Items/yantras.png'),
  P('sri-chakram', 'Sri Chakram', 'శ్రీ చక్రం', 'piece', '1 piece', 499, 649, 2, ['pooja-malas'], 'Spiritual Items/sri_chakra.png'),
  P('kavacham', 'Kavacham', 'కవచం', 'piece', '1 piece', 149, 199, 3, ['pooja-malas'], 'Spiritual Items/kavachams.png'),
  // books
  P('bhagavad-gita', 'Bhagavad Gita (Telugu)', 'భగవద్గీత', 'piece', '1 book', 120, 150, 3, ['pooja-books'], 'Books/bhagavad_gita.png'),
  P('vishnu-sahasranamam', 'Vishnu Sahasranamam', 'విష్ణు సహస్రనామం', 'piece', '1 book', 40, 50, 5, ['pooja-books'], 'Books/vishnu_sahasranamam.png'),
  P('lalitha-sahasranamam', 'Lalitha Sahasranamam', 'లలితా సహస్రనామం', 'piece', '1 book', 40, 50, 5, ['pooja-books'], 'Books/lalitha_sahasranamam.png'),
  P('hanuman-chalisa', 'Hanuman Chalisa', 'హనుమాన్ చాలీసా', 'piece', '1 book', 20, 25, 10, ['pooja-books'], 'Books/hanuman_chalisa.png'),
  P('sai-satcharitra', 'Sai Satcharitra', 'సాయి సచ్చరిత్ర', 'piece', '1 book', 150, 199, 3, ['pooja-books'], 'Books/sai_satcharitra.png'),
  P('sundarakanda', 'Sundarakanda', 'సుందరకాండ', 'piece', '1 book', 150, 199, 3, ['pooja-books'], 'Books/sundarakanda.png'),
  P('pooja-vidhanam', 'Pooja Vidhanam Book', 'పూజా విధానం', 'piece', '1 book', 60, 75, 3, ['pooja-books'], 'Books/pooja_manuals.png'),
  P('telugu-panchangam', 'Telugu Panchangam', 'పంచాంగం', 'piece', '1 book', 80, 100, 3, ['pooja-books'], 'Books/panchangam.png'),
  P('telugu-calendar', 'Telugu Calendar', 'తెలుగు క్యాలెండర్', 'piece', '1 calendar', 60, 80, 5, ['pooja-books'], 'Books/calendars.png'),
  // idols & photos
  P('ganesha-idol', 'Ganesha Idol', 'వినాయకుడి విగ్రహం', 'piece', '1 idol', 299, 399, 2, ['pooja-idols'], 'God Idols Photos/ganesha_idols.png'),
  P('lakshmi-idol', 'Lakshmi Idol', 'లక్ష్మీదేవి విగ్రహం', 'piece', '1 idol', 349, 449, 2, ['pooja-idols'], 'God Idols Photos/lakshmi_idols.png'),
  P('saraswati-idol', 'Saraswati Idol', 'సరస్వతీదేవి విగ్రహం', 'piece', '1 idol', 349, 449, 2, ['pooja-idols'], 'God Idols Photos/saraswati_idols.png'),
  P('shiva-idol', 'Shiva Idol', 'శివుని విగ్రహం', 'piece', '1 idol', 349, 449, 2, ['pooja-idols'], 'God Idols Photos/shiva_idols.png'),
  P('vishnu-idol', 'Vishnu Idol', 'విష్ణుమూర్తి విగ్రహం', 'piece', '1 idol', 399, 499, 2, ['pooja-idols'], 'God Idols Photos/vishnu_idols.png'),
  P('sai-baba-idol', 'Sai Baba Idol', 'సాయిబాబా విగ్రహం', 'piece', '1 idol', 349, 449, 2, ['pooja-idols'], 'God Idols Photos/sai_baba_idols.png'),
  P('hanuman-idol', 'Hanuman Idol', 'హనుమంతుని విగ్రహం', 'piece', '1 idol', 299, 399, 2, ['pooja-idols'], 'God Idols Photos/hanuman_idols.png'),
  P('durga-idol', 'Durga Idol', 'దుర్గాదేవి విగ్రహం', 'piece', '1 idol', 349, 449, 2, ['pooja-idols'], 'God Idols Photos/durga_idols.png'),
  P('venkateswara-idol', 'Venkateswara Idol', 'వేంకటేశ్వర స్వామి విగ్రహం', 'piece', '1 idol', 449, 599, 2, ['pooja-idols'], 'God Idols Photos/venkateswara_idols.png'),
  P('god-photo-frame', 'God Photo Frame', 'దేవుని పటం', 'piece', '1 frame', 149, 199, 4, ['pooja-idols'], 'God Idols Photos/god_photo_frames.png'),
  // grains & naivedyam
  P('pooja-rice', 'Rice (for pooja)', 'బియ్యం', 'pack', '1 kg', 60, 70, 5, ['pooja-naivedyam'], 'Grains Naivedyam Items/rice.png'),
  P('navadhanyalu', 'Navadhanyalu (9 grains)', 'నవధాన్యాలు', 'pack', '250 g', 60, 75, 5, ['pooja-naivedyam', 'pooja-gruhapravesam'], 'Grains Naivedyam Items/navadhanyalu.png'),
  P('black-sesame', 'Black Sesame', 'నల్ల నువ్వులు', 'pack', '100 g', 30, 40, 5, ['pooja-naivedyam'], 'Grains Naivedyam Items/black_sesame.png'),
  P('white-sesame', 'White Sesame', 'తెల్ల నువ్వులు', 'pack', '100 g', 30, 40, 5, ['pooja-naivedyam'], 'Grains Naivedyam Items/white_sesame.png'),
  P('green-gram', 'Green Gram (Pesalu)', 'పెసలు', 'pack', '250 g', 40, 50, 5, ['pooja-naivedyam'], 'Grains Naivedyam Items/green_gram.png'),
  P('bengal-gram', 'Bengal Gram (Senagalu)', 'శనగలు', 'pack', '250 g', 40, 50, 5, ['pooja-naivedyam'], 'Grains Naivedyam Items/bengal_gram.png'),
  P('black-gram', 'Black Gram (Minumulu)', 'మినుములు', 'pack', '250 g', 45, 55, 5, ['pooja-naivedyam'], 'Grains Naivedyam Items/black_gram.png'),
  P('wheat', 'Wheat (Godhumalu)', 'గోధుమలు', 'pack', '500 g', 30, 40, 5, ['pooja-naivedyam'], 'Grains Naivedyam Items/wheat.png'),
  P('jaggery', 'Jaggery (Bellam)', 'బెల్లం', 'pack', '500 g', 50, 60, 5, ['pooja-naivedyam'], 'Grains Naivedyam Items/jaggery.png'),
  P('sugar', 'Sugar', 'చక్కెర', 'pack', '500 g', 25, 30, 5, ['pooja-naivedyam'], 'Grains Naivedyam Items/sugar.png'),
  P('rock-sugar', 'Rock Sugar (Patika Bellam)', 'పటిక బెల్లం', 'pack', '100 g', 30, 40, 5, ['pooja-naivedyam'], 'Grains Naivedyam Items/rock_sugar.png'),
  P('dry-fruits', 'Dry Fruits Mix', 'డ్రై ఫ్రూట్స్', 'pack', '100 g', 120, 150, 5, ['pooja-naivedyam'], 'Grains Naivedyam Items/dry_fruits.png'),
  // sumangali & vayanam
  P('kumkum-packets', 'Kumkum Packets (for vayanam)', 'కుంకుమ ప్యాకెట్లు', 'pack', '10 packets', 40, 50, 10, ['pooja-sumangali'], 'Sumangali Items/kumkum_packets.png'),
  P('turmeric-packets', 'Turmeric Packets (for vayanam)', 'పసుపు ప్యాకెట్లు', 'pack', '10 packets', 40, 50, 10, ['pooja-sumangali'], 'Sumangali Items/turmeric_packets.png'),
  P('glass-bangles', 'Glass Bangles', 'గాజులు', 'set', '1 dozen', 60, 80, 10, ['pooja-sumangali'], 'Sumangali Items/bangles.png'),
  P('blouse-piece', 'Blouse Piece', 'రవిక ముక్క', 'piece', '1 piece', 60, 80, 10, ['pooja-sumangali'], 'Sumangali Items/blouse_pieces.png'),
  P('saree-gift-pack', 'Saree Gift Pack', 'చీర కానుక', 'box', '1 saree', 499, 699, 3, ['pooja-sumangali'], 'Sumangali Items/saree_gift_packs.png'),
  P('small-mirror', 'Small Mirror', 'అద్దం', 'piece', '1 mirror', 30, 40, 10, ['pooja-sumangali'], 'Sumangali Items/mirrors.png'),
  P('comb', 'Comb', 'దువ్వెన', 'piece', '1 comb', 20, 25, 10, ['pooja-sumangali'], 'Sumangali Items/combs.png'),
  P('bindis', 'Bindis', 'బొట్టు బిళ్ళలు', 'pack', '1 card', 20, 25, 10, ['pooja-sumangali'], 'Sumangali Items/bindis.png'),
  // homa
  P('homa-kundam', 'Homa Kundam', 'హోమ గుండం', 'piece', '1 kundam', 899, 1199, 1, ['pooja-homa'], 'Homa Havan Materials/homa_kundam.png'),
  P('samidhalu', 'Homa Sticks (Samidhalu)', 'సమిధలు', 'bunch', '1 bundle', 60, 80, 5, ['pooja-homa'], 'Homa Havan Materials/homa_sticks.png'),
  P('mango-wood-sticks', 'Mango Wood Sticks', 'మామిడి కట్టెలు', 'bunch', '1 kg', 80, 100, 5, ['pooja-homa', 'pooja-gruhapravesam'], 'Homa Havan Materials/mango_wood_sticks.png'),
  P('pidakalu', 'Cow Dung Cakes (Pidakalu)', 'పిడకలు', 'pack', '10 cakes', 60, 80, 5, ['pooja-homa'], 'Homa Havan Materials/dried_cow_dung_cakes.png'),
  P('havan-samagri', 'Havan Samagri', 'హోమ సామగ్రి', 'pack', '500 g', 120, 150, 5, ['pooja-homa', 'pooja-gruhapravesam'], 'Homa Havan Materials/havan_samagri_mix.png'),
  P('navagraha-samidhalu', 'Navagraha Samidhalu', 'నవగ్రహ సమిధలు', 'set', '9 kinds', 150, 199, 3, ['pooja-homa'], 'Homa Havan Materials/navagraha_samidhas.png'),
  // gruhapravesam
  P('kalasam-set', 'Kalasam Sthapana Set', 'కలశ స్థాపన సెట్', 'set', '1 set', 399, 499, 2, ['pooja-gruhapravesam', 'pooja-kalasam'], 'Gruhapravesam Items/kalasam_set.png'),
  // festival
  P('clay-ganesh-idol', 'Clay Ganesh Idol (eco)', 'మట్టి వినాయకుడు', 'piece', '1 idol', 199, 299, 2, ['pooja-festival'], 'Festival Vinayaka Chavithi/clay_ganesh_idols.png'),
  P('patri-set', 'Patri Leaves Set (21 kinds)', 'పత్రి', 'set', '21 kinds', 60, 80, 3, ['pooja-festival'], 'Festival Vinayaka Chavithi/patri_leaves_set.png'),
  P('garika', 'Garika Grass', 'గరిక', 'bunch', '1 bunch', 20, 30, 5, ['pooja-festival'], 'Festival Vinayaka Chavithi/garika_grass.png'),
  P('modakam-mould', 'Modakam Mould', 'మోదకం అచ్చు', 'piece', '1 mould', 99, 129, 2, ['pooja-festival'], 'Festival Vinayaka Chavithi/modakam_moulds.png'),
  P('decorative-lights', 'Decorative Lights', 'అలంకరణ లైట్లు', 'piece', '1 string', 199, 249, 5, ['pooja-festival'], 'Festival Diwali/decorative_lights.png'),
  P('gobbemmalu-set', 'Gobbemmalu Set', 'గొబ్బెమ్మల సామాగ్రి', 'set', '1 set', 99, 129, 3, ['pooja-festival'], 'Festival Sankranti/gobbemmalu_items.png'),
  P('rangoli-colours', 'Rangoli Colours', 'ముగ్గుల రంగులు', 'pack', '10 colours', 80, 100, 5, ['pooja-festival'], 'Festival Sankranti/rangoli_colors.png'),
  // ready kits: the description after "Includes:" is shown as the list of what is in the box
  P('satyanarayana-vratham-kit', 'Satyanarayana Vratham Kit', 'సత్యనారాయణ వ్రతం కిట్', 'set', '1 kit', 699, 899, 2, ['pooja-kits'], 'Vratham Kits/satyanarayana_vratham_kit.png',
    'Includes: pasupu, kumkum, akshatalu, camphor, agarbatti, betel leaves & nuts, 2 coconuts, kalasam cloth, ghee, cotton wicks, navadhanyalu, prasadam ravva & sugar, vratha katha book'),
  P('varalakshmi-vratham-kit', 'Varalakshmi Vratham Kit', 'వరలక్ష్మీ వ్రతం కిట్', 'set', '1 kit', 899, 1099, 2, ['pooja-kits'], 'Vratham Kits/varalakshmi_vratham_kit.png',
    'Includes: kalasam, blouse piece, bangles, thoram threads, pasupu, kumkum, akshatalu, coconut, betel leaves & nuts, camphor, agarbatti, ghee wicks, vayanam packets'),
  P('vinayaka-chavithi-kit', 'Vinayaka Chavithi Kit', 'వినాయక చవితి కిట్', 'set', '1 kit', 499, 649, 2, ['pooja-kits', 'pooja-festival'], 'Vratham Kits/vinayaka_chavithi_kit.png',
    'Includes: patri (21 kinds), garika, pasupu, kumkum, akshatalu, camphor, agarbatti, cotton wicks, coconut, betel leaves & nuts, vratha kalpam book'),
  P('shivaratri-kit', 'Shivaratri Kit', 'శివరాత్రి కిట్', 'set', '1 kit', 449, 549, 2, ['pooja-kits', 'pooja-festival'], 'Vratham Kits/shivaratri_kit.png',
    'Includes: vibhuti, gandham, kumkum, akshatalu, camphor, agarbatti, ghee wicks, black sesame, coconut, betel leaves & nuts, Siva ashtottaram book'),
  P('navaratri-kit', 'Navaratri Kit', 'నవరాత్రి కిట్', 'set', '1 kit', 799, 999, 2, ['pooja-kits', 'pooja-festival'], 'Vratham Kits/navaratri_kit.png',
    'Includes: kumkum & pasupu for 9 days, red cloth, bangles, kalasam, coconut, betel leaves & nuts, camphor, agarbatti, ghee wicks, Lalitha sahasranamam'),
  P('gruhapravesam-kit', 'Gruhapravesam Kit', 'గృహప్రవేశం కిట్', 'set', '1 kit', 1499, 1899, 1, ['pooja-kits', 'pooja-gruhapravesam'], 'Vratham Kits/gruhapravesam_kit.png',
    'Includes: kalasam set, navadhanyalu, havan samagri, samidhalu, dry coconut, ghee, camphor, mango sticks, pasupu, kumkum, akshatalu, coconuts, betel leaves & nuts'),
  P('wedding-pooja-kit', 'Wedding Pooja Kit', 'వివాహ పూజ కిట్', 'set', '1 kit', 2499, 2999, 1, ['pooja-kits'], 'Vratham Kits/wedding_pooja_kit.png',
    'Includes: kalasam, talambralu rice, pasupu, kumkum, coconuts, betel leaves & nuts, jeelakarra-bellam, havan samagri, ghee, camphor, agarbatti, mangala sutra thread'),
  P('upanayanam-kit', 'Upanayanam Kit', 'ఉపనయనం కిట్', 'set', '1 kit', 1999, 2499, 1, ['pooja-kits'], 'Vratham Kits/upanayanam_kit.png',
    'Includes: yagnopavitam, darbha, samidhalu, havan samagri, ghee, kalasam, coconuts, betel leaves & nuts, pasupu, kumkum, akshatalu, camphor'),
  P('vehicle-pooja-kit', 'Vehicle Pooja Kit', 'వాహన పూజ కిట్', 'set', '1 kit', 199, 249, 3, ['pooja-kits', 'pooja-festival'], 'Festival Dussehra/vehicle_pooja_kits.png',
    'Includes: kumkum, pasupu, coconut, camphor, agarbatti, 4 lemons, a small garland thread, akshatalu'),
  P('ayudha-pooja-set', 'Ayudha Pooja Set', 'ఆయుధ పూజ సెట్', 'set', '1 kit', 299, 379, 3, ['pooja-kits', 'pooja-festival'], 'Festival Dussehra/ayudha_pooja_items.png',
    'Includes: kumkum, pasupu, vibhuti, coconut, camphor, agarbatti, akshatalu, betel leaves & nuts'),
];

const catalogPath = path.join(seedDir, 'catalog.json');
const catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
const productDir = path.join(seedDir, 'images', 'products', 'pooja');
const categoryDir = path.join(seedDir, 'images', 'categories');
fs.mkdirSync(productDir, { recursive: true });

const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage();
async function toWebp(srcFile, destFile, size = 512) {
  const b64 = fs.readFileSync(srcFile).toString('base64');
  const out = await page.evaluate(async ({ b64, size }) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = size; c.height = size;
    const g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, 0, 0, size, size);
    return c.toDataURL('image/webp', 0.8).split(',')[1];
  }, { b64, size });
  fs.writeFileSync(destFile, Buffer.from(out, 'base64'));
}

const seen = new Set();
let bytes = 0;
for (const it of ITEMS) {
  if (seen.has(it.slug)) throw new Error(`duplicate slug ${it.slug}`);
  seen.add(it.slug);
  if (it.mrp < it.price) throw new Error(`${it.slug}: price above MRP`);
  const src = path.join(SRC, it.photo);
  if (!fs.existsSync(src)) throw new Error(`missing photo ${it.photo}`);
  const dest = path.join(productDir, `${it.slug}.webp`);
  await toWebp(src, dest);
  bytes += fs.statSync(dest).size;
}
for (const [slug, , , , cover] of CATS) {
  const it = ITEMS.find((x) => x.slug === cover);
  if (!it) throw new Error(`category ${slug}: no cover ${cover}`);
  await toWebp(path.join(SRC, it.photo), path.join(categoryDir, `${slug}.webp`), 320);
}
await browser.close();

const fastRank = (slug) => { const i = FAST.indexOf(slug); return i < 0 ? 100 + ITEMS.findIndex((x) => x.slug === slug) : i; };
const categories = CATS.map(([slug, name, name_te, icon, , description], i) => ({
  slug, name, name_te, description, icon, image_url: `/uploads/categories/${slug}.webp`, sort_order: 40 + i, department: 'pooja',
}));
const products = ITEMS.map((it) => ({
  slug: `pooja-${it.slug}`, name: it.name, name_te: it.te,
  description: it.desc, sell_unit: it.unit, unit_label: it.label, unit_grams: null,
  suggested_price: it.price, mrp: it.mrp, max_qty: it.max,
  image_url: `/uploads/products/pooja/${it.slug}.webp`, categories: it.cats,
  sort_order: 2000 + fastRank(it.slug), department: 'pooja',
}));
catalog.categories = [...catalog.categories.filter((c) => c.department !== 'pooja'), ...categories];
catalog.products = [...catalog.products.filter((p) => p.department !== 'pooja'), ...products];
fs.writeFileSync(catalogPath, `${JSON.stringify(catalog, null, 2)}\n`);
console.log(`Pooja catalogue: ${categories.length} categories, ${products.length} items, photos ${(bytes / 1024 / 1024).toFixed(1)} MB → seed/catalog.json`);
