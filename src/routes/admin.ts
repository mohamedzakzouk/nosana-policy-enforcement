import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { createProducerCredential } from '../auth/credentials.js';
import { authenticateAdmin } from '../auth/authenticate.js';
import { PolicyDefinitionSchema } from '../policies/schema.js';

const TenantInput = z.object({ name: z.string().min(2).max(120) }).strict();
const ProducerInput = z.object({ tenant_id: z.string().uuid(), name: z.string().min(2).max(120), agent_id: z.string().min(1).max(200) }).strict();
const WorkloadInput = z.object({
  tenant_id: z.string().uuid(),
  agent_id: z.string().min(1).max(200),
  nosana_job_address: z.string().min(16).max(100).optional(),
  nosana_deployment_id: z.string().min(1).max(200).optional(),
  deployment_strategy: z.enum(['standalone', 'scheduled', 'infinite', 'unknown']).default('standalone')
}).strict().refine((value) => value.nosana_job_address || value.nosana_deployment_id, {
  message: 'nosana_job_address or nosana_deployment_id is required'
});
const PolicyInput = z.object({
  tenant_id: z.string().uuid(),
  agent_id: z.string().min(1).max(200),
  name: z.string().min(1).max(120),
  enabled: z.boolean().default(true),
  definition: PolicyDefinitionSchema
}).strict();

async function requireAdmin(request: FastifyRequest, reply: { code: (status: number) => { send: (payload: unknown) => unknown } }): Promise<boolean> {
  if (await authenticateAdmin(request.headers.authorization)) return true;
  reply.code(401).send({ error: 'UNAUTHORIZED', message: 'Valid admin bearer token required' });
  return false;
}

export async function registerAdminRoutes(app: FastifyInstance, pool: Pool): Promise<void> {
  app.post('/v1/admin/tenants', async (request, reply) => {
    if (!(await requireAdmin(request, reply))) return;
    const parsed = TenantInput.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: 'VALIDATION_ERROR', details: parsed.error.flatten() });
    const result = await pool.query<{ id: string; name: string; created_at: Date }>(
      `INSERT INTO tenants(name) VALUES ($1) RETURNING id, name, created_at`, [parsed.data.name]
    );
    return reply.code(201).send({ tenant: result.rows[0] });
  });

  app.post('/v1/admin/producers', async (request, reply) => {
    if (!(await requireAdmin(request, reply))) return;
    const parsed = ProducerInput.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: 'VALIDATION_ERROR', details: parsed.error.flatten() });
    const credential = await createProducerCredential();
    try {
      const result = await pool.query<{ id: string; tenant_id: string; name: string; created_at: Date }>(
        `INSERT INTO producers(tenant_id, name, agent_id, credential_hash)
         VALUES ($1, $2, $3, $4) RETURNING id, tenant_id, name, agent_id, created_at`,
        [parsed.data.tenant_id, parsed.data.name, parsed.data.agent_id, credential.hash]
      );
      const producer = result.rows[0]!;
      return reply.code(201).send({
        producer,
        token: `${producer.id}.${credential.token}`,
        warning: 'This token is displayed once. Store it securely; the server retains only a salted scrypt verifier.'
      });
    } catch (error) {
      const pgError = error as { code?: string };
      if (pgError.code === '23505') return reply.code(409).send({ error: 'PRODUCER_NAME_EXISTS' });
      throw error;
    }
  });

  app.post('/v1/admin/workloads', async (request, reply) => {
    if (!(await requireAdmin(request, reply))) return;
    const parsed = WorkloadInput.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: 'VALIDATION_ERROR', details: parsed.error.flatten() });
    const d = parsed.data;
    const result = await pool.query(
      `INSERT INTO workloads(tenant_id, agent_id, nosana_job_address, nosana_deployment_id, deployment_strategy)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (tenant_id, agent_id) DO UPDATE SET
         nosana_job_address = EXCLUDED.nosana_job_address,
         nosana_deployment_id = EXCLUDED.nosana_deployment_id,
         deployment_strategy = EXCLUDED.deployment_strategy,
         enabled = TRUE,
         updated_at = NOW()
       RETURNING *`,
      [d.tenant_id, d.agent_id, d.nosana_job_address ?? null, d.nosana_deployment_id ?? null, d.deployment_strategy]
    );
    return reply.code(201).send({ workload: result.rows[0] });
  });

  app.post('/v1/admin/policies', async (request, reply) => {
    if (!(await requireAdmin(request, reply))) return;
    const parsed = PolicyInput.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: 'VALIDATION_ERROR', details: parsed.error.flatten() });
    const d = parsed.data;
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const policyResult = await client.query<{ id: string; current_version: number }>(
        `INSERT INTO policies(tenant_id, agent_id, name, enabled, current_version)
         VALUES ($1, $2, $3, $4, 1)
         ON CONFLICT (tenant_id, agent_id, name) DO UPDATE SET
           enabled = EXCLUDED.enabled,
           current_version = policies.current_version + 1,
           updated_at = NOW()
         RETURNING id, current_version`,
        [d.tenant_id, d.agent_id, d.name, d.enabled]
      );
      const policy = policyResult.rows[0]!;
      await client.query(
        `INSERT INTO policy_versions(policy_id, version, definition) VALUES ($1, $2, $3::jsonb)`,
        [policy.id, policy.current_version, JSON.stringify({ ...d.definition, version: policy.current_version })]
      );
      await client.query(
        `INSERT INTO audit_events(tenant_id, entity_type, entity_id, event_type, payload)
         VALUES ($1, 'policy', $2, 'policy.version_created', $3::jsonb)`,
        [d.tenant_id, policy.id, JSON.stringify({ version: policy.current_version, agent_id: d.agent_id, name: d.name })]
      );
      await client.query('COMMIT');
      return reply.code(201).send({ policy_id: policy.id, version: policy.current_version, enabled: d.enabled });
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });

  app.get('/v1/admin/incidents', async (request, reply) => {
    if (!(await requireAdmin(request, reply))) return;
    const query = z.object({ tenant_id: z.string().uuid(), limit: z.coerce.number().int().min(1).max(100).default(50) }).safeParse(request.query);
    if (!query.success) return reply.code(400).send({ error: 'VALIDATION_ERROR', details: query.error.flatten() });
    const result = await pool.query(
      `SELECT i.*, a.action_type, a.state AS action_state, a.created_at AS action_created_at
       FROM incidents i
       LEFT JOIN enforcement_actions a ON a.incident_id = i.id
       WHERE i.tenant_id = $1
       ORDER BY i.created_at DESC LIMIT $2`,
      [query.data.tenant_id, query.data.limit]
    );
    return { incidents: result.rows };
  });
}
