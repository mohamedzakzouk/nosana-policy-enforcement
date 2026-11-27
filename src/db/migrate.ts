import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pool } from './pool.js';

const migrationPath = resolve(process.cwd(), 'database/migrations/001_initial.sql');

export async function migrate(): Promise<void> {
  const sql = await readFile(migrationPath, 'utf8');
  await pool.query(sql);
  await pool.query(
    `INSERT INTO schema_migrations(version) VALUES ($1) ON CONFLICT (version) DO NOTHING`,
    ['001_initial']
  );
  console.log('Applied migration 001_initial');
}
