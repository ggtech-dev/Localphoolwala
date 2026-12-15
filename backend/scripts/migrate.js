// Applies backend/migrations/*.sql in order, once each (recorded in schema_migrations). Safe to re-run.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { config } from '../src/config.js';

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../migrations');
const client = new pg.Client({ ...config.db, options: `-c timezone=${config.timezone}` });

await client.connect();
try {
  await client.query(`CREATE SCHEMA IF NOT EXISTS ${config.schema}`);
  await client.query(`SET search_path = ${config.schema}`);
  await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  const { rows } = await client.query('SELECT name FROM schema_migrations');
  const done = new Set(rows.map((r) => r.name));
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
  let applied = 0;
  for (const f of files) {
    if (done.has(f)) continue;
    const sql = fs.readFileSync(path.join(dir, f), 'utf8');
    await client.query('BEGIN');
    try {
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [f]);
      await client.query('COMMIT');
      console.log(`  applied ${f}`);
      applied++;
    } catch (err) {
      await client.query('ROLLBACK');
      console.error(`  FAILED ${f}: ${err.message}${err.position ? ` (at character ${err.position})` : ''}`);
      process.exitCode = 1;
      break;
    }
  }
  console.log(applied ? `Done: ${applied} migration(s) applied to schema "${config.schema}".` : `Database is up to date (schema "${config.schema}").`);
} finally {
  await client.end();
}
