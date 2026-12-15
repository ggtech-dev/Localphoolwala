import pg from 'pg';
import { config } from './config.js';

// DATE as 'YYYY-MM-DD' (no timezone shifts); COUNT(*) as number; NUMERIC stays a string (exact money)
pg.types.setTypeParser(1082, (v) => v);
pg.types.setTypeParser(20, (v) => parseInt(v, 10));

export const pool = new pg.Pool({
  ...config.db,
  max: 15,
  // Every session: India time, and only this platform's schema
  options: `-c timezone=${config.timezone} -c search_path=${config.schema}`,
});

pool.on('error', (err) => console.error('[db] idle client error', err.message));

// A single statement that PostgreSQL stopped because of a deadlock (40P01) or a serialization conflict (40001)
// was rolled back completely, so running it again is safe. Busy moments (two riders accepting at once) can hit this.
const RETRY_CODES = new Set(['40P01', '40001']);
export async function query(text, params) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await pool.query(text, params);
    } catch (err) {
      if (!RETRY_CODES.has(err.code) || attempt >= 2) throw err;
      console.warn(`[db] ${err.code === '40P01' ? 'deadlock' : 'serialization conflict'} — retrying (${attempt + 1}) · ${String(err.where || '').split('\n').slice(-2).join(' ← ').slice(0, 300)}`);
      await new Promise((r) => setTimeout(r, 20 + Math.random() * 80));
    }
  }
}

export async function one(text, params) {
  const { rows } = await query(text, params);
  return rows[0] ?? null;
}

/** Run fn(client) in a transaction; rolls back on any error. */
export async function tx(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const out = await fn(client);
    await client.query('COMMIT');
    return out;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
