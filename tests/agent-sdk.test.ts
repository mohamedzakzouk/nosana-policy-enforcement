import { describe, expect, it, vi } from 'vitest';
import { PolicyAgentClient, readNosanaIdentity, assertSecureIngestionUrl } from '../packages/nosana-agent-sdk/src/index.js';

const baseOptions = {
  ingestionUrl: 'http://127.0.0.1:3000/v1/events',
  producerToken: 'p'.repeat(48),
  agentId: 'agent-1'
};

describe('Nosana Policy Agent SDK', () => {
  it('sends the canonical event envelope with a stable event ID', async () => {
    let body = '';
    const fetcher = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      body = String(init?.body);
      return new Response(JSON.stringify({ status: 'accepted' }), { status: 202 });
    });
    const client = new PolicyAgentClient({ ...baseOptions, fetcher });
    const event = client.createToolInvocation('search_web');
    const result = await client.emit(event);
    expect(result.eventId).toBe(event.event_id);
    expect(JSON.parse(body).agent_id).toBe('agent-1');
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('reuses the exact event ID and payload on retries', async () => {
    const bodies: string[] = [];
    const fetcher = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      bodies.push(String(init?.body));
      return new Response(JSON.stringify({ status: bodies.length === 1 ? 'retry' : 'accepted' }), { status: bodies.length === 1 ? 503 : 202 });
    });
    const client = new PolicyAgentClient({ ...baseOptions, fetcher, retryDelayMs: 1, maxRetries: 1 });
    await client.emit(client.createToolInvocation('search_web'));
    expect(bodies).toHaveLength(2);
    expect(bodies[0]).toBe(bodies[1]);
  });

  it('rejects an event for a different agent ID', async () => {
    const client = new PolicyAgentClient({ ...baseOptions, fetcher: vi.fn() as unknown as typeof fetch });
    const event = { ...client.createToolInvocation('search_web'), agent_id: 'other-agent' };
    await expect(client.emit(event)).rejects.toThrow(/agent_id does not match/);
  });

  it('rejects lookalike localhost hosts for plaintext ingestion', () => {
    expect(() => assertSecureIngestionUrl('http://localhost.attacker.example/v1/events')).toThrow(/HTTPS/);
    expect(() => assertSecureIngestionUrl('http://127.0.0.1.evil.example/v1/events')).toThrow(/HTTPS/);
    expect(() => assertSecureIngestionUrl('https://ingest.example/v1/events')).not.toThrow();
  });

  it('reads Nosana identity values only when injected', () => {
    expect(readNosanaIdentity({ NOSANA_ID: 'job-public-key', DEPLOYMENT_ID: 'deployment-1' })).toEqual({ jobAddress: 'job-public-key', deploymentId: 'deployment-1' });
    expect(readNosanaIdentity({})).toEqual({});
  });
});
