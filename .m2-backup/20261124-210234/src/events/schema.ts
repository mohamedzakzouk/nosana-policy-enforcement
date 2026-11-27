import { z } from 'zod';

const TransactionSchema = z.object({
  correlation_id: z.string().min(1).max(200),
  network: z.string().min(1).max(80),
  asset_id: z.string().min(1).max(200),
  amount_atomic: z.string().regex(/^[0-9]{1,78}$/),
  status: z.enum(['pending', 'confirmed', 'failed']),
  signature: z.string().max(200).optional()
}).strict();

export const IngestEventSchema = z.object({
  schema_version: z.literal('1'),
  event_id: z.string().uuid(),
  event_type: z.enum([
    'tool.invoked',
    'transaction.pending',
    'transaction.confirmed',
    'transaction.failed',
    'agent.heartbeat',
    'agent.event'
  ]),
  occurred_at: z.string().datetime({ offset: true }),
  agent_id: z.string().min(1).max(200),
  tool_name: z.string().min(1).max(120).optional(),
  transaction: TransactionSchema.optional(),
  metadata: z.record(z.unknown()).optional()
}).strict().superRefine((event, ctx) => {
  if (event.event_type === 'tool.invoked' && !event.tool_name) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['tool_name'], message: 'tool_name is required for tool.invoked' });
  }
  if (event.event_type.startsWith('transaction.') && !event.transaction) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['transaction'], message: 'transaction is required for transaction events' });
  }
  if (event.transaction) {
    const expected = `transaction.${event.transaction.status}`;
    if (event.event_type !== expected) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['event_type'], message: `event_type must be ${expected} for this transaction status` });
    }
  }
  if (event.metadata && Buffer.byteLength(JSON.stringify(event.metadata), 'utf8') > 8_192) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['metadata'], message: 'metadata exceeds 8 KiB' });
  }
});

export type IngestEvent = z.infer<typeof IngestEventSchema>;
