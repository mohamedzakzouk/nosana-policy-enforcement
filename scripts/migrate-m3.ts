import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pool } from '../src/db/pool.js';

const version='003_deployment_heartbeat_revocation';
try{
 const current=await pool.query('SELECT version FROM schema_migrations WHERE version=$1',[version]);
 if(current.rowCount){console.log(`Migration ${version} already applied`);}
 else{
  const sql=await readFile(resolve(process.cwd(),'database/migrations/003_deployment_heartbeat_revocation.sql'),'utf8');
  await pool.query(sql);
  await pool.query('INSERT INTO schema_migrations(version) VALUES($1) ON CONFLICT DO NOTHING',[version]);
  console.log(`Applied migration ${version}`);
 }
}catch(error){console.error(`Migration ${version} failed:`,error);process.exitCode=1;}
finally{await pool.end();}
