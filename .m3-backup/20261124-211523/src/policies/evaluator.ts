import type { IngestEvent } from '../events/schema.js';
import type { PolicyRule } from './schema.js';

export type RuleEvaluation = {
  ruleId: string;
  result: 'MATCH' | 'NO_MATCH' | 'INSUFFICIENT_DATA';
  matched: boolean;
  action: 'stop_job' | 'stop_deployment' | 'flag';
  evidence: Record<string, unknown>;
};

export function evaluateForbiddenTool(rule: Extract<PolicyRule, { type: 'forbidden_tool' }>, event: IngestEvent): RuleEvaluation {
  if (event.event_type !== 'tool.invoked') {
    return { ruleId: rule.rule_id, result: 'NO_MATCH', matched: false, action: rule.action, evidence: { reason: 'event_type_not_applicable' } };
  }
  if (!event.tool_name) {
    return { ruleId: rule.rule_id, result: 'INSUFFICIENT_DATA', matched: false, action: rule.action, evidence: { reason: 'tool_name_missing' } };
  }
  const matched = rule.tools.includes(event.tool_name);
  return { ruleId: rule.rule_id, result: matched ? 'MATCH' : 'NO_MATCH', matched, action: rule.action, evidence: { tool_name: event.tool_name, prohibited_tools: rule.tools } };
}

export function evaluateRateLimit(
  rule: Extract<PolicyRule, { type: 'rate_limit' }>,
  event: IngestEvent,
  observedCount: number
): RuleEvaluation {
  if (event.event_type !== rule.event_type) {
    return { ruleId: rule.rule_id, result: 'NO_MATCH', matched: false, action: rule.action, evidence: { reason: 'event_type_not_applicable' } };
  }
  if (rule.tool_names && (!event.tool_name || !rule.tool_names.includes(event.tool_name))) {
    return { ruleId: rule.rule_id, result: 'NO_MATCH', matched: false, action: rule.action, evidence: { reason: 'tool_filter_not_matched', tool_name: event.tool_name ?? null } };
  }
  const matched = observedCount > rule.max_events;
  return {
    ruleId: rule.rule_id,
    result: matched ? 'MATCH' : 'NO_MATCH',
    matched,
    action: rule.action,
    evidence: { observed_count: observedCount, max_events: rule.max_events, window_seconds: rule.window_seconds }
  };
}

export function evaluateSpendThreshold(
  rule: Extract<PolicyRule, { type: 'spend_threshold' }>,
  event: IngestEvent,
  aggregateAtomic: string
): RuleEvaluation {
  if (!event.event_type.startsWith('transaction.')) {
    return { ruleId: rule.rule_id, result: 'NO_MATCH', matched: false, action: rule.action, evidence: { reason: 'event_type_not_applicable' } };
  }
  if (!event.transaction) {
    return { ruleId: rule.rule_id, result: 'INSUFFICIENT_DATA', matched: false, action: rule.action, evidence: { reason: 'transaction_data_missing' } };
  }
  if (event.transaction.network !== rule.network || event.transaction.asset_id !== rule.asset_id) {
    return { ruleId: rule.rule_id, result: 'NO_MATCH', matched: false, action: rule.action, evidence: { reason: 'asset_not_in_scope' } };
  }
  if (rule.accounting_mode === 'settled_spend' && event.transaction.status !== 'confirmed') {
    return { ruleId: rule.rule_id, result: 'NO_MATCH', matched: false, action: rule.action, evidence: { reason: 'settled_spend_requires_confirmation' } };
  }
  if (rule.accounting_mode === 'reserved_exposure' && event.transaction.status === 'failed') {
    return { ruleId: rule.rule_id, result: 'NO_MATCH', matched: false, action: rule.action, evidence: { reason: 'failed_transaction_releases_reservation' } };
  }
  const total = BigInt(aggregateAtomic);
  const threshold = BigInt(rule.threshold_atomic);
  const matched = total > threshold;
  return {
    ruleId: rule.rule_id,
    result: matched ? 'MATCH' : 'NO_MATCH',
    matched,
    action: rule.action,
    evidence: {
      aggregate_atomic: total.toString(),
      threshold_atomic: threshold.toString(),
      accounting_mode: rule.accounting_mode,
      network: rule.network,
      asset_id: rule.asset_id,
      window_seconds: rule.window_seconds
    }
  };
}
