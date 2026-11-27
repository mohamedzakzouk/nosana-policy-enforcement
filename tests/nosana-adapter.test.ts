import { JobState } from '@nosana/kit';
import { describe, expect, it, vi } from 'vitest';
import { NosanaJobAdapter, isStoppedState, normalizeStopResponse } from '../src/nosana/sdk-adapter.js';
import type { NosanaClientFactory } from '../src/nosana/types.js';

describe('Nosana stop response normalization', () => {
  it('normalizes ended with transaction', () => {
    const result = normalizeStopResponse({ outcome: 'ended', tx: 'signature-123', delisted: false });
    expect(result.outcome).toBe('ended');
    expect(result.transactionSignature).toBe('signature-123');
  });
  it('allows null transaction for already terminal and delisted outcomes', () => {
    expect(normalizeStopResponse({ outcome: 'already_terminal', tx: null }).transactionSignature).toBeNull();
    expect(normalizeStopResponse({ outcome: 'delisted', tx: null }).delisted).toBe(true);
  });
  it('does not infer success from an unknown outcome', () => {
    expect(normalizeStopResponse({ outcome: 'some-new-value' }).outcome).toBe('unknown');
  });
});

describe('Nosana job adapter', () => {
  it('calls the documented stop method with the persisted idempotency key', async () => {
    const stop = vi.fn().mockResolvedValue({ outcome: 'ended', tx: 'tx1' });
    const get = vi.fn().mockResolvedValue({ state: 3 });
    const factory: NosanaClientFactory = {
      create: async () => ({ api: { jobs: { stop, get } } })
    };
    const adapter = new NosanaJobAdapter(factory);
    const result = await adapter.stopJob('test-api-key', 'job-address', '00000000-0000-4000-8000-000000000001');
    expect(stop).toHaveBeenCalledWith('job-address', { idempotencyKey: '00000000-0000-4000-8000-000000000001' });
    expect(result.outcome).toBe('ended');
  });

  it('queries the job state using the provider identifier', async () => {
    const get = vi.fn().mockResolvedValue({ address: 'job-1', state: JobState.STOPPED });
    const factory: NosanaClientFactory = { create: async () => ({ api: { jobs: { stop: vi.fn(), get } } }) };
    const adapter = new NosanaJobAdapter(factory);
    const snapshot = await adapter.getJob('api-key', 'job-1');
    expect(get).toHaveBeenCalledWith('job-1');
    expect(isStoppedState(snapshot.state)).toBe(true);
  });
});
