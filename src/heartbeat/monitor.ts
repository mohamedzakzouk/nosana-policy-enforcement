import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import type { Config } from '../config.js';

const generateIdempotencyKey = (): string => randomUUID();

type WorkloadRow = {
  workload_id:string;tenant_id:string;agent_id:string;nosana_job_address:string|null;nosana_deployment_id:string|null;deployment_strategy:string;
  expected_interval_seconds:number;grace_period_seconds:number;response_action:'flag'|'stop_job'|'stop_deployment';automatic_enforcement_enabled:boolean;
  last_heartbeat_at:Date|null;last_event_row_id:string|null;state:'HEALTHY'|'STALE'|'WAITING_FOR_FIRST_HEARTBEAT';open_incident_id:string|null;
};
const sleep=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms));
export function isHeartbeatStale(lastHeartbeatAt:Date,expectedIntervalSeconds:number,gracePeriodSeconds:number,now=Date.now()):boolean{
 return now-lastHeartbeatAt.getTime()>(expectedIntervalSeconds+gracePeriodSeconds)*1000;
}

export class HeartbeatMonitor {
  private stopped=false;
  constructor(private readonly pool:Pool,private readonly config:Config){}
  stop(){this.stopped=true;}
  async run(signal?:AbortSignal):Promise<void>{
    while(!this.stopped&&!signal?.aborted){
      try{await this.tick();}catch(error){console.error('Heartbeat monitor tick failed:',error instanceof Error?error.message:String(error));}
      await sleep(this.config.m3.heartbeatScanMs);
    }
  }
  async tick():Promise<void>{
    // If the API process has not recently demonstrated DB connectivity, do not
    // interpret missing agent events as agent failures. A separate external
    // monitor is still required to detect total host/network outages.
    const apiHealth=await this.pool.query<{last_success_at:Date}>(`SELECT last_success_at FROM service_health WHERE component='api_process'`);
    const apiFresh=apiHealth.rows[0]&&Date.now()-new Date(apiHealth.rows[0].last_success_at).getTime()<=this.config.m3.apiHealthStaleMs;
    await this.pool.query(`INSERT INTO service_health(component,last_success_at,details) VALUES('heartbeat_monitor',NOW(),'{}'::jsonb) ON CONFLICT(component) DO UPDATE SET last_success_at=NOW()`);
    if(!apiFresh)return;

    const {rows}=await this.pool.query<WorkloadRow>(
      `SELECT w.id AS workload_id,w.tenant_id,w.agent_id,w.nosana_job_address,w.nosana_deployment_id,w.deployment_strategy,
       s.expected_interval_seconds,s.grace_period_seconds,s.response_action,s.automatic_enforcement_enabled,
       h.last_heartbeat_at,h.last_event_row_id,COALESCE(ms.state,'WAITING_FOR_FIRST_HEARTBEAT') AS state,ms.open_incident_id
       FROM heartbeat_monitor_settings s JOIN workloads w ON w.id=s.workload_id
       LEFT JOIN workload_heartbeats h ON h.workload_id=w.id
       LEFT JOIN heartbeat_monitor_state ms ON ms.workload_id=w.id
       WHERE s.enabled=TRUE AND w.enabled=TRUE`);
    for(const row of rows) await this.evaluateWorkload(row,apiFresh);
  }

  private async evaluateWorkload(row:WorkloadRow,apiFresh:boolean):Promise<void>{
    const client=await this.pool.connect();
    try{
      await client.query('BEGIN');
      await client.query(`SELECT pg_advisory_xact_lock(hashtextextended($1,0))`,[`heartbeat:${row.tenant_id}:${row.workload_id}`]);
      const {rows:currentRows}=await client.query<WorkloadRow>(
        `SELECT w.id AS workload_id,w.tenant_id,w.agent_id,w.nosana_job_address,w.nosana_deployment_id,w.deployment_strategy,
         s.expected_interval_seconds,s.grace_period_seconds,s.response_action,s.automatic_enforcement_enabled,
         h.last_heartbeat_at,h.last_event_row_id,COALESCE(ms.state,'WAITING_FOR_FIRST_HEARTBEAT') AS state,ms.open_incident_id
         FROM heartbeat_monitor_settings s JOIN workloads w ON w.id=s.workload_id
         LEFT JOIN workload_heartbeats h ON h.workload_id=w.id LEFT JOIN heartbeat_monitor_state ms ON ms.workload_id=w.id
         WHERE w.id=$1 AND s.enabled=TRUE AND w.enabled=TRUE`,[row.workload_id]);
      const current=currentRows[0];
      if(!current){await client.query('COMMIT');return;}
      if(!current.last_heartbeat_at||!current.last_event_row_id){
        await client.query(`INSERT INTO heartbeat_monitor_state(workload_id,tenant_id,state,last_checked_at) VALUES($1,$2,'WAITING_FOR_FIRST_HEARTBEAT',NOW()) ON CONFLICT(workload_id) DO UPDATE SET state='WAITING_FOR_FIRST_HEARTBEAT',last_checked_at=NOW(),updated_at=NOW()`,[current.workload_id,current.tenant_id]);
        await client.query('COMMIT');return;
      }
      const stale=isHeartbeatStale(new Date(current.last_heartbeat_at),current.expected_interval_seconds,current.grace_period_seconds);
      if(!stale){
        if(current.state==='STALE'){
          if(current.open_incident_id){
            await client.query(`UPDATE incidents SET state='RESOLVED',resolution_reason='Heartbeat resumed within the configured interval and grace period',resolved_at=NOW(),updated_at=NOW() WHERE id=$1 AND tenant_id=$2 AND state IN ('OPEN','ACKNOWLEDGED','ENFORCEMENT_PENDING','ENFORCING','PARTIALLY_CONTAINED')`,[current.open_incident_id,current.tenant_id]);
          }
          await client.query(`UPDATE heartbeat_monitor_state SET state='HEALTHY',open_incident_id=NULL,last_checked_at=NOW(),stale_since=NULL,updated_at=NOW() WHERE workload_id=$1`,[current.workload_id]);
          await client.query(`INSERT INTO audit_events(tenant_id,entity_type,entity_id,event_type,payload) VALUES($1,'workload',$2,'heartbeat.recovered',$3::jsonb)`,[current.tenant_id,current.workload_id,JSON.stringify({agent_id:current.agent_id,last_heartbeat_at:current.last_heartbeat_at,previous_incident_id:current.open_incident_id,resolution_reason:'Heartbeat resumed within the configured interval and grace period',api_health:'healthy'})]);
        }else{
          await client.query(`INSERT INTO heartbeat_monitor_state(workload_id,tenant_id,state,last_checked_at) VALUES($1,$2,'HEALTHY',NOW()) ON CONFLICT(workload_id) DO UPDATE SET state='HEALTHY',last_checked_at=NOW(),updated_at=NOW()`,[current.workload_id,current.tenant_id]);
        }
        await client.query('COMMIT');return;
      }
      if(current.state==='STALE'&&current.open_incident_id){
        await client.query(`UPDATE heartbeat_monitor_state SET last_checked_at=NOW(),updated_at=NOW() WHERE workload_id=$1`,[current.workload_id]);
        await client.query('COMMIT');return;
      }
      await this.createStaleIncident(client,current,apiFresh);
      await client.query('COMMIT');
    }catch(error){await client.query('ROLLBACK').catch(()=>undefined);throw error;}
    finally{client.release();}
  }

  private async createStaleIncident(client:import('pg').PoolClient,row:WorkloadRow,apiFresh:boolean):Promise<void>{
    const systemPolicy=await client.query<{id:string;current_version:number}>(
      `INSERT INTO policies(tenant_id,agent_id,name,enabled,current_version) VALUES($1,$2,'__system_heartbeat_monitor__',FALSE,1)
       ON CONFLICT(tenant_id,agent_id,name) DO UPDATE SET enabled=FALSE RETURNING id,current_version`,[row.tenant_id,row.agent_id]);
    const policy=systemPolicy.rows[0]!;
    await client.query(`INSERT INTO policy_versions(policy_id,version,definition) VALUES($1,$2,$3::jsonb) ON CONFLICT(policy_id,version) DO NOTHING`,[policy.id,policy.current_version,JSON.stringify({system_policy:'heartbeat_staleness',version:policy.current_version,rules:[]})]);
    const decision=await client.query<{id:string}>(`INSERT INTO policy_decisions(tenant_id,event_row_id,policy_id,policy_version,rule_id,result,matched,evaluation) VALUES($1,$2,$3,$4,'heartbeat-stale','MATCH',TRUE,$5::jsonb) RETURNING id`,[row.tenant_id,row.last_event_row_id,policy.id,policy.current_version,JSON.stringify({last_heartbeat_at:row.last_heartbeat_at,expected_interval_seconds:row.expected_interval_seconds,grace_period_seconds:row.grace_period_seconds,api_process_health:apiFresh?'healthy':'stale'})]);
    const staleAction=row.response_action;
    const liveJob=row.automatic_enforcement_enabled&&staleAction==='stop_job'&&this.config.enforcementMode==='live'&&this.config.m2.jobAuthorityConfirmed;
    const liveDeployment=row.automatic_enforcement_enabled&&staleAction==='stop_deployment'&&this.config.enforcementMode==='live'&&this.config.m3.deploymentEnabled;
    const live=liveJob||liveDeployment;
    const incident=await client.query<{id:string}>(`INSERT INTO incidents(tenant_id,agent_id,workload_id,policy_id,policy_version,rule_id,triggering_event_id,state,summary) VALUES($1,$2,$3,$4,$5,'heartbeat-stale',$6,$7,$8) RETURNING id`,[row.tenant_id,row.agent_id,row.workload_id,policy.id,policy.current_version,row.last_event_row_id,live?'ENFORCEMENT_PENDING':'OPEN',`Heartbeat stale for agent ${row.agent_id}`]);
    const incidentId=incident.rows[0]!.id;
    const action=await client.query<{id:string}>(
      `INSERT INTO enforcement_actions(tenant_id,incident_id,action_type,mode,state,idempotency_key,action_payload,provider_name,updated_at)
       VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8,NOW()) RETURNING id`,
      [row.tenant_id,incidentId,staleAction,live?'live':'dry_run',live?'PENDING':'DRY_RUN_RECORDED',generateIdempotencyKey(),JSON.stringify({workload_id:row.workload_id,agent_id:row.agent_id,reason:'heartbeat_stale',last_heartbeat_at:row.last_heartbeat_at,decision_id:decision.rows[0]!.id}),live?'nosana':null]);
    const actionId=action.rows[0]!.id;
    if(liveJob)await client.query(`INSERT INTO enforcement_outbox(tenant_id,action_id) VALUES($1,$2)`,[row.tenant_id,actionId]);
    if(liveDeployment)await client.query(`INSERT INTO deployment_enforcement_outbox(tenant_id,action_id) VALUES($1,$2)`,[row.tenant_id,actionId]);
    await client.query(`INSERT INTO heartbeat_monitor_state(workload_id,tenant_id,state,open_incident_id,last_checked_at,stale_since,updated_at) VALUES($1,$2,'STALE',$3,NOW(),NOW(),NOW()) ON CONFLICT(workload_id) DO UPDATE SET state='STALE',open_incident_id=$3,last_checked_at=NOW(),stale_since=COALESCE(heartbeat_monitor_state.stale_since,NOW()),updated_at=NOW()`,[row.workload_id,row.tenant_id,incidentId]);
    await client.query(`INSERT INTO audit_events(tenant_id,entity_type,entity_id,event_type,payload) VALUES($1,'incident',$2,'heartbeat.stale_detected',$3::jsonb)`,[row.tenant_id,incidentId,JSON.stringify({agent_id:row.agent_id,workload_id:row.workload_id,last_heartbeat_at:row.last_heartbeat_at,expected_interval_seconds:row.expected_interval_seconds,grace_period_seconds:row.grace_period_seconds,configured_action:row.response_action,automatic_enforcement_enabled:row.automatic_enforcement_enabled,executed_live:live,api_process_health:apiFresh?'healthy':'stale'})]);
  }
}
