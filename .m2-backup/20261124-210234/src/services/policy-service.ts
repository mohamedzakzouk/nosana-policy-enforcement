import type { PoolClient } from 'pg';
import type { IngestEvent } from '../events/schema.js';
import { evaluateForbiddenTool, evaluateRateLimit, evaluateSpendThreshold, type RuleEvaluation } from '../policies/evaluator.js';
import { PolicyDefinitionSchema, type PolicyRule } from '../policies/schema.js';
import { getSpendAggregate } from './transaction-ledger.js';
import { randomUUID } from 'node:crypto';

async function countRateEvents(
  client: PoolClient,
  tenantId: string,
  agentId: string,
  event: IngestEvent,
  rule: Extract<PolicyRule, { type: 'rate_limit' }>
): Promise<number> {
  const { rows } = await client.query<{ count: string }>(
    `SELECT COUNT(*)::text AS count
     FROM events
     WHERE tenant_id = $1
       AND agent_id = $2
       AND event_type = $3
       AND received_at >= NOW() - ($4 * INTERVAL '1 second')
       AND ($5::text[] IS NULL OR tool_name = ANY($5::text[]))`,
    [tenantId, agentId, rule.event_type, rule.window_seconds, rule.tool_names ?? null]
  );
  return Number(rows[0]?.count ?? 0);
}

export async function evaluateAndRecordPolicies(
  client: PoolClient,
  params: {
    tenantId: string;
    workloadId: string;
    eventRowId: string;
    event: IngestEvent;
  }
): Promise<Array<{ policyId: string; rule: RuleEvaluation; incidentId?: string; actionId?: string }>> {
  const { tenantId, workloadId, eventRowId, event } = params;
  const { rows: policies } = await client.query<{
    id: string; name: string; current_version: number; definition: unknown
  }>(
    `SELECT p.id, p.name, p.current_version, pv.definition
     FROM policies p
     JOIN policy_versions pv ON pv.policy_id = p.id AND pv.version = p.current_version
     WHERE p.tenant_id = $1 AND p.agent_id = $2 AND p.enabled = TRUE`,
    [tenantId, event.agent_id]
  );

  const output: Array<{ policyId: string; rule: RuleEvaluation; incidentId?: string; actionId?: string }> = [];
  for (const policy of policies) {
    const definition = PolicyDefinitionSchema.parse(policy.definition);
    if (definition.version !== policy.current_version) {
      throw new Error(`POLICY_VERSION_MISMATCH: policy ${policy.id} points to DB version ${policy.current_version} but stores definition version ${definition.version}`);
    }
    for (const rule of definition.rules) {
      let evaluation: RuleEvaluation;
      if (rule.type === 'forbidden_tool') {
        evaluation = evaluateForbiddenTool(rule, event);
      } else if (rule.type === 'rate_limit') {
        const count = await countRateEvents(client, tenantId, event.agent_id, event, rule);
        evaluation = evaluateRateLimit(rule, event, count);
      } else {
        const aggregate = await getSpendAggregate(client, tenantId, event.agent_id, rule);
        evaluation = evaluateSpendThreshold(rule, event, aggregate);
      }

      await client.query(
        `INSERT INTO policy_decisions
           (tenant_id, event_row_id, policy_id, policy_version, rule_id, result, matched, evaluation)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)`,
        [tenantId, eventRowId, policy.id, policy.current_version, rule.rule_id,
          evaluation.result, evaluation.matched, JSON.stringify(evaluation.evidence)]
      );

      if (!evaluation.matched) {
        output.push({ policyId: policy.id, rule: evaluation });
        continue;
      }

      const summary = `Policy ${policy.name} matched rule ${rule.rule_id} for agent ${event.agent_id}`;
      const incident = await client.query<{ id: string }>(
        `INSERT INTO incidents
           (tenant_id, agent_id, workload_id, policy_id, policy_version, rule_id, triggering_event_id, state, summary)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'OPEN', $8)
         RETURNING id`,
        [tenantId, event.agent_id, workloadId, policy.id, policy.current_version, rule.rule_id, eventRowId, summary]
      );
      const incidentId = incident.rows[0]!.id;
      const action = await client.query<{ id: string; idempotency_key: string }>(
        `INSERT INTO enforcement_actions
           (tenant_id, incident_id, action_type, mode, state, idempotency_key, action_payload)
         VALUES ($1, $2, $3, 'dry_run', 'DRY_RUN_RECORDED', $4, $5::jsonb)
         RETURNING id, idempotency_key`,
        [tenantId, incidentId, evaluation.action, randomUUID(), JSON.stringify({
          mode: 'dry_run',
          reason: 'Milestone 1 does not dispatch live provider actions',
          workload_id: workloadId,
          rule_id: rule.rule_id
        })]
      );
      const actionId = action.rows[0]!.id;
      await client.query(
        `INSERT INTO audit_events (tenant_id, entity_type, entity_id, event_type, payload)
         VALUES ($1, 'incident', $2, 'policy.violation_recorded', $3::jsonb)`,
        [tenantId, incidentId, JSON.stringify({ policy_id: policy.id, policy_version: policy.current_version, rule_id: rule.rule_id, action_id: actionId, event_row_id: eventRowId })]
      );
      output.push({ policyId: policy.id, rule: evaluation, incidentId, actionId });
    }
  }
  return output;
}
