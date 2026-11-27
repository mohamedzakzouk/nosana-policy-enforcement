# Integrating an Existing Nosana Agent

The direct event ingestion path is primary and does not require Voight. The M4 SDK is intentionally small and does not require an agent-framework migration.

## 1. Provision the workload and producer

1. Create a tenant in the service using the existing M1 bootstrap admin API.
2. Register the workload with its stable `agent_id` and Nosana job/deployment mapping.
3. Create a producer credential bound to that same `agent_id`.
4. Store the producer token as a secret in the agent runtime environment. Do not place it in event metadata, source control, logs, or images.

The producer token may submit events only for the `agent_id` it is bound to. The agent must never receive the operator's Nosana API key.

## 2. Add the SDK

Build the SDK package:

```bash
npm --prefix packages/nosana-agent-sdk install
npm --prefix packages/nosana-agent-sdk run build
```

Then reference the built package from the agent repository or publish/install it from the public repository after the release is created.

## 3. Emit tool events

```ts
import { PolicyAgentClient, readNosanaIdentity } from '@nosana-policy/agent-sdk';

const policy = new PolicyAgentClient({
  ingestionUrl: process.env.POLICY_INGESTION_URL!,
  producerToken: process.env.POLICY_PRODUCER_TOKEN!,
  agentId: process.env.POLICY_AGENT_ID!
});

const nosana = readNosanaIdentity();
await policy.emit(policy.createToolInvocation('search_web', {
  nosana_job_address: nosana.jobAddress,
  nosana_deployment_id: nosana.deploymentId
}));
```

The identity helper reads `NOSANA_ID` and `DEPLOYMENT_ID` when present. These values are diagnostic metadata; server-side workload registration remains authoritative. Do not trust an event's metadata as permission to stop a workload.

## 4. Emit transaction events

Use an exact atomic-unit integer string and identify the asset by network plus mint/contract address:

```ts
await policy.emit(policy.createTransactionEvent({
  correlation_id: 'agent-generated-transaction-0001',
  network: 'solana-mainnet',
  asset_id: 'TOKEN_MINT_ADDRESS',
  amount_atomic: '1250000',
  status: 'confirmed',
  signature: 'OPTIONAL_CHAIN_SIGNATURE'
}));
```

The service schema accepts `transaction.pending`, `transaction.confirmed`, and `transaction.failed` according to the `status` field. Failed transactions are not settled spend.

## 5. Emit heartbeats

Call `createHeartbeat()` at the interval configured by the operator:

```ts
await policy.emit(policy.createHeartbeat());
```

M3's heartbeat monitor begins staleness evaluation only after a first valid heartbeat. The SDK retries a logical event with the same event ID and exact payload so service deduplication can prevent a retry from double-counting it.

## 6. Delivery and security behavior

- Use HTTPS outside localhost development.
- Use one producer token per agent/producer binding.
- Do not send Nosana provider API keys or raw private keys to the agent SDK.
- Do not treat agent-emitted telemetry as independently verified evidence.
- The SDK is reactive telemetry delivery. It does not prevent the first violating action or guarantee a hard spend ceiling.
- If telemetry is duplicated across Voight and direct ingestion, do not assume cross-path deduplication unless V-10 and stable identity are validated.

## 7. End-to-end verification

Start in dry-run. Submit a harmless fixture event, inspect the policy decision and incident in `/operator`, then replay the same event ID and confirm it is marked duplicate. Only proceed to real provider actions after M2/M3 scope, state, and recovery acceptance tests have passed.
