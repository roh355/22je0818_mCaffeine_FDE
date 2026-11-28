import { existsSync } from 'node:fs';
import { loadEnvFile } from 'node:process';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const projectRoot = fileURLToPath(new URL('../', import.meta.url));
const environmentFile = new URL('../.env', import.meta.url);
if (existsSync(environmentFile)) loadEnvFile(fileURLToPath(environmentFile));

function main() {
  if (!process.env.DATABASE_URL) throw new Error('Configure DATABASE_URL before setup.');
  const hostname = new URL(process.env.DATABASE_URL).hostname;
  if (
    process.env.NODE_ENV === 'production' ||
    !['localhost', '127.0.0.1', '[::1]'].includes(hostname)
  ) {
    throw new Error('Demo database setup is restricted to a local development database.');
  }
  const password = process.env.SEED_PASSWORD;
  if (!password || password.length < 12 || Buffer.byteLength(password, 'utf8') > 72) {
    throw new Error(
      'Configure SEED_PASSWORD (12+ characters; at most 72 UTF-8 bytes) before setup.',
    );
  }
  for (const name of [
    'S3_ENDPOINT',
    'S3_REGION',
    'S3_BUCKET',
    'S3_ACCESS_KEY_ID',
    'S3_SECRET_ACCESS_KEY',
  ]) {
    if (!process.env[name]) throw new Error(`Configure ${name} before setup.`);
  }

  run('Build API and shared contracts', ['--filter', '@po/api...', 'build']);
  run('Apply database migrations', ['db:migrate']);
  run('Seed demo users, POs, history, and PDF objects', ['--filter', '@po/api', 'db:seed']);
  console.log('Local database setup complete. Existing records and credentials were preserved.');
}

function run(label, args) {
  console.log(label);
  // Running through pnpm supplies its CLI path; reuse the current Node runtime.
  const cli = process.env.npm_execpath;
  const command = cli ? process.execPath : 'pnpm';
  const commandArgs = cli ? [cli, ...args] : args;
  const result = spawnSync(command, commandArgs, {
    cwd: projectRoot,
    stdio: 'inherit',
    env: process.env,
  });
  if (result.error || result.status !== 0)
    throw new Error(`${label} failed; subsequent steps were not run.`);
}

try {
  main();
} catch (error) {
  // Print only authored setup errors, never the database URL or raw driver errors.
  const message = error instanceof Error ? error.message : '';
  const safe = [
    'Configure ',
    'Demo database setup',
    'Build API',
    'Apply database',
    'Seed demo',
  ].some((prefix) => message.startsWith(prefix));
  console.error(
    safe ? message : 'Database setup failed. Check the local environment and services.',
  );
  process.exitCode = 1;
}
