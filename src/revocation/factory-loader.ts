import { pathToFileURL } from 'node:url';
import { resolve, isAbsolute } from 'node:path';
import type { CredentialRevocationAdapter, CredentialRevocationResult } from './types.js';

export async function loadCredentialRevocationAdapter(): Promise<CredentialRevocationAdapter> {
  const configured = process.env.M3_CREDENTIAL_REVOCATION_FACTORY_MODULE;
  if (!configured) throw new Error('M3_CREDENTIAL_REVOCATION_FACTORY_MODULE is required when credential revocation is enabled');
  const modulePath = isAbsolute(configured) ? configured : resolve(process.cwd(), configured);
  const module = await import(pathToFileURL(modulePath).href) as {
    REVOCATION_FACTORY_READY?: boolean;
    createCredentialRevocationAdapter?: () => Promise<CredentialRevocationAdapter> | CredentialRevocationAdapter;
  };
  if (module.REVOCATION_FACTORY_READY !== true) throw new Error('Credential revocation factory is not approved; complete issuer validation and set REVOCATION_FACTORY_READY=true');
  if (typeof module.createCredentialRevocationAdapter !== 'function') throw new Error('Revocation factory must export createCredentialRevocationAdapter()');
  return await module.createCredentialRevocationAdapter();
}
