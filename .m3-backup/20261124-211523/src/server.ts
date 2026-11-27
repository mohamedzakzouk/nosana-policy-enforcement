import { buildApp } from './app.js';
import { config } from './config.js';
import { pool } from './db/pool.js';
import { loadNosanaClientFactory } from './nosana/factory-loader.js';
import { NosanaJobAdapter } from './nosana/sdk-adapter.js';
import { EnforcementWorker } from './enforcement/worker.js';

const app = await buildApp(pool);
let worker: EnforcementWorker | undefined;
let workerPromise: Promise<void> | undefined;

if (config.enforcementMode === 'live') {
  const factory = await loadNosanaClientFactory();
  worker = new EnforcementWorker(pool, new NosanaJobAdapter(factory), config.worker);
  workerPromise = worker.run().catch((error) => app.log.error(error, 'Enforcement worker stopped unexpectedly'));
  app.log.warn('LIVE JOB ENFORCEMENT ENABLED. This process can terminate registered Nosana jobs.');
} else {
  app.log.info('Enforcement mode is dry_run. No Nosana stop calls will be made.');
}

try {
  await app.listen({ host: config.host, port: config.port });
} catch (error) {
  worker?.stop();
  app.log.error(error);
  await pool.end();
  process.exit(1);
}

const shutdown = async (signal: string) => {
  app.log.info({ signal }, 'Shutting down');
  worker?.stop();
  await app.close();
  await workerPromise;
  await pool.end();
  process.exit(0);
};
process.once('SIGINT', () => void shutdown('SIGINT'));
process.once('SIGTERM', () => void shutdown('SIGTERM'));
