import { randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import type { ProducerPrincipal } from '../auth/authenticate.js';
import type { IngestEvent } from '../events/schema.js';
import { applyTransactionLifecycle } from './transaction-ledger.js';
import { evaluateAndRecordPolicies } from './policy-service.js';

export type IngestionResult = {
  duplicate: boolean;
  event_row_id?: string;
  decisions?: Array<{
    policy_id: string;
    rule_id: string;
    result: string;
    matched: boolean;
    incident_id?: string;
    action_id?: string;
  }>;
};

export async function ingestEvent(
  pool: Pool,
  producer: ProducerPrincipal,
  event: IngestEvent
): Promise<IngestionResult> {
  if (producer.agent_id !== event.agent_id) {
    const error = new Error('Producer credential is not authorized for this agent_id');
    Object.assign(error, { statusCode: 403, code: 'PRODUCER_AGENT_MISMATCH' });
    throw error;
  }

  const client: PoolClient = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`,
      [`${producer.tenant_id}:${event.agent_id}`]
    );

    const workloadResult = await client.query<{
      id: string;
      nosana_job_address: string | null;
      nosana_deployment_id: string | null;
    }>(
      `SELECT id, nosana_job_address, nosana_deployment_id
       FROM workloads
       WHERE tenant_id = $1 AND agent_id = $2 AND enabled = TRUE`,
      [producer.tenant_id, event.agent_id]
    );
    const workload = workloadResult.rows[0];
    if (!workload) {
      const error = new Error('No enabled workload registration exists for this tenant/agent');
      Object.assign(error, { statusCode: 409, code: 'WORKLOAD_NOT_REGISTERED' });
      throw error;
    }

    const tx = event.transaction;
    const insert = await client.query<{ id: string }>(
      `INSERT INTO events (
        tenant_id, producer_id, event_id, schema_version, event_type,
        occurred_at, agent_id, workload_id, nosana_job_address, nosana_deployment_id,
        tool_name, transaction_correlation_id, transaction_network,
        transaction_asset_id, transaction_amount_atomic, transaction_status,
        transaction_signature, raw_payload
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7, $8, $9, $10,
        $11, $12, $13, $14, $15::numeric, $16, $17, $18::jsonb
      )
      ON CONFLICT (tenant_id, producer_id, event_id) DO NOTHING
      RETURNING id`,
      [
        producer.tenant_id,
        producer.id,
        event.event_id,
        event.schema_version,
        event.event_type,
        event.occurred_at,
        event.agent_id,
        workload.id,
        workload.nosana_job_address,
        workload.nosana_deployment_id,
        event.tool_name ?? null,
        tx?.correlation_id ?? null,
        tx?.network ?? null,
        tx?.asset_id ?? null,
        tx?.amount_atomic ?? null,
        tx?.status ?? null,
        tx?.signature ?? null,
        JSON.stringify(event)
      ]
    );

    if (insert.rowCount === 0) {
      const existingEvent = await client.query<{ same_payload: boolean }>(
        `SELECT raw_payload = $4::jsonb AS same_payload
         FROM events
         WHERE tenant_id = $1 AND producer_id = $2 AND event_id = $3`,
        [producer.tenant_id, producer.id, event.event_id, JSON.stringify(event)]
      );
      if (!existingEvent.rows[0]?.same_payload) {
        const error = new Error('event_id was reused with a different payload');
        Object.assign(error, { statusCode: 409, code: 'EVENT_ID_REUSE' });
        throw error;
      }
      await client.query('COMMIT');
      return { duplicate: true };
    }

    const eventRowId = insert.rows[0]!.id;
    await applyTransactionLifecycle(client, producer.tenant_id, event);

    await client.query(
      `INSERT INTO audit_events (tenant_id, entity_type, entity_id, event_type, payload)
       VALUES ($1, 'event', $2, 'event.accepted', $3::jsonb)`,
      [producer.tenant_id, eventRowId, JSON.stringify({
        producer_id: producer.id,
        event_id: event.event_id,
        event_type: event.event_type,
        agent_id: event.agent_id,
        received_at: new Date().toISOString()
      })]
    );

    const evaluations = await evaluateAndRecordPolicies(client, {
      tenantId: producer.tenant_id,
      workloadId: workload.id,
      eventRowId,
      event
    });

    await client.query('COMMIT');
    return {
      duplicate: false,
      event_row_id: eventRowId,
      decisions: evaluations.map((item) => ({
        policy_id: item.policyId,
        rule_id: item.rule.ruleId,
        result: item.rule.result,
        matched: item.rule.matched,
        ...(item.incidentId ? { incident_id: item.incidentId } : {}),
        ...(item.actionId ? { action_id: item.actionId } : {})
      }))
    };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

export function newInternalEventId(): string {
  return randomUUID();
}
