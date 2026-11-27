import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { authenticateAdmin } from '../auth/authenticate.js';
import { encryptSecret } from '../security/encryption.js';

const CredentialBody = z.object({ api_key: z.string().min(16).max(4096) }).strict();
const ListQuery = z.object({ tenant_id: z.string().uuid(), limit: z.coerce.number().int().min(1).max(100).default(50) });

async function authorized(request: FastifyRequest, reply: FastifyReply): Promise<boolean> {
  if (await authenticateAdmin(request.headers.authorization)) return true;
  reply.code(401).send({ error: 'UNAUTHORIZED' });
  return false;
}

export async function registerEnforcementAdminRoutes(app: FastifyInstance, pool: Pool): Promise<void> {
  app.put('/v1/admin/tenants/:tenantId/nosana-credential', async (request, reply) => {
    if (!(await authorized(request, reply))) return;
    const params = z.object({ tenantId: z.string().uuid() }).safeParse(request.params);
    const body = CredentialBody.safeParse(request.body);
    if (!params.success || !body.success) {
      return reply.code(400).send({ error: 'VALIDATION_ERROR', params: params.success ? undefined : params.error.flatten(), body: body.success ? undefined : body.error.flatten() });
    }
    let encrypted: ReturnType<typeof encryptSecret>;
    try { encrypted = encryptSecret(body.data.api_key); }
    catch (error) { return reply.code(503).send({ error: 'CREDENTIAL_ENCRYPTION_UNAVAILABLE', message: error instanceof Error ? error.message : String(error) }); }

    await pool.query(
      `INSERT INTO nosana_operator_credentials(tenant_id, credential_kind, encrypted_secret, encryption_key_version)
       VALUES($1, 'api_key', $2, $3)
       ON CONFLICT (tenant_id) DO UPDATE SET
         encrypted_secret=EXCLUDED.encrypted_secret,
         encryption_key_version=EXCLUDED.encryption_key_version,
         updated_at=NOW()`,
      [params.data.tenantId, encrypted.ciphertext, encrypted.keyVersion]
    );
    await pool.query(
      `INSERT INTO audit_events(tenant_id,entity_type,entity_id,event_type,payload)
       VALUES($1,'tenant',$1,'nosana.api_credential_rotated',$2::jsonb)`,
      [params.data.tenantId, JSON.stringify({ credential_kind: 'api_key' })]
    );
    return reply.code(204).send();
  });

  app.delete('/v1/admin/tenants/:tenantId/nosana-credential', async (request, reply) => {
    if (!(await authorized(request, reply))) return;
    const params = z.object({ tenantId: z.string().uuid() }).safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: 'VALIDATION_ERROR', details: params.error.flatten() });
    await pool.query('DELETE FROM nosana_operator_credentials WHERE tenant_id=$1', [params.data.tenantId]);
    return reply.code(204).send();
  });

  app.get('/v1/admin/enforcement', async (request, reply) => {
    if (!(await authorized(request, reply))) return;
    const query = ListQuery.safeParse(request.query);
    if (!query.success) return reply.code(400).send({ error: 'VALIDATION_ERROR', details: query.error.flatten() });
    const result = await pool.query(
      `SELECT a.*, i.agent_id, i.rule_id, i.summary,
              o.status AS outbox_status, o.attempts, o.last_error AS outbox_error
       FROM enforcement_actions a
       JOIN incidents i ON i.id=a.incident_id
       LEFT JOIN enforcement_outbox o ON o.action_id=a.id
       WHERE a.tenant_id=$1
       ORDER BY a.created_at DESC LIMIT $2`,
      [query.data.tenant_id, query.data.limit]
    );
    return { actions: result.rows };
  });
}
