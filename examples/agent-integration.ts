import { PolicyAgentClient, readNosanaIdentity } from '../packages/nosana-agent-sdk/src/index.js';

const client = new PolicyAgentClient({
  ingestionUrl: process.env.POLICY_INGESTION_URL ?? 'http://127.0.0.1:3000/v1/events',
  producerToken: process.env.POLICY_PRODUCER_TOKEN ?? '',
  agentId: process.env.POLICY_AGENT_ID ?? 'agent-demo'
});

const nosana = readNosanaIdentity();
await client.emit(client.createToolInvocation('search_web', {
  integration: 'nosana-agent-sdk-example',
  nosana_job_address: nosana.jobAddress,
  nosana_deployment_id: nosana.deploymentId
}));
await client.emit(client.createHeartbeat());
