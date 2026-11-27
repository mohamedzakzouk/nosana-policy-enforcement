import { randomUUID } from 'node:crypto';

export type AgentEventType =
  | 'tool.invoked'
  | 'transaction.pending'
  | 'transaction.confirmed'
  | 'transaction.failed'
  | 'agent.heartbeat'
  | 'agent.event';

export type TransactionEvent = {
  correlation_id: string;
  network: string;
  asset_id: string;
  amount_atomic: string;
  status: 'pending' | 'confirmed' | 'failed';
  signature?: string;
};

export type AgentEvent = {
  schema_version: '1';
  event_id: string;
  event_type: AgentEventType;
  occurred_at: string;
  agent_id: string;
  tool_name?: string;
  transaction?: TransactionEvent;
  metadata?: Record<string, unknown>;
};

export type AgentClientOptions = {
  ingestionUrl: string;
  producerToken: string;
  agentId: string;
  maxRetries?: number;
  retryDelayMs?: number;
  timeoutMs?: number;
  fetcher?: typeof fetch;
  onRetry?: (attempt: number, statusOrError: string) => void;
};

export type EmitResult = {
  httpStatus: number;
  duplicate: boolean;
  response: unknown;
  eventId: string;
};

export class PolicyAgentClient {
  private readonly fetcher: typeof fetch;
  private readonly maxRetries: number;
  private readonly retryDelayMs: number;
  private readonly timeoutMs: number;
  private heartbeatSequence = 0;

  constructor(private readonly options: AgentClientOptions) {
    assertSecureIngestionUrl(options.ingestionUrl);
    if (!options.producerToken || options.producerToken.length < 32) throw new Error('A producer token is required');
    if (!options.agentId || options.agentId.length > 200) throw new Error('A valid agentId is required');
    this.fetcher = options.fetcher ?? fetch;
    this.maxRetries = options.maxRetries ?? 2;
    this.retryDelayMs = options.retryDelayMs ?? 500;
    this.timeoutMs = options.timeoutMs ?? 10_000;
    if (!Number.isInteger(this.maxRetries) || this.maxRetries < 0 || this.maxRetries > 5) throw new Error('maxRetries must be from 0 to 5');
  }

  createEvent(
    eventType: AgentEventType,
    fields: Omit<AgentEvent, 'schema_version' | 'event_id' | 'event_type' | 'occurred_at' | 'agent_id'> & { occurred_at?: string; event_id?: string } = {}
  ): AgentEvent {
    const { event_id, occurred_at, ...rest } = fields;
    const event: AgentEvent = {
      schema_version: '1',
      event_id: event_id ?? randomUUID(),
      event_type: eventType,
      occurred_at: occurred_at ?? new Date().toISOString(),
      agent_id: this.options.agentId,
      ...rest
    };
    validateEvent(event);
    return event;
  }

  createToolInvocation(toolName: string, metadata?: Record<string, unknown>): AgentEvent {
    return this.createEvent('tool.invoked', { tool_name: toolName, ...(metadata ? { metadata } : {}) });
  }

  createTransactionEvent(transaction: TransactionEvent): AgentEvent {
    return this.createEvent(`transaction.${transaction.status}`, { transaction });
  }

  createHeartbeat(metadata: Record<string, unknown> = {}): AgentEvent {
    return this.createEvent('agent.heartbeat', {
      metadata: { ...metadata, sequence: ++this.heartbeatSequence, component: metadata.component ?? 'nosana-policy-agent-sdk' }
    });
  }

  async emit(event: AgentEvent): Promise<EmitResult> {
    validateEvent(event);
    if (event.agent_id !== this.options.agentId) throw new Error('Event agent_id does not match this producer credential binding');
    // Serialize once. Retries reuse the exact payload and event_id.
    const body = JSON.stringify(event);
    let lastError = 'unknown_error';
    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      try {
        const response = await this.fetcher(this.options.ingestionUrl, {
          method: 'POST',
          headers: {
            authorization: `Bearer ${this.options.producerToken}`,
            'content-type': 'application/json'
          },
          body,
          signal: AbortSignal.timeout(this.timeoutMs)
        });
        const payload = await response.json().catch(() => ({}));
        if (response.ok) {
          return {
            httpStatus: response.status,
            duplicate: (payload as { status?: string })?.status === 'duplicate',
            response: payload,
            eventId: event.event_id
          };
        }
        lastError = `HTTP_${response.status}`;
        if (response.status < 500 && response.status !== 429) {
          throw new Error(`Event rejected: ${lastError}`);
        }
      } catch (error) {
        if (error instanceof Error && error.message.startsWith('Event rejected:')) throw error;
        lastError = error instanceof Error ? error.message : String(error);
      }
      if (attempt < this.maxRetries) {
        this.options.onRetry?.(attempt + 1, lastError.replace(/Bearer\s+\S+/gi, 'Bearer [REDACTED]'));
        await delay(this.retryDelayMs * (attempt + 1));
      }
    }
    throw new Error(`Event delivery failed after ${this.maxRetries + 1} attempt(s): ${lastError.replace(/Bearer\s+\S+/gi, 'Bearer [REDACTED]')}`);
  }
}

export function readNosanaIdentity(env: NodeJS.ProcessEnv = process.env): { jobAddress?: string; deploymentId?: string } {
  return {
    ...(env.NOSANA_ID ? { jobAddress: env.NOSANA_ID } : {}),
    ...(env.DEPLOYMENT_ID ? { deploymentId: env.DEPLOYMENT_ID } : {})
  };
}

export function assertSecureIngestionUrl(value: string): void {
  let url: URL;
  try { url = new URL(value); } catch { throw new Error('ingestionUrl must be a valid URL'); }
  const localHosts = new Set(['127.0.0.1', 'localhost', '[::1]']);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && localHosts.has(url.hostname))) {
    throw new Error('ingestionUrl must use HTTPS outside localhost development');
  }
}

function validateEvent(event: AgentEvent): void {
  if (event.schema_version !== '1') throw new Error('Unsupported schema_version');
  if (!event.event_id || event.event_id.length > 80) throw new Error('event_id is required');
  if (!event.agent_id || event.agent_id.length > 200) throw new Error('agent_id is required');
  if (Number.isNaN(Date.parse(event.occurred_at))) throw new Error('occurred_at must be a valid timestamp');
  if (event.event_type === 'tool.invoked' && !event.tool_name) throw new Error('tool_name is required for tool.invoked');
  if (event.event_type.startsWith('transaction.') && !event.transaction) throw new Error('transaction is required for transaction events');
  if (event.transaction) {
    if (`transaction.${event.transaction.status}` !== event.event_type) throw new Error('event_type must match transaction.status');
    if (!/^[0-9]{1,78}$/.test(event.transaction.amount_atomic)) throw new Error('amount_atomic must be an integer string in atomic units');
  }
  if (event.metadata && Buffer.byteLength(JSON.stringify(event.metadata), 'utf8') > 8192) throw new Error('metadata exceeds 8 KiB');
}

function delay(ms: number): Promise<void> { return new Promise(resolve => setTimeout(resolve, ms)); }
