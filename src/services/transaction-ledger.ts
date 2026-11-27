import type { PoolClient } from 'pg';
import type { IngestEvent } from '../events/schema.js';

export async function applyTransactionLifecycle(
  client: PoolClient,
  tenantId: string,
  event: IngestEvent
): Promise<void> {
  const tx = event.transaction;
  if (!tx) return;

  const existing = await client.query<{
    network: string; asset_id: string; amount_atomic: string; status: 'pending' | 'confirmed' | 'failed'
  }>(
    `SELECT network, asset_id, amount_atomic::text, status
     FROM transactions
     WHERE tenant_id = $1 AND agent_id = $2 AND correlation_id = $3
     FOR UPDATE`, [tenantId, event.agent_id, tx.correlation_id]
  );

  const current = existing.rows[0];
  if (current) {
    if (current.network !== tx.network || current.asset_id !== tx.asset_id || current.amount_atomic !== tx.amount_atomic) {
      throw new Error('TRANSACTION_IDENTITY_CONFLICT: correlation_id was reused with different transaction facts');
    }
    if (current.status !== 'pending') return; // Terminal states cannot be downgraded or replaced.
  }

  await client.query(
    `INSERT INTO transactions (
       tenant_id, agent_id, correlation_id, network, asset_id,
       amount_atomic, status, signature, confirmed_at
     ) VALUES ($1, $2, $3, $4, $5, $6::numeric, $7, $8,
       CASE WHEN $7 = 'confirmed' THEN NOW() ELSE NULL END)
     ON CONFLICT (tenant_id, agent_id, correlation_id) DO UPDATE SET
       status = EXCLUDED.status,
       signature = COALESCE(EXCLUDED.signature, transactions.signature),
       confirmed_at = CASE WHEN EXCLUDED.status = 'confirmed' THEN NOW() ELSE NULL END,
       updated_at = NOW()
     WHERE transactions.status = 'pending'`,
    [tenantId, event.agent_id, tx.correlation_id, tx.network, tx.asset_id, tx.amount_atomic, tx.status, tx.signature ?? null]
  );
}

export async function getSpendAggregate(
  client: PoolClient,
  tenantId: string,
  agentId: string,
  rule: {
    network: string;
    asset_id: string;
    accounting_mode: 'settled_spend' | 'reserved_exposure';
    window_seconds: number;
    pending_ttl_seconds: number;
  }
): Promise<string> {
  const { rows } = await client.query<{ total: string }>(
    `SELECT COALESCE(SUM(amount_atomic), 0)::text AS total
     FROM transactions
     WHERE tenant_id = $1
       AND agent_id = $2
       AND network = $3
       AND asset_id = $4
       AND (
         (status = 'confirmed' AND confirmed_at >= NOW() - ($5 * INTERVAL '1 second'))
         OR
         (status = 'pending' AND $6 = 'reserved_exposure'
           AND first_seen_at >= NOW() - ($7 * INTERVAL '1 second'))
       )`,
    [tenantId, agentId, rule.network, rule.asset_id, rule.window_seconds, rule.accounting_mode, rule.pending_ttl_seconds]
  );
  return rows[0]?.total ?? '0';
}
