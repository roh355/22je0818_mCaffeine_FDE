import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';

const path = new URL('../.env', import.meta.url);
const postgresPassword = randomBytes(24).toString('hex');
const values = {
  NODE_ENV: 'development',
  APP_ORIGIN: 'http://localhost:5173',
  PORT: '3000',
  POSTGRES_USER: 'po_app',
  POSTGRES_PASSWORD: postgresPassword,
  POSTGRES_DB: 'purchase_orders',
  POSTGRES_PORT: '5432',
  DATABASE_URL: `postgresql://po_app:${postgresPassword}@localhost:5432/purchase_orders?schema=public`,
  JWT_ACCESS_SECRET: randomBytes(48).toString('hex'),
  JWT_ISSUER: 'po-approvals-api',
  JWT_AUDIENCE: 'po-approvals-web',
  SEED_PASSWORD: randomBytes(24).toString('hex'),
  S3_ENDPOINT: 'http://localhost:9000',
  S3_PUBLIC_ENDPOINT: 'http://localhost:9000',
  S3_REGION: 'us-east-1',
  S3_BUCKET: 'po-originals-dev',
  S3_ACCESS_KEY_ID: randomBytes(12).toString('hex'),
  S3_SECRET_ACCESS_KEY: randomBytes(32).toString('hex'),
  S3_FORCE_PATH_STYLE: 'true',
  S3_PORT: '9000',
  S3_CONSOLE_PORT: '9001',
};

try {
  writeFileSync(
    path,
    Object.entries(values)
      .map(([key, value]) => `${key}=${value}`)
      .join('\n') + '\n',
    {
      flag: 'wx',
      mode: 0o600,
    },
  );
  console.log('Created .env with local development settings and fresh credentials.');
} catch (error) {
  if (error.code === 'EEXIST') {
    console.error('.env already exists; it was not changed.');
    process.exitCode = 1;
  } else {
    throw error;
  }
}
