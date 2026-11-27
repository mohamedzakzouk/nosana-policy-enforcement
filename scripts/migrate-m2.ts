import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pool } from '../src/db/pool.js';

const version = '002_live_job_enforcement';
try {
  const existing = await pool.query('SELECT version FROM schema_migrations WHERE version=$1', [version]);
  if (existing.rowCount) {
    console.log(`Migration ${version} already applied`);
  } else {
    const sql = await readFile(resolve(process.cwd(), 'database/migrations/002_live_job_enforcement.sql'), 'utf8');
    await pool.query(sql);
    await pool.query('INSERT INTO schema_migrations(version) VALUES($1) ON CONFLICT DO NOTHING', [version]);
    console.log(`Applied migration ${version}`);
  }
} catch (error) {
  console.error(`Migration ${version} failed:`, error);
  process.exitCode = 1;
} finally {
  await pool.end();
}
