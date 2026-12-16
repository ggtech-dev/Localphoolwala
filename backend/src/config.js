import 'dotenv/config';

function required(name) {
  const v = process.env[name];
  if (!v) throw new Error(`Missing ${name} in backend/.env (see .env.example)`);
  return v;
}

const schema = process.env.DB_SCHEMA || 'public';
if (!/^[a-z_][a-z0-9_]*$/.test(schema)) throw new Error('DB_SCHEMA must be a plain lowercase identifier');

export const config = {
  port: Number(process.env.PORT || 6060),
  env: process.env.NODE_ENV || 'development',
  isProd: process.env.NODE_ENV === 'production',
  corsOrigins: (process.env.CORS_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean),
  timezone: 'Asia/Kolkata',
  db: {
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 5432),
    user: required('DB_USER'),
    password: required('DB_PASSWORD'),
    database: required('DB_NAME'),
  },
  schema,
  jwtSecret: required('JWT_SECRET'),
  dispatchTickSeconds: Number(process.env.DISPATCH_TICK_SECONDS || 10),
  // Phone alerts (Web Push). Make keys once with: npx web-push generate-vapid-keys
  vapid: {
    publicKey: process.env.VAPID_PUBLIC_KEY || '',
    privateKey: process.env.VAPID_PRIVATE_KEY || '',
    subject: process.env.VAPID_SUBJECT || 'mailto:support@localphoolwala.com',
  },
  pushTickSeconds: Number(process.env.PUSH_TICK_SECONDS || 2),
};
