# @nosana-policy/agent-sdk

A small, framework-independent TypeScript client for the policy service's direct event ingestion endpoint. It does not require Voight or a particular agent framework.

## Build

```bash
npm run build
```

## Use

```ts
import { PolicyAgentClient, readNosanaIdentity } from '@nosana-policy/agent-sdk';

const client = new PolicyAgentClient({
  ingestionUrl: process.env.POLICY_INGESTION_URL!,
  producerToken: process.env.POLICY_PRODUCER_TOKEN!,
  agentId: process.env.POLICY_AGENT_ID!
});

const identity = readNosanaIdentity(); // NOSANA_ID / DEPLOYMENT_ID, when injected
const event = client.createToolInvocation('search_web', {
  nosana_job_address: identity.jobAddress,
  nosana_deployment_id: identity.deploymentId
});
await client.emit(event);

// Emit a periodic heartbeat from the agent process.
await client.emit(client.createHeartbeat());
```

The SDK generates one UUID per event. Retries reuse the exact serialized payload and `event_id`, which works with the service's `(tenant_id, producer_id, event_id)` deduplication key.

## Boundaries

- The SDK stores only the producer token supplied to its process; it never accepts a Nosana operator API key.
- Producer credentials are bound to one `agent_id`. The service rejects an event for another agent.
- `NOSANA_ID` / `DEPLOYMENT_ID` are exposed as optional metadata for diagnostics. Workload-to-job/deployment authority still comes from the service-side workload registry; this metadata does not self-authorize a mapping.
- Events are telemetry. The SDK does not block the first violating action or provide pre-execution transaction authorization.
