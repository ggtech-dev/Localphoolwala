import { config } from './config.js';
import { pool } from './db.js';
import { createApp } from './app.js';
import { startDispatchTimer } from './jobs/dispatch.js';
import { startNotifier } from './jobs/notify.js';

const app = createApp();
const server = app.listen(config.port, () => {
  console.log(`[api] LocalPhoolwala API on http://localhost:${config.port} (schema "${config.schema}", ${config.env})`);
});

const stopTimer = config.dispatchTickSeconds > 0 ? startDispatchTimer(config.dispatchTickSeconds) : () => {};
const stopNotifier = config.pushTickSeconds > 0 ? startNotifier(config.pushTickSeconds) : () => {};

function shutdown(signal) {
  console.log(`[api] ${signal} received, shutting down`);
  stopTimer();
  stopNotifier();
  server.close(() => pool.end().then(() => process.exit(0)));
  setTimeout(() => process.exit(1), 8000).unref();
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
