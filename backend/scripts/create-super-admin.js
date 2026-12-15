// npm run create-super-admin -- email "Name" "Password"   (no arguments: uses SUPER_ADMIN_* from .env)
// Running it again with the same email resets that password.
import bcrypt from 'bcryptjs';
import { pool, one } from '../src/db.js';

const [email = process.env.SUPER_ADMIN_EMAIL, name = process.env.SUPER_ADMIN_NAME || 'Head Office', password = process.env.SUPER_ADMIN_PASSWORD] = process.argv.slice(2);
if (!email || !password || password.length < 8) {
  console.error('Usage: npm run create-super-admin -- email@example.com "Name" "Password (8+ chars)"');
  process.exit(1);
}
const row = await one(
  `INSERT INTO super_admins (email, name, password_hash) VALUES ($1,$2,$3)
   ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name, password_hash = EXCLUDED.password_hash, is_active = TRUE
   RETURNING id, email, (xmax = 0) AS created`,
  [email.toLowerCase(), name, await bcrypt.hash(password, 10)],
);
console.log(`${row.created ? 'Created' : 'Updated'} super admin ${row.email} (id ${row.id})`);
await pool.end();
