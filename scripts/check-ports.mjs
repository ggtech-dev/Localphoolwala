// Checks that the ports this project uses are free before starting, so we never
// collide with other applications on this machine. Ports come from each app's .env.
import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';

function portFromEnv(file, fallback) {
  try {
    const m = fs.readFileSync(file, 'utf8').match(/^PORT=(\d+)/m);
    return m ? Number(m[1]) : fallback;
  } catch {
    return fallback;
  }
}

const root = path.resolve(import.meta.dirname, '..');
const apps = [
  ['API (backend)', portFromEnv(path.join(root, 'backend/.env'), 5050), 'backend/.env'],
  ['Customer shop', portFromEnv(path.join(root, 'customer-web/.env'), 5180), 'customer-web/.env'],
  ['Admin portal', portFromEnv(path.join(root, 'admin-web/.env'), 5190), 'admin-web/.env'],
];

// A port counts as busy if something accepts connections on it (IPv4 or IPv6)
// or if we cannot bind it ourselves. Checking both catches dual-stack servers on Windows.
function accepts(port, host) {
  return new Promise((resolve) => {
    const sock = net.connect({ port, host });
    sock.setTimeout(700);
    sock.once('connect', () => { sock.destroy(); resolve(true); });
    sock.once('timeout', () => { sock.destroy(); resolve(false); });
    sock.once('error', () => resolve(false));
  });
}
function canBind(port, host) {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once('error', (e) => resolve(e.code === 'EAFNOSUPPORT' || e.code === 'EADDRNOTAVAIL'));
    srv.once('listening', () => srv.close(() => resolve(true)));
    srv.listen(port, host);
  });
}
async function isFree(port) {
  if ((await accepts(port, '127.0.0.1')) || (await accepts(port, '::1'))) return false;
  return (await canBind(port, '0.0.0.0')) && (await canBind(port, '::'));
}

async function suggest(start) {
  for (let p = start + 1; p < start + 200; p++) if (await isFree(p)) return p;
  return null;
}

let ok = true;
for (const [name, port, file] of apps) {
  if (await isFree(port)) {
    console.log(`  ✓ ${name.padEnd(14)} port ${port} is free`);
  } else {
    ok = false;
    console.log(`  ✗ ${name.padEnd(14)} port ${port} is IN USE by another program — set PORT=${await suggest(port)} in ${file}`);
  }
}
if (!ok) {
  console.log('\nIf you change the API port, also update API_URL in customer-web/.env and admin-web/.env, and CORS_ORIGINS in backend/.env.');
  process.exit(1);
}
