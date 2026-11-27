import { describe, expect, it } from 'vitest';
import { evaluateForbiddenTool, evaluateRateLimit, evaluateSpendThreshold } from '../src/policies/evaluator.js';
import { PolicyDefinitionSchema } from '../src/policies/schema.js';
import { IngestEventSchema } from '../src/events/schema.js';

const baseEvent = {
  schema_version: '1' as const,
  event_id: '00000000-0000-4000-8000-000000000001',
  event_type: 'tool.invoked' as const,
  occurred_at: '2026-11-23T12:00:00.000Z',
  agent_id: 'agent-demo',
  tool_name: 'export_private_key'
};

describe('canonical event schema', () => {
  it('accepts a valid tool event', () => {
    expect(IngestEventSchema.safeParse(baseEvent).success).toBe(true);
  });

  it('rejects tenant identity supplied by the event producer', () => {
    expect(IngestEventSchema.safeParse({ ...baseEvent, tenant_id: 'forged-tenant' }).success).toBe(false);
  });

  it('requires a transaction object for transaction events', () => {
    expect(IngestEventSchema.safeParse({ ...baseEvent, event_type: 'transaction.confirmed', tool_name: undefined }).success).toBe(false);
  });
});

describe('policy evaluation', () => {
  it('matches a prohibited tool exactly', () => {
    const result = evaluateForbiddenTool({
      type: 'forbidden_tool', rule_id: 'no-export', tools: ['export_private_key'], action: 'stop_job'
    }, IngestEventSchema.parse(baseEvent));
    expect(result.result).toBe('MATCH');
    expect(result.matched).toBe(true);
  });

  it('does not match a different tool', () => {
    const result = evaluateForbiddenTool({
      type: 'forbidden_tool', rule_id: 'no-export', tools: ['export_private_key'], action: 'stop_job'
    }, IngestEventSchema.parse({ ...baseEvent, tool_name: 'search_web' }));
    expect(result.result).toBe('NO_MATCH');
  });

  it('matches a rate threshold only when count exceeds the maximum', () => {
    const rule = { type: 'rate_limit' as const, rule_id: 'rate', event_type: 'tool.invoked', window_seconds: 60, max_events: 10, action: 'stop_job' as const };
    expect(evaluateRateLimit(rule, IngestEventSchema.parse(baseEvent), 10).matched).toBe(false);
    expect(evaluateRateLimit(rule, IngestEventSchema.parse(baseEvent), 11).matched).toBe(true);
  });

  it('uses integer arithmetic for spend amounts', () => {
    const rule = {
      type: 'spend_threshold' as const,
      rule_id: 'spend',
      network: 'solana-mainnet',
      asset_id: 'asset-mint',
      window_seconds: 3600,
      threshold_atomic: '9007199254740993',
      accounting_mode: 'settled_spend' as const,
      pending_ttl_seconds: 900,
      action: 'stop_job' as const
    };
    const event = IngestEventSchema.parse({
      ...baseEvent,
      event_type: 'transaction.confirmed',
      tool_name: undefined,
      transaction: {
        correlation_id: 'tx-001', network: 'solana-mainnet', asset_id: 'asset-mint',
        amount_atomic: '1', status: 'confirmed'
      }
    });
    expect(evaluateSpendThreshold(rule, event, '9007199254740994').matched).toBe(true);
    expect(evaluateSpendThreshold(rule, event, '9007199254740992').matched).toBe(false);
    const pendingEvent = IngestEventSchema.parse({
      ...baseEvent, event_type: 'transaction.pending', tool_name: undefined,
      transaction: { correlation_id: 'tx-002', network: 'solana-mainnet', asset_id: 'asset-mint', amount_atomic: '99999999999999999', status: 'pending' }
    });
    expect(evaluateSpendThreshold(rule, pendingEvent, '9007199254740994').result).toBe('NO_MATCH');
  });
});

describe('policy schema', () => {
  it('rejects duplicated rule IDs', () => {
    const policy = {
      api_version: 'policy.nosana.example/v1', version: 1,
      rules: [
        { type: 'forbidden_tool', rule_id: 'same', tools: ['x'], action: 'stop_job' },
        { type: 'forbidden_tool', rule_id: 'same', tools: ['y'], action: 'stop_job' }
      ]
    };
    expect(PolicyDefinitionSchema.safeParse(policy).success).toBe(false);
  });
});
