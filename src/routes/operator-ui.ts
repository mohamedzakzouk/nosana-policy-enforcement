import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { authenticateAdmin } from '../auth/authenticate.js';
import { hashOperatorPassword, verifyOperatorPassword } from '../auth/operator-passwords.js';
import {
  authorizeTenant, clearSessionCookie, createOperatorSession,
  resolveOperatorSession, revokeOperatorSession, setOperatorCookies, verifyCsrf,
  type OperatorSession
} from '../auth/operator-session.js';
import { config } from '../config.js';

const LoginSchema = z.object({ email: z.string().trim().email().max(254), password: z.string().min(1).max(256) }).strict();
const CreateOperatorSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(12).max(256),
  tenant_id: z.string().uuid(),
  role: z.enum(['owner', 'admin', 'viewer']).default('owner')
}).strict();
const TenantQuery = z.object({ tenant_id: z.string().uuid() }).strict();
const IncidentQuery = z.object({ tenant_id: z.string().uuid(), limit: z.coerce.number().int().min(1).max(100).default(50) }).strict();
const EnforcementQuery = z.object({
  tenant_id: z.string().uuid(), limit: z.coerce.number().int().min(1).max(100).default(50),
  agent_id: z.string().min(1).max(200).optional(),
  action_type: z.enum(['stop_job', 'stop_deployment', 'revoke_credentials', 'flag']).optional()
}).strict();
const PolicyToggleSchema = z.object({ tenant_id: z.string().uuid(), enabled: z.boolean(), confirm_activation: z.boolean().optional() }).strict();


async function requireSession(pool: Pool, request: FastifyRequest, reply: FastifyReply): Promise<OperatorSession | null> {
  const session = await resolveOperatorSession(pool, request);
  if (!session) {
    reply.code(401).send({ error: 'UNAUTHENTICATED', message: 'Please sign in again' });
    return null;
  }
  return session;
}

async function requireTenant(
  pool: Pool, request: FastifyRequest, reply: FastifyReply, tenantId: string, write = false
): Promise<OperatorSession | null> {
  const session = await requireSession(pool, request, reply);
  if (!session) return null;
  if (!(await authorizeTenant(pool, session, tenantId, write ? 'write' : 'read'))) {
    reply.code(403).send({ error: 'TENANT_ACCESS_DENIED', message: 'Your account is not authorized for this tenant' });
    return null;
  }
  if (write && !(await verifyCsrf(pool, request, session))) {
    reply.code(403).send({ error: 'CSRF_VALIDATION_FAILED' });
    return null;
  }
  return session;
}

async function requireAdminBootstrap(request: FastifyRequest, reply: FastifyReply): Promise<boolean> {
  if (await authenticateAdmin(request.headers.authorization)) return true;
  reply.code(401).send({ error: 'UNAUTHORIZED', message: 'A valid bootstrap admin bearer token is required' });
  return false;
}

function redactSensitive(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redactSensitive);
  if (value && typeof value === 'object') {
    const result: Record<string, unknown> = {};
    for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
      if (/(secret|token|password|private.?key|api.?key|authorization|mnemonic)/i.test(key)) result[key] = '[REDACTED]';
      else result[key] = redactSensitive(nested);
    }
    return result;
  }
  if (typeof value === 'string') return value
    .replace(/Bearer\s+\S+/gi, 'Bearer [REDACTED]')
    .replace(/(api[_-]?key|secret|token|password|authorization)\s*[:=]\s*[^,\s]+/gi, '$1=[REDACTED]');
  return value;
}

function maskCredentialReference(value: unknown): string {
  if (typeof value !== 'string' || value.length === 0) return 'reference';
  return value.length <= 10 ? `${value.slice(0, 3)}…` : `${value.slice(0, 6)}…${value.slice(-3)}`;
}

function operatorSummary(session: OperatorSession) {
  return { id: session.operatorId, email: session.email, memberships: session.memberships };
}

export async function registerOperatorUiRoutes(app: FastifyInstance, pool: Pool): Promise<void> {
  // Bootstrap: create a tenant-scoped operator using the existing admin key.
  // The global bootstrap key is not delivered to or stored in the browser.
  app.post('/v1/admin/operators', async (request, reply) => {
    if (!(await requireAdminBootstrap(request, reply))) return;
    const parsed = CreateOperatorSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: 'VALIDATION_ERROR', details: parsed.error.flatten() });
    const passwordHash = await hashOperatorPassword(parsed.data.password);
    const email = parsed.data.email.trim().toLowerCase();
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const tenant = await client.query('SELECT id FROM tenants WHERE id=$1', [parsed.data.tenant_id]);
      if (!tenant.rowCount) {
        await client.query('ROLLBACK');
        return reply.code(404).send({ error: 'TENANT_NOT_FOUND' });
      }
      const created = await client.query<{ id: string; email: string }>(
        `INSERT INTO operator_users(email,password_hash) VALUES($1,$2) RETURNING id,email`, [email, passwordHash]
      );
      const operator = created.rows[0]!;
      await client.query(
        `INSERT INTO operator_tenant_memberships(operator_id,tenant_id,role) VALUES($1,$2,$3)`,
        [operator.id, parsed.data.tenant_id, parsed.data.role]
      );
      await client.query(
        `INSERT INTO audit_events(tenant_id,entity_type,entity_id,event_type,payload)
         VALUES($1,'operator',$2,'operator.created',$3::jsonb)`,
        [parsed.data.tenant_id, operator.id, JSON.stringify({ email, role: parsed.data.role })]
      );
      await client.query('COMMIT');
      return reply.code(201).send({ operator: { id: operator.id, email: operator.email, tenant_id: parsed.data.tenant_id, role: parsed.data.role } });
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      const pgError = error as { code?: string };
      if (pgError.code === '23505') return reply.code(409).send({ error: 'OPERATOR_EMAIL_EXISTS' });
      throw error;
    } finally { client.release(); }
  });

  app.post('/v1/ui/session', { config: { rateLimit: { max: 5, timeWindow: '1 minute' } } }, async (request, reply) => {
    const parsed = LoginSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: 'INVALID_CREDENTIALS' });
    const email = parsed.data.email.trim().toLowerCase();
    const { rows } = await pool.query<{ id: string; email: string; password_hash: string }>(
      `SELECT id,email,password_hash FROM operator_users WHERE email=$1 AND status='ACTIVE'`, [email]
    );
    const operator = rows[0];
    // Keep the response indistinguishable for unknown user and bad password.
    const valid = operator
      ? await verifyOperatorPassword(parsed.data.password, operator.password_hash)
      : (await hashOperatorPassword('dummy password for timing equalization 2026'), false);
    if (!operator || !valid) return reply.code(401).send({ error: 'INVALID_CREDENTIALS', message: 'Email or password is incorrect' });
    await pool.query(`UPDATE operator_users SET last_login_at=NOW(),updated_at=NOW() WHERE id=$1`, [operator.id]);
    const created = await createOperatorSession(pool, operator.id);
    // The session cookie is HttpOnly; the separate CSRF cookie is same-origin readable.
    setOperatorCookies(reply, created.token, created.session.csrfToken, config.nodeEnv === 'production');
    return { operator: operatorSummary(created.session), csrf_token: created.session.csrfToken };
  });

  app.get('/v1/ui/session', async (request, reply) => {
    const session = await requireSession(pool, request, reply);
    if (!session) return;
    return { operator: operatorSummary(session), csrf_token: session.csrfToken };
  });

  app.delete('/v1/ui/session', async (request, reply) => {
    const session = await requireSession(pool, request, reply);
    if (!session) return;
    if (!(await verifyCsrf(pool, request, session))) return reply.code(403).send({ error: 'CSRF_VALIDATION_FAILED' });
    await revokeOperatorSession(pool, request);
    clearSessionCookie(reply, config.nodeEnv === 'production');
    return reply.code(204).send();
  });

  app.get('/v1/ui/tenants', async (request, reply) => {
    const session = await requireSession(pool, request, reply);
    if (!session) return;
    return { tenants: session.memberships };
  });

  app.get('/v1/ui/policies', async (request, reply) => {
    const query = TenantQuery.safeParse(request.query);
    if (!query.success) return reply.code(400).send({ error: 'VALIDATION_ERROR', details: query.error.flatten() });
    const session = await requireTenant(pool, request, reply, query.data.tenant_id);
    if (!session) return;
    const result = await pool.query(
      `SELECT p.id,p.name,p.agent_id,p.enabled,p.current_version,p.created_at,p.updated_at,
              jsonb_array_length(pv.definition->'rules') AS rule_count,
              COALESCE((SELECT jsonb_agg(jsonb_build_object('rule_id',rule.value->>'rule_id','type',rule.value->>'type','action',rule.value->>'action'))
                        FROM jsonb_array_elements(pv.definition->'rules') AS rule(value)),'[]'::jsonb) AS rules
       FROM policies p JOIN policy_versions pv ON pv.policy_id=p.id AND pv.version=p.current_version
       WHERE p.tenant_id=$1 ORDER BY p.updated_at DESC`, [query.data.tenant_id]
    );
    return { policies: result.rows, role: session.memberships.find(x => x.tenant_id === query.data.tenant_id)?.role, enforcement_mode: config.enforcementMode };
  });

  app.patch('/v1/ui/policies/:policyId', async (request, reply) => {
    const params = z.object({ policyId: z.string().uuid() }).safeParse(request.params);
    const body = PolicyToggleSchema.safeParse(request.body);
    if (!params.success || !body.success) return reply.code(400).send({ error: 'VALIDATION_ERROR', params: params.success ? undefined : params.error.flatten(), body: body.success ? undefined : body.error.flatten() });
    const session = await requireTenant(pool, request, reply, body.data.tenant_id, true);
    if (!session) return;
    if (body.data.enabled && config.enforcementMode === 'live' && body.data.confirm_activation !== true) {
      return reply.code(409).send({ error: 'LIVE_ACTIVATION_CONFIRMATION_REQUIRED', message: 'Explicit confirmation is required before enabling a policy while live enforcement is configured.' });
    }
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const updated = await client.query<{ id: string; name: string; enabled: boolean; agent_id: string }>(
        `UPDATE policies SET enabled=$3,updated_at=NOW()
         WHERE id=$1 AND tenant_id=$2 RETURNING id,name,enabled,agent_id`,
        [params.data.policyId, body.data.tenant_id, body.data.enabled]
      );
      const policy = updated.rows[0];
      if (!policy) {
        await client.query('ROLLBACK');
        return reply.code(404).send({ error: 'POLICY_NOT_FOUND' });
      }
      await client.query(
        `INSERT INTO audit_events(tenant_id,entity_type,entity_id,event_type,payload)
         VALUES($1,'policy',$2,'policy.enabled_state_changed',$3::jsonb)`,
        [body.data.tenant_id, policy.id, JSON.stringify({ enabled: policy.enabled, agent_id: policy.agent_id, changed_by: session.operatorId })]
      );
      await client.query('COMMIT');
      return { policy };
    } catch (error) { await client.query('ROLLBACK').catch(() => undefined); throw error; }
    finally { client.release(); }
  });

  app.get('/v1/ui/incidents', async (request, reply) => {
    const query = IncidentQuery.safeParse(request.query);
    if (!query.success) return reply.code(400).send({ error: 'VALIDATION_ERROR', details: query.error.flatten() });
    if (!(await requireTenant(pool, request, reply, query.data.tenant_id))) return;
    const result = await pool.query(
      `SELECT i.id,i.agent_id,i.rule_id,i.policy_version,i.state,i.summary,i.created_at,i.updated_at,
              i.resolution_reason,p.name AS policy_name,e.event_type,e.occurred_at,e.received_at,
              e.tool_name,e.transaction_network,e.transaction_asset_id,e.transaction_amount_atomic::text AS transaction_amount_atomic,
              a.id AS action_id,a.action_type,a.mode AS enforcement_mode,a.state AS action_state,a.provider_outcome,a.provider_tx,a.last_error
       FROM incidents i JOIN policies p ON p.id=i.policy_id
       LEFT JOIN events e ON e.id=i.triggering_event_id
       LEFT JOIN LATERAL (SELECT * FROM enforcement_actions x WHERE x.incident_id=i.id ORDER BY x.created_at DESC LIMIT 1) a ON TRUE
       WHERE i.tenant_id=$1 ORDER BY i.created_at DESC LIMIT $2`,
      [query.data.tenant_id, query.data.limit]
    );
    return { incidents: result.rows.map(row => ({ ...row, last_error: redactSensitive(row.last_error) })) };
  });

  app.get('/v1/ui/enforcement', async (request, reply) => {
    const query = EnforcementQuery.safeParse(request.query);
    if (!query.success) return reply.code(400).send({ error: 'VALIDATION_ERROR', details: query.error.flatten() });
    if (!(await requireTenant(pool, request, reply, query.data.tenant_id))) return;
    const result = await pool.query(
      `SELECT a.id,a.action_type,a.mode,a.state,a.provider_name,a.provider_job_address,
              a.provider_deployment_id,a.provider_outcome,a.provider_tx,a.provider_response,
              a.child_job_results,a.last_error,a.created_at,a.updated_at,a.confirmed_at,
              i.agent_id,i.rule_id,i.summary,
              COALESCE(att.attempts,'[]'::jsonb) AS attempts,
              COALESCE(dt.targets,'[]'::jsonb) AS child_job_targets,
              COALESCE(cr.results,'[]'::jsonb) AS credential_results
       FROM enforcement_actions a JOIN incidents i ON i.id=a.incident_id
       LEFT JOIN LATERAL (
         SELECT jsonb_agg(jsonb_build_object('attempt_number',ea.attempt_number,'phase',ea.phase,'outcome',ea.outcome,
           'provider_outcome',ea.provider_outcome,'provider_tx',ea.provider_tx,'provider_state',ea.provider_state,
           'error_code',ea.error_code,'error_message',ea.error_message,'started_at',ea.started_at,'finished_at',ea.finished_at)
           ORDER BY ea.started_at) AS attempts FROM enforcement_attempts ea WHERE ea.action_id=a.id
       ) att ON TRUE
       LEFT JOIN LATERAL (
         SELECT jsonb_agg(jsonb_build_object('deployment_id',t.deployment_id,'strategy',t.deployment_strategy,
           'child_job_address',t.child_job_address,'initial_state',t.initial_state,'final_state',t.final_state,'result',t.result)) AS targets
         FROM deployment_enforcement_targets t WHERE t.action_id=a.id
       ) dt ON TRUE
       LEFT JOIN LATERAL (
         SELECT jsonb_agg(jsonb_build_object('issuer',r.issuer,'credential_id',r.credential_id,'result',r.result,'evidence',r.evidence)) AS results
         FROM credential_revocation_results r WHERE r.action_id=a.id
       ) cr ON TRUE
       WHERE a.tenant_id=$1 AND ($2::text IS NULL OR i.agent_id=$2) AND ($3::text IS NULL OR a.action_type=$3)
       ORDER BY a.created_at DESC LIMIT $4`,
      [query.data.tenant_id, query.data.agent_id ?? null, query.data.action_type ?? null, query.data.limit]
    );
    return { enforcement: result.rows.map(row => ({ ...row, last_error: redactSensitive(row.last_error), provider_response: redactSensitive(row.provider_response), child_job_results: redactSensitive(row.child_job_results), attempts: redactSensitive(row.attempts), child_job_targets: redactSensitive(row.child_job_targets), credential_results: redactSensitive((row.credential_results || []).map((item: { credential_id?: unknown }) => ({ ...item, credential_id: maskCredentialReference(item.credential_id) }))) })) };
  });

  app.get('/v1/ui/workloads', async (request, reply) => {
    const query = TenantQuery.safeParse(request.query);
    if (!query.success) return reply.code(400).send({ error: 'VALIDATION_ERROR', details: query.error.flatten() });
    if (!(await requireTenant(pool, request, reply, query.data.tenant_id))) return;
    const result = await pool.query(
      `SELECT w.id,w.agent_id,w.nosana_job_address,w.nosana_deployment_id,w.deployment_strategy,w.enabled,w.created_at,w.updated_at,
              h.last_heartbeat_at,ms.state AS heartbeat_state,s.expected_interval_seconds,s.grace_period_seconds,s.response_action,s.automatic_enforcement_enabled,
              ev.last_event_at,
              COALESCE(creds.credentials,'[]'::jsonb) AS credential_references
       FROM workloads w
       LEFT JOIN workload_heartbeats h ON h.workload_id=w.id
       LEFT JOIN heartbeat_monitor_state ms ON ms.workload_id=w.id
       LEFT JOIN heartbeat_monitor_settings s ON s.workload_id=w.id
       LEFT JOIN LATERAL (SELECT MAX(received_at) AS last_event_at FROM events e WHERE e.tenant_id=w.tenant_id AND e.agent_id=w.agent_id) ev ON TRUE
       LEFT JOIN LATERAL (
         SELECT jsonb_agg(jsonb_build_object('issuer',c.issuer,'credential_id',c.credential_id,'status',c.status)) AS credentials
         FROM managed_delegated_credentials c WHERE c.tenant_id=w.tenant_id AND c.agent_id=w.agent_id
       ) creds ON TRUE
       WHERE w.tenant_id=$1 ORDER BY w.agent_id`, [query.data.tenant_id]
    );
    return { workloads: result.rows.map(row => ({ ...row, credential_references: (row.credential_references || []).map((credential: { credential_id?: string }) => ({ ...credential, credential_id: credential.credential_id ? `${credential.credential_id.slice(0, 6)}…` : 'reference' })) })) };
  });

  app.get('/v1/ui/health', async (request, reply) => {
    const query = TenantQuery.safeParse(request.query);
    if (!query.success) return reply.code(400).send({ error: 'VALIDATION_ERROR', details: query.error.flatten() });
    if (!(await requireTenant(pool, request, reply, query.data.tenant_id))) return;
    const [components, aggregate] = await Promise.all([
      pool.query(`SELECT component,last_success_at,details FROM service_health ORDER BY component`),
      pool.query(
        `SELECT COUNT(*)::int AS workload_count,
                MAX(e.received_at) AS last_event_at,
                MAX(h.last_heartbeat_at) AS last_heartbeat_at,
                COUNT(*) FILTER (WHERE ms.state='STALE')::int AS stale_workload_count
         FROM workloads w
         LEFT JOIN LATERAL (SELECT MAX(received_at) AS received_at FROM events e WHERE e.tenant_id=w.tenant_id AND e.agent_id=w.agent_id) e ON TRUE
         LEFT JOIN workload_heartbeats h ON h.workload_id=w.id
         LEFT JOIN heartbeat_monitor_state ms ON ms.workload_id=w.id
         WHERE w.tenant_id=$1`, [query.data.tenant_id]
      )
    ]);
    const voight = components.rows.find(x => x.component === 'voight_adapter');
    return {
      components: components.rows.map(row => ({ ...row, details: redactSensitive(row.details) })),
      workload_summary: aggregate.rows[0],
      enforcement_mode: config.enforcementMode,
      optional_voight: voight ? { status: 'reported', ...voight, details: redactSensitive(voight.details) } : { status: 'not_configured', note: 'Voight is optional; the direct ingestion path does not depend on it.' }
    };
  });

  // Static operator UI. The data APIs above remain session-authenticated and tenant-scoped.
  app.get('/operator', async (_request, reply) => {
    const html = await readFile(resolve(process.cwd(), 'public/operator.html'), 'utf8');
    return reply.type('text/html; charset=utf-8')
      .header('Cache-Control', 'no-store')
      .header('X-Content-Type-Options', 'nosniff')
      .header('Referrer-Policy', 'no-referrer')
      .header('X-Frame-Options', 'DENY')
      .header('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; frame-ancestors 'none'; form-action 'self'")
      .send(html);
  });
  app.get('/operator.js', async (_request, reply) => {
    const js = await readFile(resolve(process.cwd(), 'public/operator.js'), 'utf8');
    return reply.type('application/javascript; charset=utf-8').header('Cache-Control', 'no-store').header('X-Content-Type-Options', 'nosniff').send(js);
  });
  app.get('/operator.css', async (_request, reply) => {
    const css = await readFile(resolve(process.cwd(), 'public/operator.css'), 'utf8');
    return reply.type('text/css; charset=utf-8').header('Cache-Control', 'no-store').header('X-Content-Type-Options', 'nosniff').send(css);
  });
}
