import { JobState } from '@nosana/kit';
import type { NosanaClientFactory, NosanaClientPort, NosanaJobSnapshot, NosanaStopResponse, NormalizedStopResult } from './types.js';
import { ProviderPermanentError, ProviderTransientError } from './types.js';

export interface NosanaJobSession {
  getJob(jobAddress: string): Promise<NosanaJobSnapshot>;
  stopJob(jobAddress: string, idempotencyKey: string): Promise<NormalizedStopResult>;
}

export class NosanaJobAdapter {
  constructor(private readonly factory: NosanaClientFactory) {}

  private async client(apiKey: string): Promise<NosanaClientPort> {
    try {
      return await this.factory.create({ apiKey });
    } catch (error) {
      throw new ProviderPermanentError(`Unable to construct Nosana SDK client: ${messageOf(error)}`, 'NOSANA_CLIENT_INIT_FAILED');
    }
  }

  async openSession(apiKey: string): Promise<NosanaJobSession> {
    const client = await this.client(apiKey);
    return {
      getJob: async (jobAddress) => this.getJobWithClient(client, jobAddress),
      stopJob: async (jobAddress, idempotencyKey) => this.stopJobWithClient(client, jobAddress, idempotencyKey)
    };
  }

  async getJob(apiKey: string, jobAddress: string): Promise<NosanaJobSnapshot> {
    const session = await this.openSession(apiKey);
    return session.getJob(jobAddress);
  }

  async stopJob(apiKey: string, jobAddress: string, idempotencyKey: string): Promise<NormalizedStopResult> {
    const session = await this.openSession(apiKey);
    return session.stopJob(jobAddress, idempotencyKey);
  }

  private async getJobWithClient(client: NosanaClientPort, jobAddress: string): Promise<NosanaJobSnapshot> {
    try {
      const raw = await client.api.jobs.get(jobAddress);
      const record = asRecord(raw);
      const nestedJob = asRecord(record.job);
      const state = record.state ?? record.jobState ?? record.status ?? nestedJob.state ?? nestedJob.jobState ?? nestedJob.status;
      if (state === undefined || state === null) {
        throw new ProviderTransientError('Nosana job response did not include a recognizable state', 'NOSANA_JOB_STATE_MISSING');
      }
      return { address: typeof record.address === 'string' ? record.address : jobAddress, state: state as string | number, raw };
    } catch (error) {
      if (error instanceof ProviderPermanentError || error instanceof ProviderTransientError) throw error;
      throw classifyProviderError(error, 'NOSANA_JOB_QUERY_FAILED');
    }
  }

  private async stopJobWithClient(client: NosanaClientPort, jobAddress: string, idempotencyKey: string): Promise<NormalizedStopResult> {
    try {
      const raw = await client.api.jobs.stop(jobAddress, { idempotencyKey });
      return normalizeStopResponse(raw);
    } catch (error) {
      if (error instanceof ProviderPermanentError || error instanceof ProviderTransientError) throw error;
      throw classifyProviderError(error, 'NOSANA_JOB_STOP_FAILED');
    }
  }
}

export function normalizeStopResponse(value: NosanaStopResponse): NormalizedStopResult {
  const outcomeValue = typeof value.outcome === 'string' ? value.outcome.toLowerCase() : '';
  let outcome: NormalizedStopResult['outcome'] = 'unknown';
  if (outcomeValue === 'ended') outcome = 'ended';
  else if (outcomeValue === 'delisted' || value.delisted === true) outcome = 'delisted';
  else if (outcomeValue === 'already_terminal') outcome = 'already_terminal';
  const tx = typeof value.tx === 'string' && value.tx.length > 0 ? value.tx : null;
  return { outcome, transactionSignature: tx, delisted: value.delisted === true || outcome === 'delisted', raw: value };
}

/** Use the SDK's typed state constant, not a magic number in enforcement logic. */
export function isStoppedState(state: string | number): boolean {
  return state === JobState.STOPPED || (typeof state === 'string' && state.toUpperCase() === 'STOPPED');
}

function classifyProviderError(error: unknown, defaultCode: string): Error {
  const message = messageOf(error);
  const candidate = error as { status?: number; statusCode?: number; code?: string };
  const status = candidate?.status ?? candidate?.statusCode;
  if (status === 401 || status === 403 || status === 400 || status === 404) {
    return new ProviderPermanentError(message, candidate.code ?? `NOSANA_HTTP_${status}`);
  }
  return new ProviderTransientError(message, candidate?.code ?? defaultCode);
}

function asRecord(value: unknown): Record<string, unknown> {
  if (typeof value === 'object' && value !== null) return value as Record<string, unknown>;
  return {};
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
