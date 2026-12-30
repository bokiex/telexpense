import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { Pool } from 'pg';

const owner = '900000000001';

function testDatabaseUrl() {
  let url;
  try { url = new URL(process.env.E2E_DATABASE_URL); } catch {}
  if (!url || !['postgres:', 'postgresql:'].includes(url.protocol) ||
      !['127.0.0.1', 'localhost'].includes(url.hostname) ||
      url.pathname !== '/telexpense_e2e' || !url.username || !url.password || url.search || url.hash) {
    throw new Error('Set E2E_DATABASE_URL to a password-authenticated local PostgreSQL database named telexpense_e2e (without URL options).');
  }
  for (const path of ['.env', '.env.local', '.env.production', '.env.production.local']) {
    if (existsSync(path)) throw new Error(`Use a clean worktree without ${path} for E2E.`);
  }
  return url.href;
}

function run(command, args, env, label, visible = false) {
  const result = spawnSync(command, args, { env, stdio: visible ? 'inherit' : 'ignore' });
  if (result.status !== 0) throw new Error(`${label} failed.`);
}

try {
  const connectionString = testDatabaseUrl();
  if (!existsSync('.next/BUILD_ID')) throw new Error('Run npm run build before E2E.');
  const pool = new Pool({ connectionString, ssl: false, connectionTimeoutMillis: 5000 });
  let empty;
  try {
    const { rows } = await pool.query(`select not exists (
      select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public'
    ) and not exists (
      select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'
    ) as empty`);
    empty = rows[0].empty;
  } catch {
    throw new Error('Could not inspect the local E2E database.');
  } finally {
    await pool.end();
  }
  if (!empty) throw new Error('The E2E database must be empty. Recreate only your disposable test database before rerunning.');

  const env = {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    DISPLAY: process.env.DISPLAY,
    XAUTHORITY: process.env.XAUTHORITY,
    PLAYWRIGHT_BROWSERS_PATH: process.env.PLAYWRIGHT_BROWSERS_PATH,
    CI: process.env.CI,
    TZ: 'UTC',
    PGSSLMODE: 'disable',
    NODE_ENV: 'production',
    NEXT_TELEMETRY_DISABLED: '1',
    DATABASE_URL: connectionString,
    API_KEY: randomBytes(24).toString('hex'),
    OWNER_USER_ID: owner,
    TELEXPENSE_E2E: '1'
  };
  run(process.execPath, ['db/migrate.mjs'], env, 'Initial schema migration');
  run(process.execPath, ['db/migrate.mjs'], env, 'Schema reapplication');
  const fixturePool = new Pool({ connectionString, ssl: false, connectionTimeoutMillis: 5000 });
  try {
    await fixturePool.query('insert into public.users (telegram_user_id, first_name) values ($1, $2)', [owner, 'Synthetic']);
  } catch {
    throw new Error('Could not seed the synthetic E2E owner.');
  } finally {
    await fixturePool.end();
  }
  console.log('Applied the production schema twice and seeded the synthetic owner.');
  run('./node_modules/.bin/playwright', ['test', ...process.argv.slice(2)], env, 'Browser suite', true);
} catch (error) {
  console.error('E2E:', error.message);
  process.exitCode = 1;
}
