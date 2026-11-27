import { PolicyAgentClient } from '../src/index.js';

const client = new PolicyAgentClient({
  ingestionUrl: process.env.POLICY_INGESTION_URL ?? 'http://127.0.0.1:3000/v1/events',
  producerToken: process.env.POLICY_PRODUCER_TOKEN ?? '',
  agentId: process.env.POLICY_AGENT_ID ?? 'agent-demo'
});

const event = client.createToolInvocation('search_web', { purpose: 'quickstart-demo' });
const result = await client.emit(event);
console.log({ eventId: result.eventId, status: result.duplicate ? 'duplicate' : 'accepted' });
