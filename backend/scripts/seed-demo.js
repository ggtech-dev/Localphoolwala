// Demo world for testing by hand: Siddipet (₹50 delivery, set by head office) and Gajwel (₹40),
// city admins, shops, delivery partners, customers and ~45 orders across the last 14 days.
//
// Everything goes through the real HTTP API — the same calls the apps make — so the seed is also an end-to-end run.
// The database is touched directly only to (a) wipe old demo data with --reset and (b) move finished orders back in time
// so the reports have two weeks of history.
//
//   npm run dev:api            (in another terminal)
//   npm run db:demo            first time
//   npm run db:demo:reset      wipe cities, people and orders (catalogue and head-office login are kept) and seed again
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { config } from '../src/config.js';
import { pool, query, one } from '../src/db.js';

const API = process.env.API_URL || `http://localhost:${config.port}`;
const HERE = path.dirname(fileURLToPath(import.meta.url));
const RESET = process.argv.includes('--reset');

// ---------------------------------------------------------------------------
// Passwords for the demo accounts (also listed in docs/TEST_ACCOUNTS.md)
// ---------------------------------------------------------------------------
import { PASSWORDS } from './demo-accounts.js';

// deterministic random numbers → the same demo world every run
let seed = 20261214;
const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
const between = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const chance = (p) => rnd() < p;

// ---------------------------------------------------------------------------
// HTTP helper
// ---------------------------------------------------------------------------
async function call(method, p, { token, body, form } = {}) {
  const res = await fetch(API + p, {
    method,
    headers: { ...(form ? {} : { 'content-type': 'application/json' }), ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: form || (body ? JSON.stringify(body) : undefined),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${method} ${p} → ${res.status} ${data.error || ''} ${data.details ? JSON.stringify(data.details) : ''}`);
  return data;
}
const post = (p, body, token) => call('POST', p, { body, token });
const put = (p, body, token) => call('PUT', p, { body, token });
const get = (p, token) => call('GET', p, { token });
async function uploadFile(p, token, filename, bytes, type) {
  const fd = new FormData();
  fd.append('file', new Blob([bytes], { type }), filename);
  return call('POST', p, { token, form: fd });
}
// a small, valid one-page PDF used as a stand-in for licences / ID proofs
const samplePdf = (title) => {
  const text = `DEMO DOCUMENT - ${title} - LocalPhoolwala test data`;
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 420 200] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${text.length + 35} >>\nstream\nBT /F1 12 Tf 20 100 Td (${text}) Tj ET\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let out = '%PDF-1.4\n'; const offs = [];
  objs.forEach((o, i) => { offs.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(out, 'latin1');
};
const catalogImage = (file) => readFileSync(path.join(HERE, '..', 'seed', 'images', 'products', file));

// ---------------------------------------------------------------------------
// The demo world
// ---------------------------------------------------------------------------
// Siddipet (launch phase): own salaried riders, delivery charge by order size (₹29 / ₹39 / ₹59 / ₹69) stays with the city,
// 0% commission so shops keep 100% (head office raises it later; share 50 = city half / head office half).
// Gajwel: freelance partners → ₹40 per delivery to the partner; the rest (10% commission + fee − pay) shared 70 / 30.
const CITIES = [
  { code: 'SDP', name: 'Siddipet', district: 'Siddipet', center_lat: 18.1018, center_lng: 78.852, owner_name: 'Siddipet Franchise Owner', owner_phone: '9000000001',
    delivery_fee: 50, delivery_fee_to: 'franchise', agent_payout: 0, commission_pct: 0, franchise_share_pct: 50,
    delivery_fee_slabs: [{ up_to: 250, fee: 29 }, { up_to: 500, fee: 39 }, { up_to: 1000, fee: 59 }, { up_to: null, fee: 69 }],
    upi_id: 'siddipet.phoolwala@sbi', upi_name: 'LocalPhoolwala Siddipet' },
  { code: 'GJW', name: 'Gajwel', district: 'Siddipet', center_lat: 17.8517, center_lng: 78.6828, service_radius_km: 10, owner_name: 'Gajwel Franchise Owner', owner_phone: '9000000002',
    delivery_fee: 40, delivery_fee_to: 'shared', agent_payout: 40, commission_pct: 10, franchise_share_pct: 70,
    upi_id: 'gajwel.phoolwala@sbi', upi_name: 'LocalPhoolwala Gajwel' },
];
const CITY_DEFAULTS = { state: 'Telangana', service_radius_km: 15, shop_radius_km: 8, agent_radius_km: 6, min_order_amount: 99, status: 'active' };

const ADMINS = [
  { city: 'SDP', email: 'siddipet.manager@phoolwala.test', name: 'Siddipet Manager', role: 'manager', password: PASSWORDS.admin, phone: '9000000011' },
  { city: 'SDP', email: 'siddipet.staff@phoolwala.test', name: 'Siddipet Support Staff', role: 'staff', password: PASSWORDS.staff, phone: '9000000012' },
  { city: 'GJW', email: 'gajwel.manager@phoolwala.test', name: 'Gajwel Manager', role: 'manager', password: PASSWORDS.admin, phone: '9000000013' },
];

// core = flowers every shop keeps; the rest of the menu is a random part of the catalogue
const CORE = ['Rose Bouquet', 'Red Rose Bouquet', 'Loose Roses (desi / paneer)', 'Jasmine String (Malle Danda)', 'Loose Jasmine buds', 'Marigold Garland', 'Loose Marigold (orange)', 'Rose Garland', 'Daily Pooja Flower Pack', 'Lotus'];
// fruits every fruit shop keeps
const FRUIT_CORE = ['Bananas (Robusta)', 'Apples (Shimla)', 'Pomegranate', 'Guava (Jama)', 'Coconut (for pooja)', 'Pooja Fruit Pack (5 fruits)', 'Yelakki Bananas'];
// pooja items every pooja store keeps (the fast movers)
const POOJA_CORE = ['Kumkum', 'Pasupu (Turmeric)', 'Camphor (Karpuram)', 'Agarbatti (Incense Sticks)', 'Cotton Wicks (Vattulu)', 'Coconut', 'Betel Leaves (Tamalapaku)', 'Betel Nuts (Vakkalu)', 'Pure Cow Ghee', 'Sesame Oil (Deepam Oil)', 'Clay Diyas (Pramidalu)', 'Satyanarayana Vratham Kit'];
const CORE_OF = { flowers: CORE, fruits: FRUIT_CORE, pooja: POOJA_CORE };
const SHOPS = [
  { phone: '9000010001', shop_name: 'Sri Lakshmi Flowers', owner_name: 'K. Srinivas', address_line: 'Shop 4, Old Bus Stand Road', landmark: 'Opp. Old Bus Stand', lat: 18.1035, lng: 78.8496, prep: 10, share: 0.75, photo: 'flowers-bouquets/red-roses-bouquet.webp', approve: true },
  { phone: '9000010002', shop_name: 'Rajarajeshwari Pushpalayam', owner_name: 'P. Rajeshwari', address_line: '2-45, Mustabad Chowrasta', landmark: 'Near Hanuman Temple', lat: 18.111, lng: 78.856, prep: 15, share: 0.6, photo: 'flowers-garlands/marigold-garland.webp', approve: true },
  { phone: '9000010003', shop_name: 'Gulabi Garden Florists', owner_name: 'M. Ravinder', address_line: '7-112, Hyderabad Road', landmark: 'Beside Petrol Bunk', lat: 18.095, lng: 78.845, prep: 20, share: 0.55, photo: 'flowers-bouquets/mixed-flower-bouquet.webp', approve: true },
  { phone: '9000010004', shop_name: 'Venkateshwara Flower Mart', owner_name: 'B. Venkatesh', address_line: '5-9, Karimnagar Road', landmark: 'Near Collectorate', lat: 18.099, lng: 78.861, prep: 12, share: 0.65, photo: 'flowers-bouquets/temple-flower-basket.webp', approve: true },
  { phone: '9000010005', shop_name: 'Mallepula Kotha', owner_name: 'S. Padma', address_line: '11-3, Medak Road', landmark: 'Jasmine specialists', lat: 18.088, lng: 78.84, prep: 10, share: 0.45, photo: 'flowers-garlands/jasmine-malle-string.webp', approve: true },
  { phone: '9000010006', shop_name: 'Sai Ram Flowers', owner_name: 'G. Sai Kumar', address_line: '3-77, Prashanth Nagar', landmark: 'Near Govt. School', lat: 18.106, lng: 78.865, prep: 15, share: 0.5, approve: false },
  { phone: '9000010011', shop_name: 'Gajwel Pushpa Vihar', owner_name: 'T. Narsimha', address_line: '1-20, Main Road, Gajwel', landmark: 'Near Bus Depot', lat: 17.8525, lng: 78.6835, prep: 12, share: 0.6, photo: 'flowers-garlands/chamanthi-garland.webp', approve: true, pincode: '502278' },
  // Fruit shops (shop_type 'fruits'): they see only fruits in the shop app and pick the ones they sell
  { type: 'fruits', phone: '9000010021', shop_name: 'Sri Venkateswara Fruits', owner_name: 'D. Venkat Rao', address_line: 'Shop 9, Old Bus Stand Road', landmark: 'Next to Sri Lakshmi Flowers', lat: 18.1031, lng: 78.8502, prep: 10, share: 0.8, photo: 'fruits/seasonal-fruit-gift-basket.webp', approve: true },
  { type: 'fruits', phone: '9000010022', shop_name: 'Siddipet Fresh Fruits Mandi', owner_name: 'Mohd. Saleem', address_line: '4-18, Market Yard Road', landmark: 'Opp. Rythu Bazar', lat: 18.0985, lng: 78.8535, prep: 12, share: 0.7, photo: 'fruits/pomegranate.webp', approve: true },
  { type: 'fruits', phone: '9000010023', shop_name: 'Gayatri Fruit Centre', owner_name: 'R. Gayatri', address_line: '6-2, Karimnagar Road', landmark: 'Near Collectorate', lat: 18.1005, lng: 78.8598, prep: 15, share: 0.55, photo: 'fruits/banganapalle-mango.webp', approve: true },
  { type: 'fruits', phone: '9000010024', shop_name: 'Balaji Fruit Stall', owner_name: 'K. Balaji', address_line: '8-40, Medak Road', landmark: 'Near Bus Shelter', lat: 18.0905, lng: 78.8425, prep: 10, share: 0.5, approve: false },
  { type: 'fruits', phone: '9000010031', shop_name: 'Gajwel Fruit Point', owner_name: 'P. Yadagiri', address_line: '2-11, Main Road, Gajwel', landmark: 'Opp. Govt. Hospital', lat: 17.8532, lng: 78.6846, prep: 10, share: 0.6, photo: 'fruits/banana-robusta.webp', approve: true, pincode: '502278' },
  // Pooja stores (shop_type 'pooja'): kumkum, camphor, oil, lamps, idols, ready kits. Prices never above the MRP.
  { type: 'pooja', phone: '9000010041', shop_name: 'Sri Durga Pooja Stores', owner_name: 'V. Durga Prasad', address_line: 'Shop 6, Old Bus Stand Road', landmark: 'Two doors from Sri Lakshmi Flowers', lat: 18.1033, lng: 78.8499, prep: 8, share: 0.8, photo: 'pooja/satyanarayana-vratham-kit.webp', approve: true },
  { type: 'pooja', phone: '9000010042', shop_name: 'Vasavi Pooja Samagri', owner_name: 'G. Vasavi', address_line: '2-51, Mustabad Chowrasta', landmark: 'Near Hanuman Temple', lat: 18.1105, lng: 78.8555, prep: 10, share: 0.6, photo: 'pooja/brass-deepam.webp', approve: true },
  { type: 'pooja', phone: '9000010043', shop_name: 'Sai Ganesh Pooja Bhandar', owner_name: 'A. Ganesh', address_line: '5-14, Karimnagar Road', landmark: 'Near Collectorate', lat: 18.0995, lng: 78.8605, prep: 10, share: 0.5, photo: 'pooja/ganesha-idol.webp', approve: true },
  { type: 'pooja', phone: '9000010044', shop_name: 'Lakshmi Ganapathi Pooja Stores', owner_name: 'M. Lakshmi', address_line: '8-22, Medak Road', landmark: 'Opp. Bus Shelter', lat: 18.0912, lng: 78.8431, prep: 10, share: 0.5, approve: false },
  { type: 'pooja', phone: '9000010051', shop_name: 'Gajwel Pooja Stores', owner_name: 'B. Shankar', address_line: '1-31, Main Road, Gajwel', landmark: 'Near Bus Depot', lat: 17.8528, lng: 78.684, prep: 8, share: 0.6, photo: 'pooja/kumkum.webp', approve: true, pincode: '502278' },
];
const AGENTS = [
  { phone: '9000020001', name: 'Ramesh Goud', vehicle_type: 'bike', vehicle_number: 'TS36AB1201', lat: 18.1025, lng: 78.851, approve: true },
  { phone: '9000020002', name: 'Srikanth Reddy', vehicle_type: 'scooter', vehicle_number: 'TS36AC2202', lat: 18.108, lng: 78.855, approve: true },
  { phone: '9000020003', name: 'Mahesh Yadav', vehicle_type: 'bike', vehicle_number: 'TS36AD3203', lat: 18.096, lng: 78.848, approve: true },
  { phone: '9000020004', name: 'Naveen Kumar', vehicle_type: 'ev_scooter', vehicle_number: 'TS36EV4204', lat: 18.1, lng: 78.859, approve: true },
  { phone: '9000020005', name: 'Anil Chary', vehicle_type: 'bike', vehicle_number: 'TS36AE5205', lat: 18.091, lng: 78.843, approve: true },
  { phone: '9000020006', name: 'Praveen Rao', vehicle_type: 'scooter', vehicle_number: 'TS36AF6206', lat: 18.105, lng: 78.862, approve: true },
  { phone: '9000020007', name: 'Kiran Babu', vehicle_type: 'bike', vehicle_number: 'TS36AG7207', lat: 18.103, lng: 78.853, approve: false },
  { phone: '9000020011', name: 'Suresh Naik', vehicle_type: 'bike', vehicle_number: 'TS36AH8211', lat: 17.851, lng: 78.682, approve: true },
];
const CUSTOMERS = [
  { phone: '9000030001', name: 'Lakshmi Prasanna', line1: 'H.No 8-2-14, Bharath Nagar', lat: 18.1052, lng: 78.8478 },
  { phone: '9000030002', name: 'Ravi Teja', line1: 'Flat 302, Sai Residency, Ambedkar Circle', lat: 18.0998, lng: 78.8541 },
  { phone: '9000030003', name: 'Sravani Reddy', line1: '4-1-90, Laxmi Nagar Colony', lat: 18.0935, lng: 78.8492 },
  { phone: '9000030004', name: 'Venkat Reddy', line1: '12-7, Indira Nagar', lat: 18.1121, lng: 78.8498 },
  { phone: '9000030005', name: 'Anusha Goud', line1: '6-3-21, Srinivasa Nagar', lat: 18.0889, lng: 78.8573 },
  { phone: '9000030006', name: 'Harish Kumar', line1: '2-9-5, Narsapur Road', lat: 18.1078, lng: 78.8655 },
  { phone: '9000030007', name: 'Swapna Rani', line1: '9-1-33, Vivekananda Colony', lat: 18.0968, lng: 78.8408 },
  { phone: '9000030008', name: 'Mounika Naidu', line1: '1-45, Pragathi Nagar, Gajwel', lat: 17.8545, lng: 78.6862, city: 'Gajwel', pincode: '502278' },
];

// ---------------------------------------------------------------------------
async function main() {
  await get('/api/health').catch(() => { throw new Error(`The API is not running at ${API}. Start it with "npm run dev:api" first.`); });

  const { n } = await one('SELECT count(*)::int AS n FROM franchises');
  if (n > 0 && !RESET) {
    throw new Error('This database already has cities. Run "npm run db:demo:reset" to wipe cities, people and orders and seed again (catalogue and head-office login are kept).');
  }
  if (RESET) {
    if (config.isProd) throw new Error('Refusing to reset a production database');
    console.log('• wiping cities, admins, shops, partners, customers and orders …');
    await query('TRUNCATE franchises, customers, audit_log RESTART IDENTITY CASCADE');
    // items that came from pooja-store requests belong to the demo too (the master catalogue itself is kept)
    await query(`DELETE FROM products WHERE slug LIKE 'pooja-req-%'`);
  }

  // --- head office opens the cities and sets the fees --------------------------------------------
  const superT = (await post('/api/auth/super/login', { email: process.env.SUPER_ADMIN_EMAIL, password: process.env.SUPER_ADMIN_PASSWORD })).token;
  const city = {};
  for (const c of CITIES) {
    city[c.code] = await post('/api/super/franchises', { ...CITY_DEFAULTS, ...c, agreement_start: '2026-12-01' }, superT);
    console.log(`• city ${c.name} (${c.code}) — delivery fee ₹${Number(city[c.code].delivery_fee)} ${c.delivery_fee_slabs ? `(slabs ${c.delivery_fee_slabs.map((x) => `₹${x.fee}`).join(' / ')})` : ''} → ${c.delivery_fee_to === 'franchise' ? 'city keeps it (salaried riders)' : `partner gets ₹${c.agent_payout}`} · commission ${c.commission_pct}% · UPI ${c.upi_id}`);
  }
  const admins = {};
  for (const a of ADMINS) {
    await post('/api/super/admins', { franchise_id: city[a.city].id, email: a.email, name: a.name, phone: a.phone, role: a.role, password: a.password }, superT);
    admins[a.email] = (await post('/api/auth/admin/login', { email: a.email, password: a.password })).token;
  }
  const sdpAdmin = admins['siddipet.manager@phoolwala.test'];
  const gjwAdmin = admins['gajwel.manager@phoolwala.test'];
  const adminFor = (code) => (code === 'SDP' ? sdpAdmin : gjwAdmin);
  console.log(`• ${ADMINS.length} city admins`);

  // --- shops sign up in the shop app, upload documents, get approved, build menus -----------------
  const shops = [];
  for (const s of SHOPS) {
    const reg = await post('/api/auth/shop/register', {
      shop_name: s.shop_name, shop_type: s.type || 'flowers', owner_name: s.owner_name, phone: s.phone, password: PASSWORDS.shop,
      address_line: s.address_line, landmark: s.landmark, pincode: s.pincode || '502103', lat: s.lat, lng: s.lng,
      opens_at: '00:00', closes_at: '23:59', trade_licence_no: `TL/SDP/${s.phone.slice(-4)}`,
      bank_account_name: s.owner_name, bank_account_no: `5010${s.phone}`, bank_ifsc: 'SBIN0001234', upi_id: `${s.phone}@upi`,
    });
    const t = reg.token;
    for (const kind of ['licence', 'id_proof', 'bank_proof']) await uploadFile(`/api/shop/me/files/${kind}`, t, `${kind}.pdf`, samplePdf(`${s.shop_name} ${kind}`), 'application/pdf');
    if (s.photo) await uploadFile('/api/shop/me/files/photo', t, 'shop.webp', catalogImage(s.photo), 'image/webp');
    const code = reg.shop.code.slice(0, 3);
    const row = { ...s, id: reg.shop.id, code: reg.shop.code, city: code, token: t, menu: [] };
    shops.push(row);
    if (!s.approve) continue;
    await post(`/api/admin/shops/${row.id}/review`, { action: 'approve' }, adminFor(code));
    await put('/api/shop/me', {
      shop_name: s.shop_name, owner_name: s.owner_name, address_line: s.address_line, landmark: s.landmark, pincode: s.pincode || '502103',
      lat: s.lat, lng: s.lng, opens_at: '00:00', closes_at: '23:59', prep_minutes: s.prep, trade_licence_no: `TL/SDP/${s.phone.slice(-4)}`,
      bank_account_name: s.owner_name, bank_account_no: `5010${s.phone}`, bank_ifsc: 'SBIN0001234', upi_id: `${s.phone}@upi`,
    }, t);
    // menu: every core flower (or fruit) + a share of the rest, priced around the suggested price.
    // The shop app lists only the shop's own kind: flowers for flower shops, fruits for fruit shops, pooja items for pooja stores.
    const cat = (await get('/api/shop/catalog', t)).products;
    if (cat.some((p) => p.department !== (s.type || 'flowers'))) throw new Error(`${s.shop_name}: the shop app listed the wrong kind of items`);
    for (const p of cat) {
      const core = CORE_OF[s.type || 'flowers'].includes(p.name);
      const jasmineShop = s.shop_name === 'Mallepula Kotha' && /jasmine|malle|jaji/i.test(p.name);
      if (!core && !jasmineShop && !chance(s.share)) continue;
      const base = Number(p.suggested_price || 100);
      const price = Math.min(Number(p.mrp) || Infinity, Math.max(5, Math.round((base * (0.9 + rnd() * 0.25)) / 5) * 5));
      const stock = p.sell_unit === 'weight' ? (s.type === 'fruits' ? between(20, 60) : between(40, 120)) : ['basket', 'tray'].includes(p.sell_unit) ? between(2, 6) : between(8, 40);
      await put(`/api/shop/catalog/${p.id}`, { price, stock_qty: stock, is_available: true }, t);
      row.menu.push({ ...p, price });
    }
    await post('/api/shop/me/open', { is_open: true }, t);
  }
  const kinds = (type) => shops.filter((s) => (s.type || 'flowers') === type);
  console.log(`• ${kinds('flowers').length} flower shops (${kinds('flowers').filter((s) => !s.approve).length} waiting for review) with menus of ${kinds('flowers').filter((s) => s.approve).map((s) => s.menu.length).join(' / ')} flowers`);
  console.log(`• ${kinds('fruits').length} fruit shops (${kinds('fruits').filter((s) => !s.approve).length} waiting for review) with menus of ${kinds('fruits').filter((s) => s.approve).map((s) => s.menu.length).join(' / ')} fruits`);
  console.log(`• ${kinds('pooja').length} pooja stores (${kinds('pooja').filter((s) => !s.approve).length} waiting for review) with menus of ${kinds('pooja').filter((s) => s.approve).map((s) => s.menu.length).join(' / ')} pooja items`);

  // a pooja store asks for items that are not in the list: one approved by the city team, two waiting
  {
    const durga = shops.find((s) => s.phone === '9000010041');
    const pc = (await get('/api/shop/catalog', durga.token)).categories;
    const catId = (name) => pc.find((c) => c.name === name)?.id ?? null;
    const ask = (b) => post('/api/shop/item-requests', b, durga.token);
    const r1 = await ask({ name: 'Kalasam Cloth (Red)', name_te: 'కలశం వస్త్రం', category_id: catId('Coconut & Kalasam'), sell_unit: 'piece', unit_label: '1 cloth', mrp: 40, price: 35, stock_qty: 30 });
    await ask({ name: 'Ashtalakshmi Photo Frame', name_te: 'అష్టలక్ష్మి పటం', category_id: catId('Idols & Photo Frames'), sell_unit: 'piece', unit_label: '1 frame (12 × 15 in)', mrp: 399, price: 349, stock_qty: 5, note: 'Customers ask for it before Varalakshmi Vratham' });
    await ask({ name: 'Tulasi Kota (small)', name_te: 'తులసి కోట', category_id: catId('Daily Pooja'), sell_unit: 'piece', unit_label: '1 pot', mrp: 599, price: 520, stock_qty: 3 });
    await post(`/api/admin/item-requests/${r1.id}/approve`, {}, sdpAdmin);
    console.log('• pooja store item requests: 1 approved (now in the list), 2 waiting for the Siddipet team');
  }

  // --- delivery partners sign up in the partner app ---------------------------------------------
  const agents = [];
  for (const a of AGENTS) {
    const reg = await post('/api/auth/agent/register', {
      name: a.name, phone: a.phone, password: PASSWORDS.agent, vehicle_type: a.vehicle_type, vehicle_number: a.vehicle_number,
      driving_licence_no: `TS36-2019-${a.phone.slice(-4)}`, aadhaar_last4: a.phone.slice(-4), lat: a.lat, lng: a.lng,
      bank_account_name: a.name, bank_account_no: `3020${a.phone}`, bank_ifsc: 'HDFC0004567', upi_id: `${a.phone}@ybl`,
    });
    for (const kind of ['licence', 'id_proof', 'rc']) await uploadFile(`/api/agent/me/files/${kind}`, reg.token, `${kind}.pdf`, samplePdf(`${a.name} ${kind}`), 'application/pdf');
    const row = { ...a, id: reg.agent.id, code: reg.agent.code, city: reg.agent.code.slice(0, 3), token: reg.token };
    agents.push(row);
    if (!a.approve) continue;
    await post(`/api/admin/agents/${row.id}/review`, { action: 'approve' }, adminFor(row.city));
    await post('/api/agent/status', { online: true, lat: a.lat, lng: a.lng }, row.token);
  }
  console.log(`• ${agents.length} delivery partners (${agents.filter((a) => !a.approve).length} waiting for review)`);

  // --- customers sign up and save their address -------------------------------------------------
  const customers = [];
  for (const c of CUSTOMERS) {
    const reg = await post('/api/auth/customer/register', { name: c.name, phone: c.phone, password: PASSWORDS.customer });
    const addr = await post('/api/customer/addresses', {
      label: 'Home', contact_name: c.name, contact_phone: c.phone, line1: c.line1, city: c.city || 'Siddipet', pincode: c.pincode || '502103', lat: c.lat, lng: c.lng,
    }, reg.token);
    customers.push({ ...c, id: reg.user.id, token: reg.token, address: addr, city: c.city === 'Gajwel' ? 'GJW' : 'SDP' });
  }
  console.log(`• ${customers.length} customers with saved addresses`);

  // --- orders ---------------------------------------------------------------------------------------
  const tally = { cash: 0, upi: 0, delivered: 0, cancelled_customer: 0, rejected: 0, timeout: 0, cancelled_admin: 0, manual_assign: 0, live: 0 };
  const onlineAgents = (code) => agents.filter((a) => a.approve && a.city === code);
  async function refreshLocations() {
    for (const a of agents.filter((x) => x.approve)) {
      await post('/api/agent/location', { lat: +(a.lat + (rnd() - 0.5) * 0.004).toFixed(6), lng: +(a.lng + (rnd() - 0.5) * 0.004).toFixed(6) }, a.token);
    }
  }

  function basket(shop) {
    const everyday = shop.menu.filter((p) => Number(p.price) <= 700);
    const items = new Map();
    let total = 0;
    const want = between(1, 3);
    while (items.size < want || total < 150) {
      const p = pick(chance(0.85) ? everyday : shop.menu);
      const q = p.sell_unit === 'weight' ? between(2, 6) : between(1, Math.min(3, p.max_qty || 3));
      if (items.has(p.id)) continue;
      items.set(p.id, q);
      total += Number(p.price) * q;
      if (items.size >= 5) break;
    }
    return [...items].map(([product_id, quantity]) => ({ product_id, quantity }));
  }

  async function place(customer, shop, note) {
    return post('/api/customer/orders', {
      shop_id: shop.id, address_id: customer.address.id, payment_method: chance(0.7) ? 'cod' : 'upi_on_delivery', note, items: basket(shop),
    }, customer.token);
  }

  /** Walk one order through the whole flow. outcome: delivered | cancel_customer | reject | timeout | cancel_admin | assign_manual | live_* */
  async function runOrder(customer, shop, outcome) {
    const o = await place(customer, shop, chance(0.25) ? pick(['Please call before coming', 'Leave with the watchman', 'Need it before 7 am for pooja', 'Gift — please do not show the price']) : undefined);
    const admin = adminFor(shop.city);
    if (outcome === 'live_placed') { tally.live++; return o; }
    if (outcome === 'cancel_customer') { await post(`/api/customer/orders/${o.id}/cancel`, { reason: pick(['Ordered by mistake', 'Plans changed', 'Ordered from the wrong shop']) }, customer.token); tally.cancelled_customer++; return o; }
    if (outcome === 'reject') { await post(`/api/shop/orders/${o.id}/reject`, { reason: pick(['Flowers not fresh today', 'Item out of stock', 'Shop closing early today']) }, shop.token); tally.rejected++; return o; }
    if (outcome === 'timeout') {
      await query(`UPDATE orders SET placed_at = now() - interval '11 minutes' WHERE id = $1`, [o.id]);
      await query('SELECT fn_dispatch_tick()');
      tally.timeout++; return o;
    }
    await post(`/api/shop/orders/${o.id}/accept`, {}, shop.token);
    if (outcome === 'live_searching') { tally.live++; return o; }
    if (outcome === 'cancel_admin') { await post(`/api/admin/orders/${o.id}/cancel`, { reason: 'Customer phone switched off — could not confirm the address' }, admin); tally.cancelled_admin++; return o; }

    let agent;
    if (outcome === 'assign_manual') {
      const free = (await get(`/api/admin/orders/${o.id}`, admin)).free_partners;
      agent = agents.find((a) => a.id === free[0].id);
      await post(`/api/admin/orders/${o.id}/assign`, { agent_id: agent.id }, admin);
      tally.manual_assign++;
    } else {
      const { rows: offered } = await query(`SELECT agent_id FROM dispatch_offers WHERE order_id = $1 AND status = 'offered' ORDER BY distance_km`, [o.id]);
      if (!offered.length) throw new Error(`Order ${o.order_no}: no partner got an offer`);
      if (offered.length > 1 && chance(0.2)) {               // sometimes the nearest partner says no first
        const no = agents.find((a) => a.id === offered[0].agent_id);
        await post(`/api/agent/offers/${o.id}/decline`, {}, no.token);
        offered.shift();
      }
      const chosen = pick(offered);
      agent = agents.find((a) => a.id === chosen.agent_id);
      if (!agent) throw new Error(`offered ${JSON.stringify(offered)} chosen ${JSON.stringify(chosen)} known ${agents.map((a) => a.id)}`);
      await post(`/api/agent/offers/${o.id}/accept`, {}, agent.token);
    }
    if (outcome === 'live_preparing') { tally.live++; return o; }
    await post(`/api/shop/orders/${o.id}/ready`, {}, shop.token);
    await post(`/api/agent/orders/${o.id}/pickup`, {}, agent.token);
    if (outcome === 'live_on_the_way') { tally.live++; return o; }
    // what actually happened at the door: most people pay the way they chose, a few switch
    const via = o.payment_method === 'upi_on_delivery' ? (chance(0.85) ? 'upi' : 'cash') : (chance(0.85) ? 'cash' : 'upi');
    await post(`/api/agent/orders/${o.id}/deliver`, { otp: o.delivery_otp, collected_via: via }, agent.token);
    tally[via]++;
    if (chance(0.7)) {
      await post(`/api/customer/orders/${o.id}/rate`, {
        shop_rating: chance(0.75) ? 5 : pick([4, 4, 3]), agent_rating: chance(0.7) ? 5 : pick([4, 4, 3]),
        comment: chance(0.5) ? pick(['Very fresh flowers', 'Delivered on time', 'Nice packing', 'Good quantity for the price', 'Rider was polite']) : undefined,
      }, customer.token);
    }
    tally.delivered++;
    return o;
  }

  /** Move a finished order to a past day with a realistic timeline (accept 2–6 min, ready after prep, ride 8–22 min). */
  async function backdate(orderId, daysAgo, prepMin, outcome) {
    const hour = between(6, 20); const minute = between(0, 59);
    // today: a little earlier than now (but never before midnight); other days: some time between 6 am and 9 pm
    const t0 = daysAgo === 0
      ? await one(`SELECT GREATEST(now() - make_interval(mins => $1), (date_trunc('day', now() AT TIME ZONE 'Asia/Kolkata')) AT TIME ZONE 'Asia/Kolkata') AS t`, [between(70, 240)])
      : await one(
        `SELECT (date_trunc('day', now() AT TIME ZONE 'Asia/Kolkata') - make_interval(days => $1) + make_interval(hours => $2, mins => $3)) AT TIME ZONE 'Asia/Kolkata' AS t`,
        [daysAgo, hour, minute]);
    const T = (min) => new Date(new Date(t0.t).getTime() + min * 60000);
    const acc = between(2, 6); const ready = acc + prepMin + between(0, 5); const pick_ = ready + between(1, 6); const del = pick_ + between(8, 22);
    const m = { placed: 0, accepted: acc, offered_to_partners: acc + 0.1, partner_declined: acc + 0.5, partner_assigned: acc + 1, no_partner_free: acc + 1, ready, picked_up: pick_, delivered: del, cancelled: outcome === 'timeout' ? 10 : outcome === 'cancel_admin' ? acc + 15 : between(1, 9), rejected: between(1, 5) };
    await query(
      `UPDATE orders SET placed_at = $2::timestamptz,
              accepted_at = CASE WHEN accepted_at IS NULL THEN NULL ELSE $3::timestamptz END,
              assigned_at = CASE WHEN assigned_at IS NULL THEN NULL ELSE $4::timestamptz END,
              ready_at = CASE WHEN ready_at IS NULL THEN NULL ELSE $5::timestamptz END,
              picked_up_at = CASE WHEN picked_up_at IS NULL THEN NULL ELSE $6::timestamptz END,
              delivered_at = CASE WHEN delivered_at IS NULL THEN NULL ELSE $7::timestamptz END,
              cancelled_at = CASE WHEN cancelled_at IS NULL THEN NULL ELSE $8::timestamptz END,
              updated_at = CASE WHEN delivered_at IS NOT NULL THEN $7::timestamptz WHEN cancelled_at IS NOT NULL THEN $8::timestamptz ELSE $2::timestamptz END
        WHERE id = $1`,
      [orderId, T(0), T(m.accepted), T(m.partner_assigned), T(m.ready), T(m.picked_up), T(m.delivered), T(m.cancelled)]);
    const { rows: ev } = await query('SELECT id, event FROM order_events WHERE order_id = $1', [orderId]);
    for (const e of ev) await query('UPDATE order_events SET created_at = $2::timestamptz WHERE id = $1', [e.id, T(m[e.event] ?? 0)]);
    await query(`UPDATE dispatch_offers SET offered_at = $2::timestamptz, expires_at = $2::timestamptz + interval '60 seconds',
                        responded_at = CASE WHEN responded_at IS NULL THEN NULL WHEN status = 'declined' THEN $3::timestamptz ELSE $4::timestamptz END WHERE order_id = $1`,
      [orderId, T(m.offered_to_partners), T(m.partner_declined), T(m.partner_assigned)]);
    await query('UPDATE order_ratings SET created_at = $2::timestamptz WHERE order_id = $1', [orderId, T(m.delivered + 40)]);
  }

  const sdpShops = shops.filter((s) => s.approve && s.city === 'SDP');
  const gjwShop = shops.find((s) => s.city === 'GJW');
  const gjwFruit = shops.find((s) => s.city === 'GJW' && s.type === 'fruits');
  const sdpFruit = sdpShops.filter((s) => s.type === 'fruits');
  const sdpCustomers = customers.filter((c) => c.city === 'SDP');
  const gjwCustomer = customers.find((c) => c.city === 'GJW');

  // 14 days of history in Siddipet, 2–4 orders a day, a few going wrong in the usual ways
  const special = { 12: 'cancel_customer', 10: 'reject', 8: 'timeout', 6: 'assign_manual', 4: 'cancel_admin', 3: 'reject', 1: 'cancel_customer' };
  let made = 0;
  for (let day = 13; day >= 1; day--) {
    await refreshLocations();
    const count = between(2, 4);
    for (let i = 0; i < count; i++) {
      const outcome = i === 0 && special[day] ? special[day] : 'delivered';
      const shop = pick(sdpShops);
      const o = await runOrder(pick(sdpCustomers), shop, outcome);
      await backdate(o.id, day, shop.prep, outcome);
      made++;
    }
  }
  // Gajwel: a few orders so head office sees two cities
  await post('/api/agent/location', { lat: 17.851, lng: 78.682 }, agents.find((a) => a.city === 'GJW').token);
  for (const day of [9, 5, 2]) { const o = await runOrder(gjwCustomer, gjwShop, 'delivered'); await backdate(o.id, day, gjwShop.prep); made++; }
  { const o = await runOrder(gjwCustomer, gjwFruit, 'delivered'); await backdate(o.id, 3, gjwFruit.prep); made++; }

  // today: finished orders + live ones for the dashboards
  await refreshLocations();
  for (let i = 0; i < 3; i++) { const shop = pick(sdpShops); const o = await runOrder(pick(sdpCustomers), shop, 'delivered'); await backdate(o.id, 0, shop.prep); made++; }
  await runOrder(sdpCustomers[1], sdpShops[2], 'live_on_the_way');
  await runOrder(sdpCustomers[2], sdpShops[3], 'live_preparing');
  await runOrder(sdpCustomers[3], sdpShops[0], 'live_searching');
  await runOrder(sdpCustomers[4], sdpShops[1], 'live_placed');
  // fruits today: one delivered, one waiting for the fruit shop to accept
  { const o = await runOrder(sdpCustomers[5], sdpFruit[0], 'delivered'); await backdate(o.id, 0, sdpFruit[0].prep); }
  await runOrder(sdpCustomers[6], sdpFruit[0], 'live_placed');
  made += 6;
  console.log(`• ${made} orders: ${tally.delivered} delivered, ${tally.cancelled_customer} cancelled by customer, ${tally.rejected} rejected by shop, ${tally.timeout} auto-cancelled (shop did not accept), ${tally.cancelled_admin} cancelled by admin, ${tally.manual_assign} assigned by hand, ${tally.live} live now`);

  console.log(`• paid at the door: ${tally.cash} cash, ${tally.upi} UPI`);

  // --- combined orders: flowers + pooja items (+ fruits) from nearby shops, one rider, one delivery charge ---------
  async function runGroup(customer, gshops, outcome, daysAgo) {
    const lead = await post('/api/customer/orders', {
      carts: gshops.map((s) => ({ shop_id: s.id, items: basket(s) })), address_id: customer.address.id,
      payment_method: chance(0.6) ? 'cod' : 'upi_on_delivery', note: 'Pooja at home: please bring everything together',
    }, customer.token);
    const parts = lead.group.parts;
    const shopOf = (p) => gshops.find((s) => s.id === p.shop_id);
    for (const p of parts) await post(`/api/shop/orders/${p.id}/accept`, {}, shopOf(p).token);
    const { rows: offered } = await query(`SELECT agent_id FROM dispatch_offers WHERE order_id = $1 AND status = 'offered' ORDER BY distance_km`, [lead.id]);
    if (!offered.length) throw new Error(`Combined order ${lead.order_no}: no partner got an offer`);
    const agent = agents.find((a) => a.id === offered[0].agent_id);
    await post(`/api/agent/offers/${lead.id}/accept`, {}, agent.token);
    for (const p of parts) await post(`/api/shop/orders/${p.id}/ready`, {}, shopOf(p).token);
    if (outcome === 'live_collecting') {           // picked up at the first shop, on the way to the next
      await post(`/api/agent/orders/${parts[0].id}/pickup`, {}, agent.token);
      tally.live++; return lead;
    }
    for (const p of parts) await post(`/api/agent/orders/${p.id}/pickup`, {}, agent.token);
    const via = lead.payment_method === 'upi_on_delivery' ? 'upi' : 'cash';
    await post(`/api/agent/orders/${lead.id}/deliver`, { otp: lead.delivery_otp, collected_via: via }, agent.token);
    await post(`/api/customer/orders/${lead.id}/rate`, { shop_rating: 5, agent_rating: 5, comment: 'Flowers and pooja items came together. Very handy!' }, customer.token);
    // one delivery: every part gets the lead part's timeline
    await backdate(lead.id, daysAgo, 12);
    await query(`UPDATE orders x SET placed_at = l.placed_at, accepted_at = l.accepted_at, assigned_at = l.assigned_at, ready_at = l.ready_at,
                        picked_up_at = l.picked_up_at, delivered_at = l.delivered_at, updated_at = l.updated_at
                   FROM orders l WHERE l.id = $1 AND x.group_id = l.group_id AND x.id <> l.id`, [lead.id]);
    await query(`UPDATE order_events e SET created_at = COALESCE((SELECT max(le.created_at) FROM order_events le WHERE le.order_id = $1 AND le.event = e.event),
                                                           (SELECT placed_at FROM orders WHERE id = $1))
                   FROM orders x WHERE x.id = e.order_id AND x.group_id = (SELECT group_id FROM orders WHERE id = $1) AND x.id <> $1`, [lead.id]);
    tally[via]++; tally.delivered += parts.length;
    return lead;
  }
  {
    const pooja = sdpShops.filter((s) => s.type === 'pooja');
    const flower = sdpShops.find((s) => s.shop_name === 'Sri Lakshmi Flowers');
    await refreshLocations();
    const g1 = await runGroup(sdpCustomers[0], [flower, pooja[0]], 'delivered', 2);
    await refreshLocations();
    const g2 = await runGroup(sdpCustomers[5], [flower, pooja[0], sdpFruit[0]], 'live_collecting', 0);
    console.log(`• combined orders: ${g1.order_no} (flowers + pooja, delivered), ${g2.order_no} (flowers + pooja + fruits, rider collecting now)`);
  }

  // --- "Big pooja? Get your price": three talks with the Siddipet team at different stages ----------
  const { lists, slots } = await get('/api/public/pooja-lists');
  const istDay = (d) => new Date(Date.now() + 5.5 * 3600e3 + d * 86400e3).toISOString().slice(0, 10);
  const askPrice = (cust, list, days, extras, note) => post('/api/customer/price-requests', {
    template_id: list.id, title: list.name, pooja_date: istDay(days), time_slot: slots[1], address_id: cust.address.id,
    items: list.items.map((i) => ({ product_id: i.product_id, quantity: i.quantity })), extras, note }, cust.token);
  const teamPrice = async (prId, cut, final = false) => {
    const d = await get(`/api/admin/price-requests/${prId}`, sdpAdmin);
    const shop = d.shops[0];
    const lines = d.items.map((i) => ({ product_id: i.product_id, name: i.name, quantity: i.quantity, unit_label: i.unit_label,
      unit_price: Number(shop.prices[i.product_id] || d.suggested_prices[i.product_id] || 10) }));
    for (const x of d.extras) lines.push({ product_id: null, name: x.name, quantity: Number.parseInt(x.quantity, 10) || 1, unit_label: 'piece', unit_price: 35 });
    const flowers = lines.reduce((s, l) => s + l.quantity * l.unit_price, 0);
    const { delivery_fee } = await get(`/api/admin/delivery-fee?items_total=${flowers}`, sdpAdmin);
    const amount = Math.round((flowers + delivery_fee) * (1 - cut) / 10) * 10;
    return post(`/api/admin/price-requests/${prId}/quote`, { shop_id: shop.id, lines, delivery_fee, amount, final,
      message: `${shop.shop_name} will make it fresh on the morning of the pooja` }, sdpAdmin);
  };
  const byslug = (s) => lists.find((l) => l.slug === s);
  await askPrice(sdpCustomers[0], byslug('ayyappa-padi-pooja'), 4, [{ name: 'Coconuts', quantity: '18' }], '18 steps, 6 swamis. Please bring extra marigold for the steps.');
  const pr2 = await askPrice(sdpCustomers[1], byslug('satyanarayana-vratham'), 6, [], 'Pooja at 7 am, need everything by 6:30.');
  const q2 = await teamPrice(pr2.id, 0.05);
  await post(`/api/customer/price-requests/${pr2.id}/counter`, { amount: Math.ceil(Number(q2.current_amount) * 0.85), message: 'Can you do a little less? We order every month.' }, sdpCustomers[1].token);
  const pr3 = await askPrice(sdpCustomers[2], byslug('gruhapravesam'), 3, [], 'House warming, Bharat Nagar. Toran for 2 doors.');
  await teamPrice(pr3.id, 0.08, true);
  const placed = await post(`/api/customer/price-requests/${pr3.id}/accept`, {}, sdpCustomers[2].token);
  console.log(`• pooja price talks: 1 new, 1 customer bargained (team to answer), 1 agreed → order ${placed.order_no} waiting for the city admin to pick a rider`);

  // --- Daily pooja flowers: monthly plans at every stage ------------------------------------------------
  const subPacks = await get(`/api/public/subscription-packs?lat=${sdpCustomers[0].lat}&lng=${sdpCustomers[0].lng}`);
  const packOf = (slug) => subPacks.packs.find((p) => p.slug === slug);
  const subscribe = (cust, pack, { dows = [1, 2, 3, 4, 5, 6, 7], months = 1, call_me = false, note = null, items = null, slot = 1 } = {}) =>
    post('/api/customer/subscriptions', {
      pack_id: pack?.id ?? null, title: pack?.name ?? null, items: items || pack.items.map((i) => ({ product_id: i.product_id, quantity: i.quantity })),
      days_of_week: dows, time_slot: subPacks.slots[slot], months, start_date: istDay(1), address_id: cust.address.id, call_me, note }, cust.token);
  /** the team agrees the price: the estimate (a little less for regulars), the nearest shop with most of the flowers, the nearest rider */
  const subQuote = async (id, tok, cut = 0, message = null) => {
    const d = await get(`/api/admin/subscriptions/${id}`, tok);
    const shop = [...d.shops].sort((a, b) => b.has_items - a.has_items || Number(a.distance_km) - Number(b.distance_km))[0];
    const price = Math.round((Number(d.estimate) * (1 - cut)) / 10) * 10;
    const perMorning = price / d.deliveries_planned;
    const shopPack = Math.max(10, Math.min(Math.ceil(Number(shop.pack_price || 0) * 0.8) || Math.floor(perMorning * 0.75), Math.floor(perMorning * 0.8)));
    return post(`/api/admin/subscriptions/${id}/quote`, { price, shop_id: shop.id, shop_pack_price: shopPack, agent_id: d.agents[0].id,
      message: message || `${shop.shop_name} makes your pack fresh every morning` }, tok);
  };
  /** move a plan back in time by "days" (a multiple of 7 keeps the weekdays): mornings before today are delivered */
  const backdateSub = async (id, days, { missed = null, skipped = null } = {}) => {
    await query(`UPDATE subscription_deliveries SET day = day - $2::int WHERE subscription_id = $1`, [id, days]);
    await query(`UPDATE subscriptions SET start_date = start_date - $2::int, end_date = end_date - $2::int, created_at = created_at - make_interval(days => $2::int + 1),
                   quoted_at = quoted_at - make_interval(days => $2::int + 1), paid_claimed_at = paid_claimed_at - make_interval(days => $2::int),
                   activated_at = activated_at - make_interval(days => $2::int) WHERE id = $1`, [id, days]);
    await query(`UPDATE subscription_deliveries SET status = 'delivered', packed_at = (day + time '06:05') AT TIME ZONE 'Asia/Kolkata',
                   delivered_at = (day + time '06:40') AT TIME ZONE 'Asia/Kolkata' WHERE subscription_id = $1 AND day < fn_ist_today()`, [id]);
    if (missed) await query(`UPDATE subscription_deliveries SET status = 'missed', packed_at = NULL, delivered_at = NULL, note = $3 WHERE subscription_id = $1 AND day = fn_ist_today() - $2::int`, [id, missed.ago, missed.note]);
    if (skipped) {
      await query(`UPDATE subscription_deliveries SET status = 'skipped', packed_at = NULL, delivered_at = NULL, skipped_at = (day - 1 + time '18:00') AT TIME ZONE 'Asia/Kolkata' WHERE subscription_id = $1 AND day = fn_ist_today() - $2::int`, [id, skipped]);
      const sub = await one('SELECT * FROM subscriptions WHERE id = $1', [id]);   // the skipped morning comes back at the end
      const { d: next } = await one('SELECT fn_sub_days($1::date + 1, $2::int[], 1) AS d', [sub.end_date, sub.days_of_week]);
      await query(`INSERT INTO subscription_deliveries (subscription_id, day, shop_id, agent_id, shop_amount) VALUES ($1, $2, $3, $4, $5)`, [id, next, sub.shop_id, sub.agent_id, sub.shop_pack_price]);
      await query('UPDATE subscriptions SET end_date = $2 WHERE id = $1', [id, next]);
    }
  };
  const [sc1, sc2, sc3, sc4, sc5, sc6] = sdpCustomers;
  // 1. Medium pack every day, paid by UPI, 12 days in (today's pack still to make and deliver; one missed, one skipped)
  const s1 = await subscribe(sc1, packOf('medium'), { note: 'Please leave it on the bench by the gate.' });
  await subQuote(s1.id, sdpAdmin, 0.03, 'Regular customer price, as we discussed on the phone');
  await post(`/api/customer/subscriptions/${s1.id}/pay`, { method: 'upi', reference: '634512098871' }, sc1.token);
  await post(`/api/admin/subscriptions/${s1.id}/activate`, {}, sdpAdmin);
  await backdateSub(s1.id, 12, { missed: { ago: 6, note: 'Shop had no fresh jasmine that morning' }, skipped: 4 });
  await post(`/api/customer/subscriptions/${s1.id}/skip`, { day: istDay(5) }, sc1.token);   // away next week for a day
  // 2. Large pack Mon / Wed / Fri for 3 months, cash to the team, 2 weeks in
  const s2 = await subscribe(sc2, packOf('large'), { dows: [1, 3, 5], months: 3, slot: 0 });
  await subQuote(s2.id, sdpAdmin);
  await post(`/api/admin/subscriptions/${s2.id}/activate`, { cash_received: true }, sdpAdmin);
  await backdateSub(s2.id, 14);
  // 3. Small pack, ending in 2 days → shows under "Ending in 5 days", customer can renew
  const s3 = await subscribe(sc6 || sc3, packOf('small'), { slot: 2 });
  await subQuote(s3.id, sdpAdmin);
  await post(`/api/customer/subscriptions/${s3.id}/pay`, { method: 'upi', reference: '512200934417' }, (sc6 || sc3).token);
  await post(`/api/admin/subscriptions/${s3.id}/activate`, {}, sdpAdmin);
  await backdateSub(s3.id, 28);
  // 4. paid by UPI, waiting for the team to check and activate
  const s4 = await subscribe(sc3, packOf('medium'), { dows: [1, 2, 3, 4, 5, 6] });
  await subQuote(s4.id, sdpAdmin);
  await post(`/api/customer/subscriptions/${s4.id}/pay`, { method: 'upi', reference: '700145522390' }, sc3.token);
  // 5. price sent, waiting for the customer to pay
  const s5 = await subscribe(sc4, packOf('small'), { months: 3 });
  await subQuote(s5.id, sdpAdmin, 0, 'Fresh marigold and roses every morning. Pay by UPI or cash to our team.');
  // 6. new "make your own" request, customer wants a call
  const own = subPacks.products.filter((p) => /tulasi|lotus|jasmine-malle|bilva/.test(p.slug)).slice(0, 3);
  await subscribe(sc5, null, { call_me: true, dows: [5, 7], items: own.map((p) => ({ product_id: p.id, quantity: 1 })), note: 'For Friday and Sunday pooja. Please call after 6 pm.' });
  // Gajwel: one plan just started
  const gc = customers.find((c) => c.city === 'GJW');
  const gPacks = await get(`/api/public/subscription-packs?lat=${gc.lat}&lng=${gc.lng}`);
  const g1 = await post('/api/customer/subscriptions', { pack_id: gPacks.packs[0].id, title: gPacks.packs[0].name, items: gPacks.packs[0].items.map((i) => ({ product_id: i.product_id, quantity: i.quantity })),
    days_of_week: [1, 2, 3, 4, 5, 6, 7], time_slot: gPacks.slots[1], months: 1, start_date: istDay(1), address_id: gc.address.id, call_me: false }, gc.token);
  await subQuote(g1.id, gjwAdmin);
  await post(`/api/customer/subscriptions/${g1.id}/pay`, { method: 'cash' }, gc.token);
  await post(`/api/admin/subscriptions/${g1.id}/activate`, {}, gjwAdmin);
  // the Siddipet manager pays one shop part of what it earned for packs
  const subRep = await get(`/api/admin/subscriptions-report?from=${istDay(-29)}&to=${istDay(0)}`, sdpAdmin);
  const owed = subRep.shops.find((x) => Number(x.due) >= 200);
  if (owed) await post('/api/admin/subscription-payouts', { shop_id: owed.shop_id, amount: Math.floor(Number(owed.due) / 200) * 100, method: 'upi', reference: `SUBPAY${owed.shop_id}` }, sdpAdmin);
  console.log(`• daily-flower plans: 4 active (1 ending soon, 1 in Gajwel), 1 paid waiting to activate, 1 price sent, 1 new with "call me" · collected ₹${subRep.summary.collected}`);

  // --- UPI check: the manager ticks UPI payments older than 2 days as seen in the bank statement -------
  const { rows: upiRows } = await query(
    `SELECT id, franchise_id, delivered_at FROM orders WHERE collected_via = 'upi' AND delivered_at < now() - interval '2 days' ORDER BY id`);
  for (const u of upiRows) {
    const tok = u.franchise_id === city.SDP.id ? sdpAdmin : gjwAdmin;
    await post(`/api/admin/orders/${u.id}/upi-verify`, { verified: true }, tok);
    await query(`UPDATE orders SET upi_verified_at = delivered_at + interval '1 day' WHERE id = $1`, [u.id]);   // ticked the next morning
  }
  console.log(`• UPI verified by the managers: ${upiRows.length} (newer ones left to verify)`);

  // --- settlements: riders hand over cash, the city pays shops and partners ------------------------
  const sett = await get('/api/admin/settlements', sdpAdmin);
  let deposits = 0; let payouts = 0;
  for (const a of sett.agents.slice(0, 4)) {
    const cash = Math.floor(Number(a.cash_in_hand) / 100) * 100;
    if (cash > 0) { await post('/api/admin/cash-deposits', { agent_id: a.agent_id, amount: cash, note: 'Cash handed over at city office' }, sdpAdmin); deposits++; }
  }
  for (const s of sett.shops.slice(0, 3)) {
    const amt = Math.floor((Number(s.balance_due) * 0.6) / 100) * 100;
    if (amt > 0) { await post('/api/admin/payouts', { party_type: 'shop', party_id: s.shop_id, amount: amt, method: 'bank', reference: `NEFT${s.shop_id}${amt}` }, sdpAdmin); payouts++; }
  }
  for (const a of sett.agents.slice(0, 3)) {
    const amt = Math.floor(Number(a.balance_due) / 40) * 40 - 40;
    if (amt > 0) { await post('/api/admin/payouts', { party_type: 'agent', party_id: a.agent_id, amount: amt, method: 'upi', reference: `UPI${a.agent_id}${amt}` }, sdpAdmin); payouts++; }
  }
  // Gajwel: the freelance partner hands over cash and gets paid ₹40 per delivery
  const gSett = await get('/api/admin/settlements', gjwAdmin);
  for (const a of gSett.agents) {
    const cash = Math.floor(Number(a.cash_in_hand) / 100) * 100;
    if (cash > 0) { await post('/api/admin/cash-deposits', { agent_id: a.agent_id, amount: cash, note: 'Cash handed over at Gajwel office' }, gjwAdmin); deposits++; }
    const amt = Math.floor(Number(a.balance_due) / 40) * 40 - 40;
    if (amt > 0) { await post('/api/admin/payouts', { party_type: 'agent', party_id: a.agent_id, amount: amt, method: 'upi', reference: `UPI${a.agent_id}${amt}` }, gjwAdmin); payouts++; }
  }
  console.log(`• settlements: ${deposits} cash deposits, ${payouts} payouts`);

  // people joined a few weeks ago
  await query(`UPDATE shops SET created_at = now() - interval '20 days', reviewed_at = CASE WHEN reviewed_at IS NULL THEN NULL ELSE now() - interval '19 days' END WHERE status <> 'pending'`);
  await query(`UPDATE agents SET created_at = now() - interval '20 days', reviewed_at = CASE WHEN reviewed_at IS NULL THEN NULL ELSE now() - interval '19 days' END WHERE status <> 'pending'`);
  await query(`UPDATE customers SET created_at = now() - interval '18 days'`);

  console.log('\nDemo ready. Accounts (see docs/TEST_ACCOUNTS.md):');
  console.table([
    { app: 'Head office', login: process.env.SUPER_ADMIN_EMAIL, password: '(SUPER_ADMIN_PASSWORD in backend/.env)' },
    ...ADMINS.map((a) => ({ app: `City admin (${a.role})`, login: a.email, password: a.password })),
    ...shops.map((s) => ({ app: `Shop${s.approve ? '' : ' (pending)'}`, login: s.phone, password: PASSWORDS.shop, name: s.shop_name })),
    ...agents.map((a) => ({ app: `Partner${a.approve ? '' : ' (pending)'}`, login: a.phone, password: PASSWORDS.agent, name: a.name })),
    ...customers.map((c) => ({ app: 'Customer', login: c.phone, password: PASSWORDS.customer, name: c.name })),
  ]);
}

main()
  .catch((e) => { console.error(`\n✗ ${e.message}`); if (process.env.DEBUG) console.error(e.stack); process.exitCode = 1; })
  .finally(() => pool.end());
