import { pathToFileURL } from 'node:url';
import { resolve, isAbsolute } from 'node:path';
import type { NosanaDeploymentClientFactory, NosanaDeploymentClientPort } from './deployment-types.js';

export async function loadNosanaDeploymentFactory(): Promise<NosanaDeploymentClientFactory> {
  const configured = process.env.M3_NOSANA_DEPLOYMENT_FACTORY_MODULE;
  if (!configured) throw new Error('M3_NOSANA_DEPLOYMENT_FACTORY_MODULE is required for deployment enforcement');
  const modulePath = isAbsolute(configured) ? configured : resolve(process.cwd(), configured);
  const module = await import(pathToFileURL(modulePath).href) as {
    DEPLOYMENT_FACTORY_READY?: boolean;
    createNosanaDeploymentClient?: (input: { apiKey: string }) => Promise<NosanaDeploymentClientPort>;
  };
  if (module.DEPLOYMENT_FACTORY_READY !== true) throw new Error('Deployment factory is not approved: set DEPLOYMENT_FACTORY_READY=true only after V-03/V-05 and SDK integration tests pass');
  if (typeof module.createNosanaDeploymentClient !== 'function') throw new Error('Deployment factory must export createNosanaDeploymentClient({apiKey})');
  return { create: (input) => module.createNosanaDeploymentClient!(input) };
}
