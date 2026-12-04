import { config } from './config.js';
import { createApp } from './app.js';
import { pool } from './db.js';
import { startOrderListener } from './services/realtime.js';

async function main() {
  try {
    await pool.query('SELECT 1');
  } catch (err) {
    console.error(`\n[db] Cannot connect to PostgreSQL at ${config.db.host}:${config.db.port}/${config.db.database} as ${config.db.user}`);
    console.error(`     ${err.message}\n     Check backend/.env and that PostgreSQL is running.\n`);
    process.exit(1);
  }
  const { rows } = await pool.query(`SELECT to_regclass('public.orders') AS t`);
  if (!rows[0].t) {
    console.error('\n[db] Tables are missing. Run:  npm run migrate  &&  npm run seed   (inside backend/)\n');
    process.exit(1);
  }

  const app = createApp();
  const server = app.listen(config.port, () => {
    console.log(`[api] Flower marketplace API on http://localhost:${config.port}  (TZ Asia/Kolkata, OTP dev mode: ${config.otpDevMode})`);
  });
  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`\n[api] Port ${config.port} is already used by another application. Set PORT in backend/.env to a free port.\n`);
      process.exit(1);
    }
    throw err;
  });

  await startOrderListener();

  const shutdown = () => {
    server.close(() => pool.end().then(() => process.exit(0)));
    setTimeout(() => process.exit(0), 3000).unref();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main();
