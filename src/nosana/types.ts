/** Narrow provider contract used by the enforcement domain. */
export type NosanaStopOutcome = 'ended' | 'delisted' | 'already_terminal' | 'unknown';

export interface NosanaStopResponse {
  outcome?: string | null;
  tx?: string | null;
  delisted?: boolean;
  job?: unknown;
  [key: string]: unknown;
}

export interface NosanaJobSnapshot {
  address?: string;
  state: string | number;
  raw?: unknown;
}

export interface NosanaClientPort {
  api: {
    jobs: {
      stop(jobAddress: string, options: { idempotencyKey: string }): Promise<NosanaStopResponse>;
      get(jobAddress: string): Promise<unknown>;
    };
  };
}

export interface NosanaClientFactory {
  create(input: { apiKey: string }): Promise<NosanaClientPort>;
}

export interface NormalizedStopResult {
  outcome: NosanaStopOutcome;
  transactionSignature: string | null;
  delisted: boolean;
  raw: NosanaStopResponse;
}

export class ProviderPermanentError extends Error {
  constructor(message: string, public readonly code: string) {
    super(message);
    this.name = 'ProviderPermanentError';
  }
}

export class ProviderTransientError extends Error {
  constructor(message: string, public readonly code = 'PROVIDER_TRANSIENT') {
    super(message);
    this.name = 'ProviderTransientError';
  }
}
