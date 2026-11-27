import type { FastifyInstance,FastifyRequest,FastifyReply } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { authenticateAdmin } from '../auth/authenticate.js';

async function requireAdmin(request:FastifyRequest,reply:FastifyReply):Promise<boolean>{
 if(await authenticateAdmin(request.headers.authorization))return true;
 reply.code(401).send({error:'UNAUTHORIZED'});return false;
}
const HeartbeatSettingsSchema=z.object({
 tenant_id:z.string().uuid(),
 expected_interval_seconds:z.number().int().min(5).max(86400),
 grace_period_seconds:z.number().int().min(5).max(604800),
 response_action:z.enum(['flag','stop_job','stop_deployment']).default('flag'),
 automatic_enforcement_enabled:z.boolean().default(false),
 enabled:z.boolean().default(true)
}).strict();
const ManagedCredentialSchema=z.object({
 issuer:z.string().min(2).max(120),
 credential_id:z.string().min(1).max(240),
 metadata:z.record(z.string(),z.unknown()).default({})
}).strict().superRefine((v,ctx)=>{
 if(Buffer.byteLength(JSON.stringify(v.metadata),'utf8')>4096)ctx.addIssue({code:'custom',path:['metadata'],message:'metadata exceeds 4 KiB'});
 const forbidden=/(private.?key|seed.?phrase|mnemonic|secret|password|api.?key|access.?token)/i;
 const visit=(value:unknown,path:string[])=>{if(!value||typeof value!=='object')return;for(const [key,nested] of Object.entries(value as Record<string,unknown>)){if(forbidden.test(key))ctx.addIssue({code:'custom',path:['metadata',...path,key],message:'Metadata must not contain secrets, private keys, seed phrases, or tokens'});else visit(nested,[...path,key]);}};
 visit(v.metadata,[]);
});

export async function registerM3AdminRoutes(app:FastifyInstance,pool:Pool):Promise<void>{
 app.put('/v1/admin/workloads/:workloadId/heartbeat-monitor',async(request,reply)=>{
  if(!(await requireAdmin(request,reply)))return;
  const params=z.object({workloadId:z.string().uuid()}).safeParse(request.params);
  const body=HeartbeatSettingsSchema.safeParse(request.body);
  if(!params.success||!body.success)return reply.code(400).send({error:'VALIDATION_ERROR',params:params.success?undefined:params.error.flatten(),body:body.success?undefined:body.error.flatten()});
  const workload=await pool.query<{id:string;nosana_job_address:string|null;nosana_deployment_id:string|null;deployment_strategy:string}>(
   `SELECT id,nosana_job_address,nosana_deployment_id,deployment_strategy FROM workloads WHERE id=$1 AND tenant_id=$2 AND enabled=TRUE`,[params.data.workloadId,body.data.tenant_id]);
  const row=workload.rows[0];if(!row)return reply.code(404).send({error:'WORKLOAD_NOT_FOUND'});
  if(body.data.response_action==='stop_job'&&!row.nosana_job_address)return reply.code(400).send({error:'JOB_MAPPING_REQUIRED'});
  if(body.data.response_action==='stop_job'&&['scheduled','infinite'].includes(row.deployment_strategy))return reply.code(400).send({error:'JOB_STOP_MAY_BE_RECREATED',message:'This workload uses a repeating deployment strategy. Use deployment-level stop after its strategy has passed validation.'});
  if(body.data.response_action==='stop_deployment'&&!row.nosana_deployment_id)return reply.code(400).send({error:'DEPLOYMENT_MAPPING_REQUIRED'});
  if(body.data.response_action==='stop_deployment'&&row.deployment_strategy==='infinite')return reply.code(400).send({error:'INFINITE_STRATEGY_NOT_SUPPORTED'});
  await pool.query(
   `INSERT INTO heartbeat_monitor_settings(workload_id,tenant_id,expected_interval_seconds,grace_period_seconds,response_action,automatic_enforcement_enabled,enabled)
    VALUES($1,$2,$3,$4,$5,$6,$7)
    ON CONFLICT(workload_id) DO UPDATE SET expected_interval_seconds=EXCLUDED.expected_interval_seconds,grace_period_seconds=EXCLUDED.grace_period_seconds,response_action=EXCLUDED.response_action,automatic_enforcement_enabled=EXCLUDED.automatic_enforcement_enabled,enabled=EXCLUDED.enabled,updated_at=NOW()`,
   [row.id,body.data.tenant_id,body.data.expected_interval_seconds,body.data.grace_period_seconds,body.data.response_action,body.data.automatic_enforcement_enabled,body.data.enabled]);
  await pool.query(`INSERT INTO heartbeat_monitor_state(workload_id,tenant_id,state) VALUES($1,$2,'WAITING_FOR_FIRST_HEARTBEAT') ON CONFLICT(workload_id) DO NOTHING`,[row.id,body.data.tenant_id]);
  await pool.query(`INSERT INTO audit_events(tenant_id,entity_type,entity_id,event_type,payload) VALUES($1,'workload',$2,'heartbeat.monitor_configured',$3::jsonb)`,[body.data.tenant_id,row.id,JSON.stringify({...body.data,workload_id:row.id})]);
  return reply.code(200).send({status:'configured',workload_id:row.id,note:'Staleness monitoring begins after the first accepted agent.heartbeat event.'});
 });

 app.get('/v1/admin/workloads/heartbeat-monitors',async(request,reply)=>{
  if(!(await requireAdmin(request,reply)))return;
  const query=z.object({tenant_id:z.string().uuid()}).safeParse(request.query);
  if(!query.success)return reply.code(400).send({error:'VALIDATION_ERROR',details:query.error.flatten()});
  const result=await pool.query(
   `SELECT s.*,w.agent_id,w.nosana_job_address,w.nosana_deployment_id,h.last_heartbeat_at,ms.state,ms.stale_since,ms.open_incident_id
    FROM heartbeat_monitor_settings s JOIN workloads w ON w.id=s.workload_id
    LEFT JOIN workload_heartbeats h ON h.workload_id=w.id LEFT JOIN heartbeat_monitor_state ms ON ms.workload_id=w.id
    WHERE s.tenant_id=$1 ORDER BY w.agent_id`,[query.data.tenant_id]);
  return {monitors:result.rows};
 });

 app.post('/v1/admin/tenants/:tenantId/agents/:agentId/managed-credentials',async(request,reply)=>{
  if(!(await requireAdmin(request,reply)))return;
  const params=z.object({tenantId:z.string().uuid(),agentId:z.string().min(1).max(200)}).safeParse(request.params);
  const body=ManagedCredentialSchema.safeParse(request.body);
  if(!params.success||!body.success)return reply.code(400).send({error:'VALIDATION_ERROR',params:params.success?undefined:params.error.flatten(),body:body.success?undefined:body.error.flatten()});
  const {rows:agents}=await pool.query(`SELECT 1 FROM workloads WHERE tenant_id=$1 AND agent_id=$2 LIMIT 1`,[params.data.tenantId,params.data.agentId]);
  if(!agents.length)return reply.code(404).send({error:'AGENT_WORKLOAD_NOT_FOUND'});
  const result=await pool.query(
   `INSERT INTO managed_delegated_credentials(tenant_id,agent_id,issuer,credential_id,metadata)
    VALUES($1,$2,$3,$4,$5::jsonb)
    ON CONFLICT(tenant_id,issuer,credential_id) DO UPDATE SET agent_id=EXCLUDED.agent_id,metadata=EXCLUDED.metadata,updated_at=NOW()
    RETURNING id,tenant_id,agent_id,issuer,credential_id,status,metadata,registered_at`,
   [params.data.tenantId,params.data.agentId,body.data.issuer,body.data.credential_id,JSON.stringify(body.data.metadata)]);
  await pool.query(`INSERT INTO audit_events(tenant_id,entity_type,entity_id,event_type,payload) VALUES($1,'managed_credential',$2,'credential.reference_registered',$3::jsonb)`,[params.data.tenantId,result.rows[0]!.id,JSON.stringify({agent_id:params.data.agentId,issuer:body.data.issuer,credential_id:body.data.credential_id})]);
  return reply.code(201).send({managed_credential:result.rows[0],note:'Only an opaque issuer credential reference is stored; do not submit raw private keys or signing secrets.'});
 });

 app.get('/v1/admin/tenants/:tenantId/agents/:agentId/managed-credentials',async(request,reply)=>{
  if(!(await requireAdmin(request,reply)))return;
  const params=z.object({tenantId:z.string().uuid(),agentId:z.string().min(1).max(200)}).safeParse(request.params);
  if(!params.success)return reply.code(400).send({error:'VALIDATION_ERROR',details:params.error.flatten()});
  const result=await pool.query(`SELECT id,agent_id,issuer,credential_id,status,metadata,registered_at,revoked_at FROM managed_delegated_credentials WHERE tenant_id=$1 AND agent_id=$2 ORDER BY registered_at`,[params.data.tenantId,params.data.agentId]);
  return {credentials:result.rows};
 });

 app.get('/v1/admin/heartbeat-health',async(request,reply)=>{
  if(!(await requireAdmin(request,reply)))return;
  const result=await pool.query(`SELECT component,last_success_at,details FROM service_health ORDER BY component`);
  return {health:result.rows};
 });
}
