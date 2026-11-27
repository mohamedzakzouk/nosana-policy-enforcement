import { migrate } from '../src/db/migrate.js';
import { pool } from '../src/db/pool.js';

try {
  await migrate();
} catch (error) {
  console.error('Database migration failed:', error);
  process.exitCode = 1;
} finally {
  await pool.end();
}
