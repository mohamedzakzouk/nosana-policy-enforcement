import { pathToFileURL } from 'node:url';
import { resolve, isAbsolute } from 'node:path';
import type { NosanaClientFactory, NosanaClientPort } from './types.js';

/**
 * The SDK client's constructor/authentication surface is deliberately isolated.
 * Set NOSANA_CLIENT_FACTORY_MODULE to a local module exporting:
 *   export async function createNosanaClient({ apiKey }): Promise<NosanaClientPort>
 * The module must use the pinned @nosana/kit 2.0.23 API and return an object
 * exposing api.jobs.stop(address, {idempotencyKey}) and api.jobs.get(address).
 */
export async function loadNosanaClientFactory(): Promise<NosanaClientFactory> {
  const configured = process.env.NOSANA_CLIENT_FACTORY_MODULE;
  if (!configured) throw new Error('NOSANA_CLIENT_FACTORY_MODULE is required when live job enforcement is enabled');
  const absolutePath = isAbsolute(configured) ? configured : resolve(process.cwd(), configured);
  const module = await import(pathToFileURL(absolutePath).href) as {
    NOSANA_FACTORY_READY?: boolean;
    createNosanaClient?: (input: { apiKey: string }) => Promise<unknown> | unknown;
  };
  if (module.NOSANA_FACTORY_READY !== true) {
    throw new Error('Nosana factory module must export NOSANA_FACTORY_READY=true after the V-01 and SDK constructor checks are complete');
  }
  if (typeof module.createNosanaClient !== 'function') {
    throw new Error('Nosana factory module must export createNosanaClient({apiKey})');
  }
  return {
    async create(input) {
      return await module.createNosanaClient!(input) as NosanaClientPort;
    }
  };
}

