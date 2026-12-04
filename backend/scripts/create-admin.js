// Create (or reset the password of) an admin user.
// Usage: npm run create-admin -- email@example.com "Full Name" owner|manager|staff "Password123"
import bcrypt from 'bcryptjs';
import { pool } from '../src/db.js';

const [email, name, role = 'manager', password] = process.argv.slice(2);
if (!email || !name || !password || !['owner', 'manager', 'staff'].includes(role) || password.length < 8) {
  console.log('Usage: npm run create-admin -- <email> "<name>" <owner|manager|staff> "<password (8+ chars)>"');
  process.exit(1);
}
const hash = await bcrypt.hash(password, 12);
const { rows } = await pool.query(
  `INSERT INTO admin_users (email, name, role, password_hash) VALUES ($1, $2, $3, $4)
   ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name, role = EXCLUDED.role, password_hash = EXCLUDED.password_hash, is_active = TRUE
   RETURNING id, email, role`,
  [email.toLowerCase(), name, role, hash],
);
console.log('Admin ready:', rows[0]);
await pool.end();
