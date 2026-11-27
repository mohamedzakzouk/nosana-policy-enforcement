import pg from 'pg';
import { config } from '../config.js';

const { Pool } = pg;

export const pool = new Pool({
  connectionString: config.databaseUrl,
  max: 10,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 5_000,
  application_name: 'nosana-policy-enforcement'
});

pool.on('error', (error) => {
  console.error('Unexpected PostgreSQL pool error', error);
});
