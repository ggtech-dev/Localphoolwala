import 'dotenv/config';

function required(name) {
  const value = process.env[name];
  if (!value) {
    console.error(`\n[config] Missing required environment variable ${name}. See backend/.env.example\n`);
    process.exit(1);
  }
  return value;
}

export const config = {
  env: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT || 5050),
  corsOrigins: (process.env.CORS_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean),
  db: {
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 5432),
    user: required('DB_USER'),
    password: required('DB_PASSWORD'),
    database: required('DB_NAME'),
  },
  customerJwtSecret: required('CUSTOMER_JWT_SECRET'),
  adminJwtSecret: required('ADMIN_JWT_SECRET'),
  timezone: 'Asia/Kolkata',
  // Folder with the built web apps (shop/ and admin/). Set in the Docker image; empty in development.
  webDist: process.env.WEB_DIST || '',
};

if (config.customerJwtSecret === config.adminJwtSecret) {
  console.error('[config] CUSTOMER_JWT_SECRET and ADMIN_JWT_SECRET must be different.');
  process.exit(1);
}
