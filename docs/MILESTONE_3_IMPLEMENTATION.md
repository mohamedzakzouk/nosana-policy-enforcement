# Milestone 3 — Deployment Controls, Heartbeat Monitoring, and Credential Revocation

## Scope from Master Reference v1.2

Milestone 3 adds three capabilities:

1. Stop a Nosana deployment, then verify the deployment state and every relevant child job independently.
2. Detect stale agent heartbeats without treating an ingestion/API outage as proof that the agent itself failed.
3. Revoke operator-registered, issuer-managed delegated credentials through an adapter. Raw private keys are never accepted or stored.

It also adds tenant-scoped configuration endpoints, deployment/credential-specific durable outboxes, failure handling, audit evidence, and acceptance-test scaffolding.

## Architecture decisions

### Separate durable outboxes

M2's `enforcement_outbox` remains dedicated to `stop_job`. M3 uses separate tables:

- `deployment_enforcement_outbox` for `stop_deployment`;
- `credential_revocation_outbox` for `revoke_credentials`.

This is intentional: the M2 job worker does not claim an action type it does not understand. Each M3 worker has its own lease, lock token, retry schedule, and finalization path.

### Deployment stop sequence

1. Load the operator's tenant-scoped Nosana key from the AES-256-GCM encrypted credential record.
2. Resolve the deployment ID and strategy from the registered workload.
3. Query the deployment and enumerate the full relevant child-job set through the deployment adapter.
4. Persist the initial child-job set in `deployment_enforcement_targets`.
5. Call the provider's deployment stop operation.
6. Poll deployment state until `STOPPED` or the confirmation deadline.
7. Re-query child-job states independently. The worker retains the initial child-job addresses even if later deployment responses omit them, and adds newly observed jobs.
8. Mark `CONFIRMED` only if the deployment is `STOPPED` and every tracked child job is terminal.
9. Mark `PARTIAL` if the deployment stopped but one or more child jobs remain active/unknown at the deadline. Do not report billing as stopped; V-04 remains a separate provider-evidence test.
10. If the result is ambiguous, reconcile provider state before retrying. The provider's deployment stop example does not document an idempotency parameter, so M3 persists one logical action key and uses state reconciliation rather than inventing a provider idempotency argument.

**Important provider boundary:** the cited Nosana example documents `client.api.deployments.get(deploymentId)` followed by `deployment.stop()`. The Master Reference does not specify a definitive SDK method for enumerating all child jobs. Therefore the version-specific `NosanaDeploymentClientPort` factory must implement `getDeployment()` with a complete provider-supported child-job list. If it cannot do that, it must throw. Returning an empty list merely because the deployment response omits children would allow a false `CONFIRMED` result and is prohibited.

The factory returns normalized strategy values (`standalone`, `scheduled`, `infinite`, `unknown`) and normalized child-job state strings (`RUNNING`, `STOPPED`, `ENDED`, `DELISTED`, etc.). Numeric SDK job states must be mapped by the factory using the pinned SDK's typed constants; the worker deliberately treats unknown numeric states as non-terminal. The factory must also configure provider request timeouts shorter than the outbox lease and should return complete snapshots promptly; the worker refreshes state throughout confirmation but cannot safely coordinate an unbounded SDK request.

### Deployment strategy handling

- `standalone` and `scheduled` are eligible for the deployment adapter once the provider integration contract passes.
- `infinite` is explicitly rejected by the worker until Nosana exposes the strategy and V-06 is passed.
- The SCHEDULED strategy's future recreation behavior cannot be proven by a mocked unit test. V-05 requires a live test that observes whether stopping the deployment prevents later scheduled child jobs from being created.

### Heartbeat monitoring

The migration installs a PostgreSQL trigger on `events`. Each accepted `agent.heartbeat` event updates `workload_heartbeats`, keyed by the registered workload. This avoids changing the existing M1/M2 event-ingestion route.

The operator configures a heartbeat interval, grace period, response action, and whether automatic enforcement is enabled. A workload mapped to a SCHEDULED/INFINITE deployment cannot select `stop_job`, because the stopped child could be recreated; deployment-level action is required, and INFINITE remains disabled until V-06 passes. No stale incident is generated until the workload has sent its first valid heartbeat.

A workload is stale when:

`now - last_heartbeat_at > expected_interval_seconds + grace_period_seconds`

The monitor and the database heartbeat trigger use the same per-workload advisory lock, preventing a heartbeat arriving concurrently with a stale scan from being missed. `heartbeat_monitor_state` prevents duplicate incidents during repeated scans. When a heartbeat resumes within the configured interval and grace period, the monitor records `heartbeat.recovered`, restores monitor state to `HEALTHY`, and resolves the stale incident with an explicit `resolution_reason` and timestamp. This is an objectively cleared condition under the Master Reference's incident-closure rule; the recovery does not cancel any enforcement action already queued.

To avoid false agent incidents when the application process/database is unhealthy, the API process writes a `service_health` heartbeat, and the monitor pauses stale-agent evaluation when that signal is stale. This is an internal process/DB signal, not an external network probe. A separate external uptime monitor is still required to detect total host, process, or network outages. Do not configure automatic workload termination based solely on a missing heartbeat until V-13's fault-injection tests pass.

Heartbeat automatic response is disabled by default. With `automatic_enforcement_enabled=false`, the configured response is recorded as dry-run evidence only. With it enabled, the matching global and per-action authorization gates must also pass.

### Credential revocation

The system stores only an issuer name, opaque credential ID, and bounded non-secret metadata. It does not accept private keys, seed phrases, signing material, or credentials that the agent owns outside an issuer's revocation system.

The operator registers one or more managed delegated/session credential references for an agent. A `revoke_credentials` action calls the configured adapter for those references. The adapter must return one of:

- `REVOKED`
- `ALREADY_REVOKED`
- `FAILED`
- `UNKNOWN`
- `UNSUPPORTED`

Only `REVOKED` and `ALREADY_REVOKED` count as confirmed success. The worker records each issuer result independently. All successful results produce action `CONFIRMED`; mixed success/failure produces `PARTIAL`; a definitive all-failed/unsupported result produces `FAILED`; if no credential is confirmed and the outcome remains ambiguous after retry exhaustion, the action is `UNKNOWN`. `UNKNOWN` results are retried using the same logical action and are reconciled by the issuer adapter.

The included in-memory issuer is a test fake only. It proves the interface contract; it does not revoke a real wallet/session key and must never be described as production enforcement. A production adapter requires an actual issuer API and V-12 evidence.

## New APIs

All endpoints use the existing local admin bearer authentication. Production deployment must replace this single-admin-key model with operator accounts and roles as specified in the Master Reference.

### Configure heartbeat monitor

`PUT /v1/admin/workloads/:workloadId/heartbeat-monitor`

```json
{
  "tenant_id": "TENANT_UUID",
  "expected_interval_seconds": 30,
  "grace_period_seconds": 30,
  "response_action": "flag",
  "automatic_enforcement_enabled": false,
  "enabled": true
}
```

The first accepted heartbeat establishes the baseline. An automatic `stop_job` or `stop_deployment` response is not enabled by default.

### List heartbeat monitors

`GET /v1/admin/workloads/heartbeat-monitors?tenant_id=TENANT_UUID`

### Register a managed delegated credential reference

`POST /v1/admin/tenants/:tenantId/agents/:agentId/managed-credentials`

```json
{
  "issuer": "example-session-key-issuer",
  "credential_id": "session-key-reference-001",
  "metadata": {
    "account": "operator-wallet-1",
    "purpose": "agent-session"
  }
}
```

Only opaque references are accepted. No private key or secret is sent to this endpoint.

### List managed delegated credential references

`GET /v1/admin/tenants/:tenantId/agents/:agentId/managed-credentials`

### Inspect service and heartbeat monitor health

`GET /v1/admin/heartbeat-health`

## Live feature gates

M3 install forcibly sets both live toggles to `false`:

- `M3_DEPLOYMENT_ENFORCEMENT_ENABLED=false`
- `M3_CREDENTIAL_REVOCATION_ENABLED=false`

To enable live deployment stop, all of the following are required:

- `ENFORCEMENT_MODE=live`
- `M3_DEPLOYMENT_ENFORCEMENT_ENABLED=true`
- `M3_DEPLOYMENT_STOP_ACK=I_UNDERSTAND_DEPLOYMENT_STOP_IS_TERMINAL`
- `M3_DEPLOYMENT_AUTHORITY_CONFIRMED=true` only after V-03 has passed for the operator's account
- `M3_NOSANA_DEPLOYMENT_FACTORY_MODULE` points to a working adapter module
- that module exports `DEPLOYMENT_FACTORY_READY=true` and `createNosanaDeploymentClient()`
- the existing tenant credential encryption key is present

To enable live credential revocation, all of the following are required:

- `ENFORCEMENT_MODE=live`
- `M3_CREDENTIAL_REVOCATION_ENABLED=true`
- `M3_CREDENTIAL_REVOCATION_ACK=I_UNDERSTAND_CREDENTIAL_REVOCATION_IS_EXTERNAL`
- `M3_CREDENTIAL_REVOCATION_FACTORY_MODULE` points to a working issuer adapter module
- that module exports `REVOCATION_FACTORY_READY=true` and `createCredentialRevocationAdapter()`
- V-12 has passed against a test credential issued by the actual issuer

Do not set either factory-ready flag to true for the supplied templates. Complete and test the adapter first. Job stop, deployment stop, and credential revocation have separate authorization boundaries.

## Acceptance checklist

### Deployment control

- [ ] Migration 003 applied without loss of M1/M2 data.
- [ ] `deployments:write` and required read scopes confirmed on the exact operator account (V-03).
- [ ] Factory creates the pinned SDK client using the provider-confirmed auth method.
- [ ] Deployment retrieval includes complete strategy and child-job mapping.
- [ ] Deployment stop result and nullable transaction signature are persisted.
- [ ] Deployment state is independently observed as `STOPPED`.
- [ ] Every initially active child job remains tracked even if omitted from later deployment responses.
- [ ] Every tracked child job is independently observed terminal before `CONFIRMED`.
- [ ] Active/unqueryable child jobs produce `PARTIAL` or `UNKNOWN`, never false success.
- [ ] Actual compute/billing cessation is not claimed without V-04 evidence.
- [ ] Scheduled deployment recreation behavior is tested live and documented (V-05).
- [ ] `INFINITE` remains excluded until V-06 passes.

### Heartbeat monitoring

- [ ] An accepted `agent.heartbeat` event updates `workload_heartbeats`.
- [ ] No stale incident appears before the first heartbeat.
- [ ] Stale detection uses interval plus grace period.
- [ ] Repeated scans create only one open stale incident for the workload.
- [ ] A resumed heartbeat records recovery and restores monitor state.
- [ ] An API process/DB health failure pauses stale-agent evaluation.
- [ ] An external uptime probe exists for total service/network outage.
- [ ] Automatic stale-job/deployment stop remains disabled until V-13 fault injection passes.

### Credential revocation

- [ ] Only opaque issuer credential references are stored.
- [ ] No raw private key or seed phrase enters API, database, logs, or audit.
- [ ] Issuer adapter is tested with an issuer-managed disposable credential (V-12).
- [ ] `REVOKED`/`ALREADY_REVOKED` are success; `FAILED`/`UNKNOWN`/`UNSUPPORTED` are not success.
- [ ] Multiple credential results are individually recorded and aggregate to confirmed/partial/failed correctly.
- [ ] Raw private-key revocation is never claimed.

## Known provider-validation boundaries

The SDK constructors, exact deployment child-job enumeration path, deployment stop cascade, billing result, scheduled recreation behavior, and production credential issuer are not live-verified by this generated extension. The version-specific factory templates isolate those provider-specific contracts. This is deliberate: no undocumented child-job endpoint or arbitrary issuer API is fabricated. The M3 implementation can be installed and tested in dry-run/mock mode before these live gates are completed.
