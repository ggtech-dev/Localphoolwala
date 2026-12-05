// End-to-end check of the running API: browse → quote → OTP → order → admin alert data → status updates → reports.
// Uses a dedicated test phone number and DELETES only the rows it created at the end.
// Usage: (API running) npm run check
import 'dotenv/config';
import { pool } from '../src/db.js';

const BASE = `http://localhost:${process.env.PORT || 5050}/api`;
const TEST_PHONE = '9999900001';
let pass = 0;

async function call(method, path, body, token) {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = res.headers.get('content-type')?.includes('json') ? await res.json() : await res.text();
  return { status: res.status, data };
}
function ok(cond, label, extra) {
  if (!cond) {
    console.error(`✗ ${label}`, extra !== undefined ? JSON.stringify(extra).slice(0, 400) : '');
    throw new Error(`Check failed: ${label}`);
  }
  pass++;
  console.log(`✓ ${label}`);
}

async function cleanup() {
  const { rows } = await pool.query('SELECT id FROM customers WHERE phone = $1', [TEST_PHONE]);
  if (rows[0]) {
    const { rows: orders } = await pool.query('SELECT id FROM orders WHERE customer_id = $1', [rows[0].id]);
    for (const o of orders) await pool.query('CALL sp_release_order_stock($1)', [o.id]);
    await pool.query('DELETE FROM orders WHERE customer_id = $1', [rows[0].id]);
    await pool.query('DELETE FROM customers WHERE id = $1', [rows[0].id]);
  }
  await pool.query('DELETE FROM otp_codes WHERE phone = $1', [TEST_PHONE]);
}

async function main() {
  await cleanup();
  const cfg = await call('GET', '/config');
  ok(cfg.status === 200 && cfg.data.departments.some((d) => d.code === 'flowers'), 'config returns Flowers department');
  const today = cfg.data.today;

  const cats = await call('GET', '/categories?department=flowers');
  ok(cats.data.length >= 5, `flower categories (${cats.data.length})`);

  const list = await call('GET', '/products?department=flowers&category=bouquets');
  ok(list.data.products.length > 0, `bouquets listed (${list.data.products.length})`);

  // Fruits tab follows the admin switch: listed when enabled, hidden when disabled
  const fruitsOn = cfg.data.departments.some((d) => d.code === 'fruits');
  const fruits = await call('GET', '/products?department=fruits');
  ok(fruitsOn ? fruits.data.products.length > 0 : fruits.data.products.length === 0,
    fruitsOn ? `fruits listed while enabled (${fruits.data.products.length})` : 'fruits hidden while disabled');

  const detail = await call('GET', '/products/red-roses-bouquet');
  ok(detail.data.product.option_groups.length >= 2, 'bouquet has size/wrapping/colour options');
  const large = detail.data.product.option_groups.find((g) => g.group === 'Size').choices.find((c) => c.name.startsWith('Large'));
  const items = [{ product_id: detail.data.product.id, quantity: 1, options: { Size: large.id } }];

  const quote = await call('POST', '/cart/quote', { items, date: today, pincode: '502103', delivery_type: 'slot' });
  const expectSub = (Number(detail.data.product.price) + Number(large.price_delta)).toFixed(2);
  ok(quote.data.subtotal === expectSub, `quote re-prices with options (₹${quote.data.subtotal} = base + size)`, quote.data);
  ok(Number(quote.data.total) === Number(quote.data.subtotal) + Number(quote.data.delivery_fee) && quote.data.area?.name,
    `total = items + delivery for ${quote.data.area?.name} (₹${quote.data.subtotal} + ₹${quote.data.delivery_fee} = ₹${quote.data.total})`, quote.data);

  const bad = await call('GET', '/delivery/options?pincode=123456');
  ok(bad.data.area === null, 'unserviceable pincode rejected');

  // Use tomorrow so slots are always open regardless of current time
  const tomorrow = new Date(Date.parse(`${today}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);
  const opts = await call('GET', `/delivery/options?pincode=502103&date=${tomorrow}`);
  const slot = opts.data.slots.find((s) => s.available);
  ok(slot, `available slot for tomorrow (${slot?.label})`);

  // Register → wrong password → forgot password (mobile + date of birth) → old session signed out
  const reg = await call('POST', '/auth/register', { phone: TEST_PHONE, name: 'Smoke Test', date_of_birth: '1990-05-17', password: 'first-pass1' });
  ok(reg.status === 201 && reg.data.token, 'customer registered with mobile, DOB and password');
  const dup = await call('POST', '/auth/register', { phone: TEST_PHONE, name: 'Other', date_of_birth: '1991-01-01', password: 'other-pass1' });
  ok(dup.status === 409, 'same mobile cannot register twice');
  const wrong = await call('POST', '/auth/login', { phone: TEST_PHONE, password: 'nope-nope' });
  ok(wrong.status === 401, 'wrong password rejected');
  const badDob = await call('POST', '/auth/password/reset', { phone: TEST_PHONE, date_of_birth: '1990-05-18', new_password: 'second-pass2' });
  ok(badDob.status === 400, 'reset refused with wrong date of birth');
  const reset = await call('POST', '/auth/password/reset', { phone: TEST_PHONE, date_of_birth: '1990-05-17', new_password: 'second-pass2' });
  ok(reset.data.token, 'password reset with mobile + date of birth');
  const oldSession = await call('GET', '/me', null, reg.data.token);
  ok(oldSession.status === 401, 'old session signed out after password reset');
  const login = await call('POST', '/auth/login', { phone: TEST_PHONE, password: 'second-pass2' });
  ok(login.data.token, 'customer signed in with new password');
  const ct = login.data.token;

  const adminBlocked = await call('GET', '/admin/orders', null, ct);
  ok(adminBlocked.status === 401, 'customer token cannot reach admin API');

  const order = await call('POST', '/orders', {
    items,
    delivery: { type: 'slot', date: tomorrow, slot_id: slot.id },
    address: { contact_name: 'Lakshmi', contact_phone: '9876543210', line1: '3-5-12, Mustabad Road', city: 'Siddipet', pincode: '502103' },
    gift: { enabled: true, recipient_name: 'Lakshmi', recipient_phone: '9876543210', message: 'Happy birthday!', card_language: 'te', hide_price: true, sender_name: 'Ravi' },
    substitution_preference: 'contact',
    payment_method: 'cod',
  }, ct);
  ok(order.status === 201 && order.data.order_number, `order placed (${order.data.order_number})`, order.data);

  const al = await call('POST', '/admin/auth/login', { email: process.env.SEED_ADMIN_EMAIL, password: process.env.SEED_ADMIN_PASSWORD });
  ok(al.data.token, 'admin signed in');
  const at = al.data.token;

  const dash = await call('GET', '/admin/dashboard', null, at);
  ok(dash.data.unacknowledged.some((o) => o.id === order.data.id), 'new order appears in admin alerts');

  for (const s of ['accepted', 'preparing', 'out_for_delivery', 'delivered']) {
    const r = await call('POST', `/admin/orders/${order.data.id}/status`, { status: s }, at);
    ok(r.status === 200 && r.data.status === s, `admin → ${s}`, r.data);
  }
  const back = await call('POST', `/admin/orders/${order.data.id}/status`, { status: 'preparing' }, at);
  ok(back.status === 409, 'cannot move a delivered order backwards');

  const mine = await call('GET', `/me/orders/${order.data.id}`, null, ct);
  ok(mine.data.history.map((h) => h.status).join(',') === 'placed,accepted,preparing,out_for_delivery,delivered', 'customer timeline shows every status');
  ok(mine.data.gift?.card_language === 'te', 'gift message saved (Telugu card)');

  const pay = await call('POST', `/admin/orders/${order.data.id}/payments`, { kind: 'payment', method: 'cod', amount: Number(mine.data.total) }, at);
  ok(pay.data.payment_status === 'paid', 'COD payment recorded');

  // Second order, cancelled → stock is returned and it is excluded from sales
  const before = (await pool.query('SELECT fn_product_remaining($1, $2) AS r', [items[0].product_id, tomorrow])).rows[0].r;
  const o2 = await call('POST', '/orders', {
    items, delivery: { type: 'slot', date: tomorrow, slot_id: slot.id },
    address: { contact_name: 'Test', contact_phone: '9876543210', line1: '1-1-1 Test St', city: 'Siddipet', pincode: '502103' },
    payment_method: 'cod',
  }, ct);
  const mid = (await pool.query('SELECT fn_product_remaining($1, $2) AS r', [items[0].product_id, tomorrow])).rows[0].r;
  ok(Number(mid) === Number(before) - 1, 'stock reserved on order');
  const cancel = await call('POST', `/me/orders/${o2.data.id}/cancel`, { reason: 'Changed plans' }, ct);
  ok(cancel.data.status === 'cancelled', 'customer cancelled a new order');
  const after = (await pool.query('SELECT fn_product_remaining($1, $2) AS r', [items[0].product_id, tomorrow])).rows[0].r;
  ok(Number(after) === Number(before), 'stock returned after cancel (sp_release_order_stock)');

  const rep = await call('GET', `/admin/reports?preset=today`, null, at);
  ok(rep.status === 200 && rep.data.summary.cancelled_orders >= 1 && rep.data.summary.completed_orders >= 1, 'reports separate completed and cancelled');

  console.log(`\nAll ${pass} checks passed.`);
}

main()
  .catch((err) => {
    console.error(`\n${err.message}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await cleanup();
    console.log('Test data removed.');
    await pool.end();
  });
