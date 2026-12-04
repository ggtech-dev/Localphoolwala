import pg from 'pg';
import { config } from './config.js';

// DATE columns come back as 'YYYY-MM-DD' strings (no accidental timezone shifts).
pg.types.setTypeParser(1082, (v) => v);
// BIGINT (e.g. COUNT(*)) as JS number. NUMERIC stays a string to keep money exact.
pg.types.setTypeParser(20, (v) => parseInt(v, 10));

export const pool = new pg.Pool({
  ...config.db,
  max: 10,
  // Every session works in IST so ::date and now()::date use the Telangana calendar day.
  options: `-c timezone=${config.timezone}`,
});

pool.on('error', (err) => console.error('[db] idle client error', err.message));

export function query(text, params) {
  return pool.query(text, params);
}

/** Run fn(client) inside a transaction; rolls back on any error. */
export async function withTransaction(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
