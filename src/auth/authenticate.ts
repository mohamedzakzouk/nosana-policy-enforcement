import type { Pool } from 'pg';
import { verifyProducerCredential, safeSecretEquals } from './credentials.js';
import { config } from '../config.js';

export type ProducerPrincipal = {
  id: string;
  tenant_id: string;
  name: string;
  agent_id: string;
};

export async function authenticateAdmin(header: string | undefined): Promise<boolean> {
  if (!header?.startsWith('Bearer ')) return false;
  return safeSecretEquals(header.slice(7), config.adminApiKey);
}

export async function authenticateProducer(pool: Pool, header: string | undefined): Promise<ProducerPrincipal | null> {
  if (!header?.startsWith('Bearer ')) return null;
  const token = header.slice(7);
  const separator = token.indexOf('.');
  if (separator < 1) return null;
  const producerId = token.slice(0, separator);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(producerId)) return null;
  const secret = token.slice(separator + 1);
  if (!secret || secret.length < 32) return null;

  const { rows } = await pool.query<ProducerPrincipal & { credential_hash: string; revoked_at: Date | null }>(
    `SELECT id, tenant_id, name, agent_id, credential_hash, revoked_at
     FROM producers WHERE id = $1`, [producerId]
  );
  const producer = rows[0];
  if (!producer || producer.revoked_at) return null;
  if (!(await verifyProducerCredential(secret, producer.credential_hash))) return null;
  return { id: producer.id, tenant_id: producer.tenant_id, name: producer.name, agent_id: producer.agent_id };
}
