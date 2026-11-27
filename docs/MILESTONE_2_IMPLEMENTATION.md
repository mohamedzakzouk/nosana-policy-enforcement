# Milestone 2 — Live Nosana Job Enforcement

## Scope

Milestone 2 takes M1's deterministic policy decisions and adds an operator-authorized path to stop one registered Nosana job. Deployment-wide termination belongs to M3. Credential revocation is not implemented in M2.

## Processing contract

1. An M1 policy decision matches a rule whose action is `stop_job`.
2. The event ingestion transaction writes the incident, `enforcement_actions` row, and `enforcement_outbox` row atomically.
3. A worker claims one outbox row with `FOR UPDATE SKIP LOCKED`, a lease timestamp, and a random lock token.
4. The worker loads the registered workload's job address and decrypts the tenant's operator API key.
5. Before dispatch, it queries the job. If the provider already reports STOPPED, it records confirmation without making another stop request.
6. Otherwise it calls `client.api.jobs.stop(jobAddress, { idempotencyKey })` using the stored key.
7. It polls `client.api.jobs.get(jobAddress)` until the provider reports STOPPED or the confirmation deadline expires.
8. It stores provider outcome, nullable transaction signature, observed state, attempt records, incident transition, and audit evidence.
9. A timeout or transient provider error is retried with the same idempotency key after provider-state reconciliation. Permanent authorization/argument errors are marked FAILED. An outcome that remains unconfirmed is UNKNOWN/PARTIALLY_CONTAINED, not success.

## Supported action matrix

| Policy action | M2 behavior |
|---|---|
| `stop_job` | Live dispatch only after all gates pass |
| `flag` | Audit-only/dry-run record |
| `stop_deployment` | Not dispatched; recorded as non-live in M2; implemented in M3 |

## Provider contract

The architecture/source reference specifies `client.api.jobs.stop(jobAddress, { idempotencyKey })`, `client.api.jobs.get(jobAddress)`, a stop result containing `outcome` and nullable `tx`, and `JobState.STOPPED` numeric value `3` in the cited SDK 2.0.23 reference. The adapter uses the SDK's typed `JobState.STOPPED` constant and also accepts the literal state string `STOPPED` when normalizing an API response.

The exact SDK client constructor and API-key authentication signature is not present in the Master Reference's method examples. That single constructor binding is isolated in `nosana-client-factory.js`; do not invent the constructor. Complete it against the installed, pinned SDK 2.0.23 package/source.

## V-01 authorization gate

The Master Reference and research report both identify unresolved evidence around the actual scope required to stop a job. Official scope documentation describes `jobs:write`, while secondary material creates uncertainty about signing authority. Before live mode:

- use a disposable job owned by the operator account;
- create a least-privilege test key with documented `jobs:write`;
- test `api.jobs.get`, stop, and state confirmation;
- record whether additional `wallet:sign` authority is required;
- update the security model and explicit operator-consent language if it is required.

The application refuses live mode unless `NOSANA_JOB_STOP_AUTHORITY_CONFIRMED=true` and the explicit live-mode acknowledgement is set. This is a safety gate, not a claim that V-01 has already passed.

## Acceptance checklist

- [ ] Additive migration 002 applied without changing M1 data.
- [ ] Operator Nosana API key stored encrypted at rest; plaintext never logged or returned.
- [ ] Credential encryption key kept outside source control and backed up securely.
- [ ] Same action ID/idempotency key reused after worker restart/retry.
- [ ] Duplicate event does not create duplicate outbox operation.
- [ ] Existing STOPPED job is reconciled without a second stop request.
- [ ] Running job stop response is recorded, including a null `tx` when applicable.
- [ ] Job state independently reaches STOPPED before action is marked CONFIRMED.
- [ ] Provider timeout is reconciled before retry.
- [ ] Unauthorized and invalid job responses are not retried indefinitely.
- [ ] `stop_deployment` cannot accidentally dispatch through M2.
- [ ] Live mode remains blocked until V-01 and SDK factory binding are complete.

## Out of scope

Deployment stop, scheduled strategy behavior, child-job enumeration, credential revocation, heartbeat monitor scheduling, UI, Voight polling, and production-grade user/RBAC administration remain M3/M4 work.
