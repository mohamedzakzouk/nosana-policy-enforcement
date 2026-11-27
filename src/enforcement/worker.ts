import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { decryptSecret } from '../security/encryption.js';
import { NosanaJobAdapter, isStoppedState } from '../nosana/sdk-adapter.js';
import { ProviderPermanentError } from '../nosana/types.js';

export type WorkerConfig = {
  pollMs: number;
  leaseSeconds: number;
  confirmTimeoutMs: number;
  confirmPollMs: number;
  maxAttempts: number;
  retryBaseMs: number;
  retryMaxMs: number;
};

export type ClaimedAction = {
  outbox_id: string;
  lock_token: string;
  tenant_id: string;
  action_id: string;
  action_type: string;
  idempotency_key: string;
  action_payload: Record<string, unknown>;
  attempts: number;
  job_address: string | null;
  encrypted_secret: string | null;
  key_version: string | null;
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const messageOf = (error: unknown) => {
  const raw = error instanceof Error ? error.message : String(error);
  return raw
    .replace(/Bearer\s+\S+/gi, 'Bearer [REDACTED]')
    .replace(/(api[_-]?key|authorization)\s*[:=]\s*[^,\s]+/gi, '$1=[REDACTED]');
};

export class EnforcementWorker {
  private stopped = false;

  constructor(
    private readonly pool: Pool,
    private readonly adapter: NosanaJobAdapter,
    private readonly config: WorkerConfig
  ) {}

  stop(): void { this.stopped = true; }

  async run(signal?: AbortSignal): Promise<void> {
    while (!this.stopped && !signal?.aborted) {
      const processed = await this.processOne().catch((error) => {
        console.error('Enforcement worker iteration failed:', messageOf(error));
        return false;
      });
      if (!processed) await sleep(this.config.pollMs);
    }
  }

  async processOne(): Promise<boolean> {
    const claimed = await this.claimOne();
    if (!claimed) return false;
    await this.execute(claimed);
    return true;
  }

  private async claimOne(): Promise<ClaimedAction | null> {
    const client = await this.pool.connect();
    const lockToken = randomUUID();
    try {
      await client.query('BEGIN');
      const result = await client.query<ClaimedAction>(
        `WITH candidate AS (
           SELECT o.id
           FROM enforcement_outbox o
           WHERE (
             (o.status = 'PENDING' AND o.available_at <= NOW())
             OR (o.status = 'PROCESSING' AND o.locked_at < NOW() - ($1 * INTERVAL '1 second'))
           )
           ORDER BY o.available_at, o.created_at
           FOR UPDATE SKIP LOCKED
           LIMIT 1
         )
         UPDATE enforcement_outbox o
         SET status = 'PROCESSING', locked_at = NOW(), lock_token = $2,
             attempts = attempts + 1, updated_at = NOW()
         FROM candidate c, enforcement_actions a
         LEFT JOIN workloads w ON w.id=(a.action_payload->>'workload_id')::uuid
         LEFT JOIN nosana_operator_credentials nc ON nc.tenant_id=a.tenant_id
         WHERE o.id=c.id AND a.id=o.action_id AND a.tenant_id=o.tenant_id
           AND (w.id IS NULL OR w.tenant_id=o.tenant_id)
           AND (nc.tenant_id IS NULL OR nc.tenant_id=o.tenant_id)
         RETURNING o.id AS outbox_id, o.lock_token, o.tenant_id, o.action_id,
           a.action_type, a.idempotency_key, a.action_payload, o.attempts,
           w.nosana_job_address AS job_address,
           nc.encrypted_secret, nc.encryption_key_version`,
        [this.config.leaseSeconds, lockToken]
      );
      await client.query('COMMIT');
      const row = result.rows[0] ?? null;
      return row ? { ...row, action_payload: row.action_payload } : null;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  private async execute(action: ClaimedAction): Promise<void> {
    const attempt = action.attempts;
    if (!action.encrypted_secret || !action.key_version) {
      await this.finishFailure(action, attempt, 'NOSANA_CREDENTIAL_MISSING', 'No encrypted Nosana API credential is registered for this tenant');
      return;
    }
    let apiKey: string;
    try { apiKey = decryptSecret(action.encrypted_secret, action.key_version); }
    catch (error) { await this.finishFailure(action, attempt, 'CREDENTIAL_DECRYPT_FAILED', messageOf(error)); return; }
    const jobAddress = action.job_address;

    if (action.action_type !== 'stop_job') {
      await this.finishFailure(action, attempt, 'UNSUPPORTED_ACTION', `Milestone 2 supports stop_job only; received ${action.action_type}`);
      return;
    }
    if (!jobAddress) {
      await this.finishFailure(action, attempt, 'JOB_MAPPING_MISSING', 'Workload has no registered Nosana job address');
      return;
    }

    try {
      const session = await this.adapter.openSession(apiKey);
      // Reconcile before dispatch. This handles a worker crash after provider success.
      const precheck = await session.getJob(jobAddress);
      if (isStoppedState(precheck.state)) {
        await this.recordAttempt(action, attempt, 'PRECHECK', 'SUCCEEDED', { provider_state: String(precheck.state), reason: 'already_stopped_before_dispatch' });
        await this.finishConfirmed(action, attempt, 'already_terminal', null, precheck.state, precheck.raw);
        return;
      }
      await this.recordAttempt(action, attempt, 'PRECHECK', 'SUCCEEDED', { provider_state: String(precheck.state) });

      const stop = await session.stopJob(jobAddress, action.idempotency_key);
      await this.pool.query(`UPDATE enforcement_actions SET state='DISPATCHED', provider_name='nosana', provider_job_address=$2, provider_outcome=$3, provider_tx=$4, updated_at=NOW() WHERE id=$1`, [action.action_id, jobAddress, stop.outcome, stop.transactionSignature]);
      await this.pool.query(`UPDATE incidents SET state='ENFORCING', updated_at=NOW() WHERE id=(SELECT incident_id FROM enforcement_actions WHERE id=$1)`, [action.action_id]);
      await this.recordAttempt(action, attempt, 'STOP_REQUEST', 'SUCCEEDED', {
        provider_outcome: stop.outcome,
        provider_tx: stop.transactionSignature,
        response: stop.raw
      });

      const deadline = Date.now() + this.config.confirmTimeoutMs;
      let latestState: string | number = precheck.state;
      while (Date.now() < deadline) {
        const snapshot = await session.getJob(jobAddress);
        latestState = snapshot.state;
        if (isStoppedState(snapshot.state)) {
          await this.finishConfirmed(action, attempt, stop.outcome, stop.transactionSignature, snapshot.state, snapshot.raw);
          return;
        }
        await sleep(this.config.confirmPollMs);
      }
      const timeoutMessage = `Job did not reach STOPPED before timeout; last state=${String(latestState)}`;
      if (attempt >= this.config.maxAttempts) {
        await this.finishUnknown(action, attempt, 'CONFIRMATION_TIMEOUT', timeoutMessage);
      } else {
        await this.scheduleRetry(action, attempt, 'CONFIRMATION_TIMEOUT', timeoutMessage);
      }
    } catch (error) {
      if (error instanceof ProviderPermanentError) {
        await this.finishFailure(action, attempt, error.code, error.message);
        return;
      }
      const errorCode = (error as { code?: string })?.code ?? 'PROVIDER_ERROR';
      if (attempt >= this.config.maxAttempts) {
        await this.finishUnknown(action, attempt, errorCode, messageOf(error));
      } else {
        await this.scheduleRetry(action, attempt, errorCode, messageOf(error));
      }
    }
  }

  private async recordAttempt(
    action: ClaimedAction,
    attemptNumber: number,
    phase: 'PRECHECK' | 'STOP_REQUEST' | 'RECONCILIATION',
    outcome: 'SUCCEEDED' | 'FAILED' | 'UNKNOWN' | 'SKIPPED',
    details: Record<string, unknown>
  ): Promise<void> {
    await this.pool.query(
      `INSERT INTO enforcement_attempts
       (tenant_id, action_id, attempt_number, phase, outcome, provider_outcome, provider_tx, provider_state, response, finished_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,NOW())
       ON CONFLICT (action_id, attempt_number, phase) DO NOTHING`,
      [action.tenant_id, action.action_id, attemptNumber, phase, outcome,
        details.provider_outcome ?? null, details.provider_tx ?? null,
        details.provider_state ?? null, JSON.stringify(details.response ?? details)]
    );
  }

  private async finishConfirmed(
    action: ClaimedAction,
    attempt: number,
    providerOutcome: string,
    tx: string | null,
    state: string | number,
    response: unknown
  ): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `UPDATE enforcement_actions
         SET state='CONFIRMED', provider_name='nosana', provider_job_address=$2,
             provider_outcome=$3, provider_tx=$4, provider_response=$5::jsonb,
             confirmed_at=NOW(), updated_at=NOW(), last_error=NULL
         WHERE id=$1`,
        [action.action_id, action.job_address, providerOutcome, tx, JSON.stringify({ state, response })]
      );
      await client.query(`UPDATE incidents SET state='CONTAINED', updated_at=NOW() WHERE id=(SELECT incident_id FROM enforcement_actions WHERE id=$1)`, [action.action_id]);
      await client.query(
        `INSERT INTO enforcement_attempts(tenant_id,action_id,attempt_number,phase,outcome,provider_state,response,finished_at)
         VALUES($1,$2,$3,'RECONCILIATION','SUCCEEDED',$4,$5::jsonb,NOW()) ON CONFLICT DO NOTHING`,
        [action.tenant_id, action.action_id, attempt, String(state), JSON.stringify({ provider_outcome: providerOutcome, tx })]
      );
      const outboxUpdate = await client.query(
        `UPDATE enforcement_outbox SET status='COMPLETED', lock_token=NULL, locked_at=NULL, updated_at=NOW()
         WHERE id=$1 AND lock_token=$2`, [action.outbox_id, action.lock_token]
      );
      if (outboxUpdate.rowCount !== 1) throw new Error('OUTBOX_LEASE_LOST: cannot finalize action without its lease');
      await client.query(
        `INSERT INTO audit_events(tenant_id,entity_type,entity_id,event_type,payload)
         VALUES($1,'enforcement_action',$2,'nosana.job_stop_confirmed',$3::jsonb)`,
        [action.tenant_id, action.action_id, JSON.stringify({ attempt, job_address: action.job_address, provider_outcome: providerOutcome, tx, observed_state: state })]
      );
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  private async finishFailure(action: ClaimedAction, attempt: number, code: string, message: string): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`UPDATE enforcement_actions SET state='FAILED', last_error=$2, updated_at=NOW() WHERE id=$1`, [action.action_id, `${code}: ${message}`]);
      await client.query(`UPDATE incidents SET state='FAILED', updated_at=NOW() WHERE id=(SELECT incident_id FROM enforcement_actions WHERE id=$1)`, [action.action_id]);
      const outboxUpdate = await client.query(`UPDATE enforcement_outbox SET status='DEAD', last_error=$2, lock_token=NULL, locked_at=NULL, updated_at=NOW() WHERE id=$1 AND lock_token=$3`, [action.outbox_id, `${code}: ${message}`, action.lock_token]);
      if (outboxUpdate.rowCount !== 1) throw new Error('OUTBOX_LEASE_LOST: cannot mark action failed without its lease');
      await client.query(
        `INSERT INTO enforcement_attempts(tenant_id,action_id,attempt_number,phase,outcome,error_code,error_message,finished_at)
         VALUES($1,$2,$3,'STOP_REQUEST','FAILED',$4,$5,NOW()) ON CONFLICT DO NOTHING`,
        [action.tenant_id, action.action_id, attempt, code, message]
      );
      await client.query(
        `INSERT INTO audit_events(tenant_id,entity_type,entity_id,event_type,payload)
         VALUES($1,'enforcement_action',$2,'nosana.job_stop_failed',$3::jsonb)`,
        [action.tenant_id, action.action_id, JSON.stringify({ attempt, code, message })]
      );
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally { client.release(); }
  }

  private async finishUnknown(action: ClaimedAction, attempt: number, code: string, message: string): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`UPDATE enforcement_actions SET state='UNKNOWN', last_error=$2, updated_at=NOW() WHERE id=$1`, [action.action_id, `${code}: ${message}`]);
      await client.query(`UPDATE incidents SET state='PARTIALLY_CONTAINED', updated_at=NOW() WHERE id=(SELECT incident_id FROM enforcement_actions WHERE id=$1)`, [action.action_id]);
      const outboxUpdate = await client.query(`UPDATE enforcement_outbox SET status='DEAD', last_error=$2, lock_token=NULL, locked_at=NULL, updated_at=NOW() WHERE id=$1 AND lock_token=$3`, [action.outbox_id, `${code}: ${message}`, action.lock_token]);
      if (outboxUpdate.rowCount !== 1) throw new Error('OUTBOX_LEASE_LOST: cannot mark action failed without its lease');
      await client.query(
        `INSERT INTO enforcement_attempts(tenant_id,action_id,attempt_number,phase,outcome,error_code,error_message,finished_at)
         VALUES($1,$2,$3,'RECONCILIATION','UNKNOWN',$4,$5,NOW()) ON CONFLICT DO NOTHING`,
        [action.tenant_id, action.action_id, attempt, code, message]
      );
      await client.query(
        `INSERT INTO audit_events(tenant_id,entity_type,entity_id,event_type,payload)
         VALUES($1,'enforcement_action',$2,'nosana.job_stop_unknown',$3::jsonb)`,
        [action.tenant_id, action.action_id, JSON.stringify({ attempt, code, message })]
      );
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally { client.release(); }
  }

  private async scheduleRetry(action: ClaimedAction, attempt: number, code: string, message: string): Promise<void> {
    const delay = Math.min(this.config.retryBaseMs * (2 ** Math.max(0, attempt - 1)), this.config.retryMaxMs);
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`UPDATE enforcement_actions SET state='UNKNOWN', last_error=$2, updated_at=NOW() WHERE id=$1`, [action.action_id, `${code}: ${message}`]);
      const outboxUpdate = await client.query(
        `UPDATE enforcement_outbox SET status='PENDING', available_at=NOW()+($2 * INTERVAL '1 millisecond'),
           lock_token=NULL, locked_at=NULL, last_error=$3, updated_at=NOW() WHERE id=$1 AND lock_token=$4`,
        [action.outbox_id, delay, `${code}: ${message}`, action.lock_token]
      );
      if (outboxUpdate.rowCount !== 1) throw new Error('OUTBOX_LEASE_LOST: cannot retry action without its lease');
      await client.query(
        `INSERT INTO enforcement_attempts(tenant_id,action_id,attempt_number,phase,outcome,error_code,error_message,finished_at)
         VALUES($1,$2,$3,'RECONCILIATION','UNKNOWN',$4,$5,NOW()) ON CONFLICT DO NOTHING`,
        [action.tenant_id, action.action_id, attempt, code, message]
      );
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally { client.release(); }
  }
}
