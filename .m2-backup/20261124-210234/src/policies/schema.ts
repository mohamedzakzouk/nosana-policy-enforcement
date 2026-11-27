import { z } from 'zod';

const ActionSchema = z.enum(['stop_job', 'stop_deployment', 'flag']);

const ForbiddenToolRuleSchema = z.object({
  type: z.literal('forbidden_tool'),
  rule_id: z.string().min(1).max(80),
  tools: z.array(z.string().min(1).max(120)).min(1).max(100),
  action: ActionSchema
}).strict();

const RateLimitRuleSchema = z.object({
  type: z.literal('rate_limit'),
  rule_id: z.string().min(1).max(80),
  event_type: z.string().min(1).max(100),
  tool_names: z.array(z.string().min(1).max(120)).max(100).optional(),
  window_seconds: z.number().int().min(1).max(86_400),
  max_events: z.number().int().min(0).max(1_000_000),
  action: ActionSchema
}).strict();

const SpendThresholdRuleSchema = z.object({
  type: z.literal('spend_threshold'),
  rule_id: z.string().min(1).max(80),
  network: z.string().min(1).max(80),
  asset_id: z.string().min(1).max(200),
  window_seconds: z.number().int().min(1).max(2_592_000),
  threshold_atomic: z.string().regex(/^[0-9]{1,78}$/),
  accounting_mode: z.enum(['settled_spend', 'reserved_exposure']),
  pending_ttl_seconds: z.number().int().min(60).max(604_800).default(900),
  action: ActionSchema
}).strict();

export const PolicyDefinitionSchema = z.object({
  api_version: z.literal('policy.nosana.example/v1'),
  version: z.number().int().min(1).max(1_000_000),
  rules: z.array(z.discriminatedUnion('type', [
    ForbiddenToolRuleSchema,
    RateLimitRuleSchema,
    SpendThresholdRuleSchema
  ])).min(1).max(100)
}).strict().superRefine((definition, ctx) => {
  const seen = new Set<string>();
  for (const [index, rule] of definition.rules.entries()) {
    if (seen.has(rule.rule_id)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['rules', index, 'rule_id'], message: 'rule_id must be unique within a policy' });
    }
    seen.add(rule.rule_id);
  }
});

export type PolicyDefinition = z.infer<typeof PolicyDefinitionSchema>;
export type PolicyRule = PolicyDefinition['rules'][number];
