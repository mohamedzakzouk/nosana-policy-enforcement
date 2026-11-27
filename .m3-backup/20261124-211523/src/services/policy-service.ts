import type { PoolClient } from 'pg';
import { randomUUID } from 'node:crypto';
import { config } from '../config.js';
import type { IngestEvent } from '../events/schema.js';
import { evaluateForbiddenTool, evaluateRateLimit, evaluateSpendThreshold, type RuleEvaluation } from '../policies/evaluator.js';
import { PolicyDefinitionSchema, type PolicyRule } from '../policies/schema.js';
import { getSpendAggregate } from './transaction-ledger.js';

const generateIdempotencyKey = (): string => randomUUID();

async function countRateEvents(client: PoolClient, tenantId: string, agentId: string, rule: Extract<PolicyRule, { type: 'rate_limit' }>): Promise<number> {
  const { rows } = await client.query<{ count: string }>(
    `SELECT COUNT(*)::text AS count FROM events
     WHERE tenant_id=$1 AND agent_id=$2 AND event_type=$3
       AND received_at >= NOW() - ($4 * INTERVAL '1 second')
       AND ($5::text[] IS NULL OR tool_name = ANY($5::text[]))`,
    [tenantId, agentId, rule.event_type, rule.window_seconds, rule.tool_names ?? null]
  );
  return Number(rows[0]?.count ?? 0);
}

export async function evaluateAndRecordPolicies(client: PoolClient, params: {
  tenantId: string; workloadId: string; eventRowId: string; event: IngestEvent;
}): Promise<Array<{ policyId: string; rule: RuleEvaluation; incidentId?: string; actionId?: string }>> {
  const { tenantId, workloadId, eventRowId, event } = params;
  const { rows: policies } = await client.query<{ id: string; name: string; current_version: number; definition: unknown }>(
    `SELECT p.id,p.name,p.current_version,pv.definition
     FROM policies p JOIN policy_versions pv ON pv.policy_id=p.id AND pv.version=p.current_version
     WHERE p.tenant_id=$1 AND p.agent_id=$2 AND p.enabled=TRUE`, [tenantId, event.agent_id]
  );

  const output: Array<{ policyId: string; rule: RuleEvaluation; incidentId?: string; actionId?: string }> = [];
  for (const policy of policies) {
    const definition = PolicyDefinitionSchema.parse(policy.definition);
    if (definition.version !== policy.current_version) throw new Error(`POLICY_VERSION_MISMATCH: ${policy.id}`);

    for (const rule of definition.rules) {
      let evaluation: RuleEvaluation;
      if (rule.type === 'forbidden_tool') evaluation = evaluateForbiddenTool(rule, event);
      else if (rule.type === 'rate_limit') evaluation = evaluateRateLimit(rule, event, await countRateEvents(client, tenantId, event.agent_id, rule));
      else evaluation = evaluateSpendThreshold(rule, event, await getSpendAggregate(client, tenantId, event.agent_id, rule));

      await client.query(
        `INSERT INTO policy_decisions(tenant_id,event_row_id,policy_id,policy_version,rule_id,result,matched,evaluation)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8::jsonb)`,
        [tenantId, eventRowId, policy.id, policy.current_version, rule.rule_id, evaluation.result, evaluation.matched, JSON.stringify(evaluation.evidence)]
      );
      if (!evaluation.matched) { output.push({ policyId: policy.id, rule: evaluation }); continue; }

      const isLiveJobStop = config.enforcementMode === 'live' && evaluation.action === 'stop_job';
      const isUnsupportedLiveAction = config.enforcementMode === 'live' && evaluation.action === 'stop_deployment';
      const actionMode = isLiveJobStop ? 'live' : 'dry_run';
      const actionState = isLiveJobStop ? 'PENDING' : 'DRY_RUN_RECORDED';
      const incident = await client.query<{ id: string }>(
        `INSERT INTO incidents(tenant_id,agent_id,workload_id,policy_id,policy_version,rule_id,triggering_event_id,state,summary)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
        [tenantId, event.agent_id, workloadId, policy.id, policy.current_version, rule.rule_id, eventRowId,
          isLiveJobStop ? 'ENFORCEMENT_PENDING' : 'OPEN',
          `Policy ${policy.name} matched rule ${rule.rule_id} for agent ${event.agent_id}`]
      );
      const incidentId = incident.rows[0]!.id;
      const actionPayload = {
        workload_id: workloadId,
        agent_id: event.agent_id,
        rule_id: rule.rule_id,
        reason: isUnsupportedLiveAction ? 'Milestone 2 does not implement deployment stop; recorded without provider dispatch' :
          isLiveJobStop ? 'Policy matched; live job stop queued' : 'Dry-run action; no provider call made'
      };
      const action = await client.query<{ id: string }>(
        `INSERT INTO enforcement_actions(tenant_id,incident_id,action_type,mode,state,idempotency_key,action_payload,provider_name,updated_at)
         VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,CASE WHEN $4='live' THEN 'nosana' ELSE NULL END,NOW()) RETURNING id`,
        [tenantId, incidentId, evaluation.action, actionMode, actionState, generateIdempotencyKey(), JSON.stringify(actionPayload)]
      );
      const actionId = action.rows[0]!.id;
      if (isLiveJobStop) await client.query(`INSERT INTO enforcement_outbox(tenant_id,action_id) VALUES($1,$2)`, [tenantId, actionId]);
      await client.query(
        `INSERT INTO audit_events(tenant_id,entity_type,entity_id,event_type,payload)
         VALUES($1,'incident',$2,'policy.violation_recorded',$3::jsonb)`,
        [tenantId, incidentId, JSON.stringify({ policy_id: policy.id, policy_version: policy.current_version, rule_id: rule.rule_id, action_id: actionId, event_row_id: eventRowId, enforcement_mode: actionMode, note: isUnsupportedLiveAction ? 'unsupported_in_milestone_2' : null })]
      );
      output.push({ policyId: policy.id, rule: evaluation, incidentId, actionId });
    }
  }
  return output;
}
