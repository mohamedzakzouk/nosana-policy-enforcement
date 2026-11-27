import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { decryptSecret } from '../security/encryption.js';
import { NosanaDeploymentAdapter } from '../nosana/deployment-adapter.js';
import { evaluateDeploymentContainment, isChildJobTerminal, isDeploymentStopped, type DeploymentSnapshot } from '../nosana/deployment-types.js';
import { DeploymentProviderError } from '../nosana/deployment-types.js';

export type DeploymentWorkerConfig = {
  pollMs: number; leaseSeconds: number; confirmTimeoutMs: number; confirmPollMs: number;
  maxAttempts: number; retryBaseMs: number; retryMaxMs: number;
};

type ClaimedDeploymentAction = {
  outbox_id: string; lock_token: string; tenant_id: string; action_id: string;
  idempotency_key: string; action_payload: Record<string, unknown>; attempts: number;
  deployment_id: string | null; strategy: 'standalone'|'scheduled'|'infinite'|'unknown' | null;
  encrypted_secret: string | null; key_version: string | null;
};

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const safeMessage = (error: unknown) => (error instanceof Error ? error.message : String(error))
  .replace(/Bearer\s+\S+/gi, 'Bearer [REDACTED]')
  .replace(/(api[_-]?key|authorization)\s*[:=]\s*[^,\s]+/gi, '$1=[REDACTED]');

export class DeploymentEnforcementWorker {
  private stopped = false;
  constructor(private readonly pool: Pool, private readonly adapter: NosanaDeploymentAdapter, private readonly config: DeploymentWorkerConfig) {}
  stop(): void { this.stopped = true; }

  async run(signal?: AbortSignal): Promise<void> {
    while (!this.stopped && !signal?.aborted) {
      let didWork = false;
      try { didWork = await this.processOne(); }
      catch (error) { console.error('Deployment enforcement iteration failed:', safeMessage(error)); }
      if (!didWork) await sleep(this.config.pollMs);
    }
  }

  async processOne(): Promise<boolean> {
    const action = await this.claimOne();
    if (!action) return false;
    await this.execute(action);
    return true;
  }

  private async claimOne(): Promise<ClaimedDeploymentAction | null> {
    const client = await this.pool.connect();
    const lockToken = randomUUID();
    try {
      await client.query('BEGIN');
      const result = await client.query<ClaimedDeploymentAction>(
        `WITH candidate AS (
           SELECT o.id FROM deployment_enforcement_outbox o
           WHERE ((o.status='PENDING' AND o.available_at<=NOW())
             OR (o.status='PROCESSING' AND o.locked_at<NOW()-($1*INTERVAL '1 second')))
           ORDER BY o.available_at,o.created_at FOR UPDATE SKIP LOCKED LIMIT 1
         )
         UPDATE deployment_enforcement_outbox o
         SET status='PROCESSING',locked_at=NOW(),lock_token=$2,attempts=attempts+1,updated_at=NOW()
         FROM candidate c,enforcement_actions a
         LEFT JOIN workloads w ON w.id=(a.action_payload->>'workload_id')::uuid AND w.tenant_id=a.tenant_id
         LEFT JOIN nosana_operator_credentials nc ON nc.tenant_id=a.tenant_id
         WHERE o.id=c.id AND a.id=o.action_id AND a.tenant_id=o.tenant_id
         RETURNING o.id AS outbox_id,o.lock_token,o.tenant_id,o.action_id,o.attempts,
          a.idempotency_key,a.action_payload,w.nosana_deployment_id AS deployment_id,
          w.deployment_strategy AS strategy,nc.encrypted_secret,nc.encryption_key_version AS key_version`,
        [this.config.leaseSeconds, lockToken]
      );
      await client.query('COMMIT');
      return result.rows[0] ?? null;
    } catch (error) { await client.query('ROLLBACK').catch(()=>undefined); throw error; }
    finally { client.release(); }
  }

  private async execute(action: ClaimedDeploymentAction): Promise<void> {
    const attempt = action.attempts;
    if (!action.deployment_id) return this.fail(action, attempt, 'DEPLOYMENT_MAPPING_MISSING', 'Workload has no registered Nosana deployment ID');
    if (action.strategy === 'infinite') return this.fail(action, attempt, 'INFINITE_STRATEGY_UNSUPPORTED', 'INFINITE deployment strategy is excluded until provider availability and lifecycle behavior are validated (V-06)');
    if (!action.strategy || action.strategy === 'unknown') return this.fail(action, attempt, 'DEPLOYMENT_STRATEGY_UNKNOWN', 'Register a validated deployment strategy before automated deployment stop');
    if (!action.encrypted_secret || !action.key_version) return this.fail(action, attempt, 'NOSANA_CREDENTIAL_MISSING', 'No encrypted Nosana API credential is registered for this tenant');

    let apiKey: string;
    try { apiKey = decryptSecret(action.encrypted_secret, action.key_version); }
    catch (error) { return this.fail(action, attempt, 'CREDENTIAL_DECRYPT_FAILED', safeMessage(error)); }

    try {
      const session = await this.adapter.openSession(apiKey);
      const before = await this.adapter.getDeployment(session, action.deployment_id);
      if (before.strategy === 'infinite') return this.fail(action, attempt, 'INFINITE_STRATEGY_UNSUPPORTED', 'Provider reported INFINITE strategy; action not dispatched');
      if (before.strategy !== 'scheduled' && before.strategy !== 'standalone') return this.fail(action, attempt, 'DEPLOYMENT_STRATEGY_UNSUPPORTED', `Unsupported provider strategy: ${before.strategy}`);
      await this.storeChildTargets(action, before);
      await this.recordAttempt(action, attempt, 'PRECHECK', 'SUCCEEDED', { deployment_state: before.state, strategy: before.strategy, child_jobs: before.childJobs.map(j=>({address:j.address,state:j.state})) });

      if (!isDeploymentStopped(before.state)) {
        const response = await this.adapter.stopDeployment(session, action.deployment_id);
        await this.pool.query(
          `UPDATE enforcement_actions SET state='DISPATCHED',provider_name='nosana',provider_deployment_id=$2,
             provider_outcome=$3,provider_tx=$4,provider_response=$5::jsonb,updated_at=NOW() WHERE id=$1`,
          [action.action_id, action.deployment_id, response.outcome, response.tx, JSON.stringify(response.raw ?? response)]
        );
        await this.pool.query(`UPDATE incidents SET state='ENFORCING',updated_at=NOW() WHERE id=(SELECT incident_id FROM enforcement_actions WHERE id=$1)`, [action.action_id]);
        await this.recordAttempt(action, attempt, 'STOP_REQUEST', 'SUCCEEDED', { provider_outcome: response.outcome, provider_tx: response.tx, response: response.raw ?? null });
      }

      const deadline = Date.now() + this.config.confirmTimeoutMs;
      let finalSnapshot: DeploymentSnapshot = before;
      // Retain the initial children even if the provider's deployment response
      // stops listing them after STOPPING. Also add newly observed children.
      const trackedChildren = new Map(before.childJobs.map(child => [child.address, child]));
      let finalChildren = before.childJobs;
      while (Date.now() < deadline) {
        finalSnapshot = await this.adapter.getDeployment(session, action.deployment_id);
        for (const child of finalSnapshot.childJobs) trackedChildren.set(child.address, child);
        finalChildren = [];
        for (const child of trackedChildren.values()) {
          const state = await this.adapter.getJobState(session, child.address);
          finalChildren.push({ ...child, state });
        }
        const containment = evaluateDeploymentContainment(finalSnapshot.state, finalChildren.map(child => child.state));
        if (containment === 'CONFIRMED') {
          await this.updateChildTargets(action, finalSnapshot.id, finalSnapshot.strategy, finalChildren, 'STOPPED');
          await this.confirm(action, attempt, finalSnapshot, finalChildren);
          return;
        }
        await sleep(this.config.confirmPollMs);
      }
      await this.updateChildTargets(action, finalSnapshot.id, finalSnapshot.strategy, finalChildren, 'STILL_ACTIVE');
      const childrenActive = finalChildren.filter(child => !isChildJobTerminal(child.state));
      const containment = evaluateDeploymentContainment(finalSnapshot.state, finalChildren.map(child => child.state));
      if (containment === 'PARTIAL') {
        await this.partial(action, attempt, finalSnapshot, finalChildren,
          `Deployment state=${finalSnapshot.state}; ${childrenActive.length} child job(s) remain non-terminal after confirmation timeout`);
      } else if (attempt >= this.config.maxAttempts) {
        await this.unknown(action, attempt, 'DEPLOYMENT_CONFIRMATION_TIMEOUT', `Deployment did not reach STOPPED; last state=${finalSnapshot.state}`);
      } else {
        await this.retry(action, attempt, 'DEPLOYMENT_CONFIRMATION_TIMEOUT', `Deployment did not reach STOPPED; last state=${finalSnapshot.state}`);
      }
    } catch (error) {
      if (error instanceof DeploymentProviderError && !error.retryable) return this.fail(action, attempt, error.code, error.message);
      const code = error instanceof DeploymentProviderError ? error.code : 'DEPLOYMENT_PROVIDER_ERROR';
      const message = safeMessage(error);
      if (attempt >= this.config.maxAttempts) await this.unknown(action, attempt, code, message);
      else await this.retry(action, attempt, code, message);
    }
  }

  private async storeChildTargets(action: ClaimedDeploymentAction, snapshot: DeploymentSnapshot): Promise<void> {
    for (const child of snapshot.childJobs) {
      await this.pool.query(
        `INSERT INTO deployment_enforcement_targets(tenant_id,action_id,deployment_id,deployment_strategy,child_job_address,initial_state,result,evidence)
         VALUES($1,$2,$3,$4,$5,$6,'PENDING',$7::jsonb)
         ON CONFLICT(action_id,child_job_address) DO UPDATE SET
          initial_state=COALESCE(deployment_enforcement_targets.initial_state,EXCLUDED.initial_state),
          evidence=deployment_enforcement_targets.evidence || EXCLUDED.evidence,updated_at=NOW()`,
        [action.tenant_id,action.action_id,snapshot.id,snapshot.strategy,child.address,String(child.state),JSON.stringify({initial_snapshot: child.raw ?? null})]
      );
    }
  }

  private async updateChildTargets(action: ClaimedDeploymentAction, deploymentId:string, strategy:string, children: Array<{address:string;state:string|number;raw?:unknown}>, result: string): Promise<void> {
    for (const child of children) {
      const terminal = isChildJobTerminal(child.state);
      const childResult = terminal ? 'STOPPED' : (typeof child.state === 'string' && ['RUNNING','QUEUED','STARTING','STOPPING'].includes(child.state.toUpperCase()) ? 'STILL_ACTIVE' : 'UNKNOWN');
      await this.pool.query(
        `INSERT INTO deployment_enforcement_targets(tenant_id,action_id,deployment_id,deployment_strategy,child_job_address,final_state,result,evidence)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8::jsonb)
         ON CONFLICT(action_id,child_job_address) DO UPDATE SET final_state=EXCLUDED.final_state,result=EXCLUDED.result,
           evidence=deployment_enforcement_targets.evidence || EXCLUDED.evidence,updated_at=NOW()`,
        [action.tenant_id,action.action_id,deploymentId,strategy,child.address,String(child.state),terminal?'STOPPED':childResult==='STILL_ACTIVE'?result:childResult,JSON.stringify({observed_state:child.state,raw:child.raw??null})]
      );
    }
  }

  private async recordAttempt(action: ClaimedDeploymentAction, attempt: number, phase: 'PRECHECK'|'STOP_REQUEST'|'RECONCILIATION', outcome: 'SUCCEEDED'|'FAILED'|'UNKNOWN'|'SKIPPED', data: Record<string,unknown>): Promise<void> {
    await this.pool.query(
      `INSERT INTO enforcement_attempts(tenant_id,action_id,attempt_number,phase,outcome,provider_outcome,provider_tx,provider_state,response,finished_at)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,NOW()) ON CONFLICT(action_id,attempt_number,phase) DO NOTHING`,
      [action.tenant_id,action.action_id,attempt,phase,outcome,data.provider_outcome??null,data.provider_tx??null,data.deployment_state??null,JSON.stringify(data)]
    );
  }

  private async finalize(action: ClaimedDeploymentAction, state: 'CONFIRMED'|'PARTIAL'|'FAILED'|'UNKNOWN', incidentState: string, attempt: number, evidence: Record<string,unknown>, error?: string): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const snap = evidence.deployment as Record<string,unknown> | undefined;
      await client.query(
        `UPDATE enforcement_actions SET state=$2,provider_name='nosana',provider_deployment_id=$3,
         provider_deployment_state=$4,child_job_results=$5::jsonb,last_error=$6,
         confirmed_at=CASE WHEN $2='CONFIRMED' THEN NOW() ELSE confirmed_at END,updated_at=NOW() WHERE id=$1`,
        [action.action_id,state,action.deployment_id,snap?.state??null,JSON.stringify(evidence.children??[]),error??null]
      );
      await client.query(`UPDATE incidents SET state=$2,updated_at=NOW() WHERE id=(SELECT incident_id FROM enforcement_actions WHERE id=$1)`,[action.action_id,incidentState]);
      const tableStatus = state==='CONFIRMED'?'COMPLETED':'DEAD';
      const updated = await client.query(`UPDATE deployment_enforcement_outbox SET status=$2,lock_token=NULL,locked_at=NULL,last_error=$3,updated_at=NOW() WHERE id=$1 AND lock_token=$4`,[action.outbox_id,tableStatus,error??null,action.lock_token]);
      if (updated.rowCount!==1) throw new Error('DEPLOYMENT_OUTBOX_LEASE_LOST');
      await client.query(`INSERT INTO enforcement_attempts(tenant_id,action_id,attempt_number,phase,outcome,provider_state,response,error_message,finished_at)
        VALUES($1,$2,$3,'RECONCILIATION',$4,$5,$6::jsonb,$7,NOW()) ON CONFLICT(action_id,attempt_number,phase) DO NOTHING`,
        [action.tenant_id,action.action_id,attempt,state==='CONFIRMED'?'SUCCEEDED':state==='FAILED'?'FAILED':'UNKNOWN',snap?.state??null,JSON.stringify(evidence),error??null]);
      await client.query(`INSERT INTO audit_events(tenant_id,entity_type,entity_id,event_type,payload) VALUES($1,'enforcement_action',$2,$3,$4::jsonb)`,
        [action.tenant_id,action.action_id,`nosana.deployment_${state.toLowerCase()}`,JSON.stringify({attempt,deployment_id:action.deployment_id,...evidence,error:error??null})]);
      await client.query('COMMIT');
    } catch(error) { await client.query('ROLLBACK').catch(()=>undefined); throw error; }
    finally { client.release(); }
  }

  private async confirm(action: ClaimedDeploymentAction, attempt: number, snapshot: DeploymentSnapshot, children: Array<{address:string;state:string|number}>): Promise<void> {
    return this.finalize(action,'CONFIRMED','CONTAINED',attempt,{deployment:{id:snapshot.id,state:snapshot.state,strategy:snapshot.strategy},children});
  }
  private async partial(action: ClaimedDeploymentAction, attempt: number, snapshot: DeploymentSnapshot, children: Array<{address:string;state:string|number}>, message: string): Promise<void> {
    return this.finalize(action,'PARTIAL','PARTIALLY_CONTAINED',attempt,{deployment:{id:snapshot.id,state:snapshot.state,strategy:snapshot.strategy},children},message);
  }
  private async fail(action: ClaimedDeploymentAction, attempt: number, code: string, message: string): Promise<void> {
    return this.finalize(action,'FAILED','FAILED',attempt,{code},`${code}: ${message}`);
  }
  private async unknown(action: ClaimedDeploymentAction, attempt: number, code: string, message: string): Promise<void> {
    return this.finalize(action,'UNKNOWN','PARTIALLY_CONTAINED',attempt,{code},`${code}: ${message}`);
  }
  private async retry(action: ClaimedDeploymentAction, attempt: number, code: string, message: string): Promise<void> {
    const delay=Math.min(this.config.retryBaseMs*(2**Math.max(0,attempt-1)),this.config.retryMaxMs);
    const client=await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`UPDATE enforcement_actions SET state='UNKNOWN',last_error=$2,updated_at=NOW() WHERE id=$1`,[action.action_id,`${code}: ${message}`]);
      const updated=await client.query(`UPDATE deployment_enforcement_outbox SET status='PENDING',available_at=NOW()+($2*INTERVAL '1 millisecond'),lock_token=NULL,locked_at=NULL,last_error=$3,updated_at=NOW() WHERE id=$1 AND lock_token=$4`,[action.outbox_id,delay,`${code}: ${message}`,action.lock_token]);
      if(updated.rowCount!==1) throw new Error('DEPLOYMENT_OUTBOX_LEASE_LOST');
      await client.query(`INSERT INTO enforcement_attempts(tenant_id,action_id,attempt_number,phase,outcome,error_message,finished_at) VALUES($1,$2,$3,'RECONCILIATION','UNKNOWN',$4,NOW()) ON CONFLICT DO NOTHING`,[action.tenant_id,action.action_id,attempt,`${code}: ${message}`]);
      await client.query('COMMIT');
    } catch(error) { await client.query('ROLLBACK').catch(()=>undefined); throw error; }
    finally { client.release(); }
  }
}
