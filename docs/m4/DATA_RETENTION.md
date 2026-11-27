# Data Retention, Export, and Deletion — M4

## Current M4 behavior

M4 does not introduce automatic event-history deletion, tenant self-service export, or tenant self-service deletion. It does not silently invent a retention period. Unless the operator configures and operates a separate database retention process, the existing M1–M3 records remain in PostgreSQL until an authorized database administrator removes them.

Operator sessions have an eight-hour validity window and are rejected after expiry or revocation. Expired/revoked session rows are not automatically purged by M4; they remain available for operational review until a separately approved cleanup process removes them.

## Data categories

| Category | Stored for | M4 handling |
|---|---|---|
| Canonical events and transaction facts | Deduplication, spend/rate evaluation, incident evidence | Read-only summaries in the UI; raw event payload is not returned by M4 UI routes |
| Policies and policy versions | Reproducible deterministic decisions | UI shows current version/rule summary; policy documents remain managed through the existing API/CLI |
| Decisions, incidents, enforcement actions/attempts | Audit and state reconciliation | Tenant-scoped views; sensitive evidence is redacted before response |
| Workload mappings and heartbeat state | Agent-to-provider correlation and staleness detection | Tenant-scoped view; credential references are masked |
| Managed credential references | Issuer-side revocation correlation | UI masks opaque IDs; raw secrets/private keys are not part of this system's data model |
| Operator account/session data | Authentication and authorization | Password verifier only; random session token hashes; eight-hour session expiry |
| Service-health records | Diagnose API/heartbeat/provider integration | Component-level status shown; details are redacted |

## Retention policy required before production

The project owner must select and publish retention periods for event payloads, policy decisions, incidents, enforcement/audit evidence, and service-health records. The correct period depends on operator contracts, applicable privacy/legal requirements, and the evidence needed to investigate an incident. M4 does not choose a legal retention period on the operator's behalf.

Before production, document:

1. The retention duration for each data category.
2. Which roles may request an export or deletion.
3. The approval and identity-verification process for requests.
4. Backup retention and how deletion requests interact with backups.
5. Whether audit records must be retained after an operator or workload is removed.
6. How deleted data is reflected in replicas, backups, and downstream processors.

## Export procedure

M4 has no export button or tenant export API. A database administrator may produce a controlled export using the established PostgreSQL backup/access procedure. The export must be scoped to the requesting tenant, access-controlled, encrypted at rest and in transit, logged, and delivered through an approved channel. A full database dump is not a tenant-scoped export and must not be handed to an individual tenant without an explicit data-isolation review.

The export should include only the approved records needed by the request, preserving event IDs, policy versions, action IDs, timestamps, and outcome evidence when those are within scope. Redact secrets and verify the tenant filter before delivery.

## Deletion procedure

M4 has no self-service tenant deletion endpoint. Do not delete tenant rows directly or improvise a cascade: the existing M1–M3 schema contains restrictive foreign keys for events, incidents, transactions, and credential evidence. Deletion must be a planned, reviewed database operation that:

1. Verifies the requester and obtains the required owner/legal approval.
2. Disables the tenant's producer credentials, workloads, policies, and operator memberships before data removal.
3. Determines which audit/evidence records must be retained under the operator's policy or legal obligations.
4. Creates and verifies a backup before mutation.
5. Executes a tested deletion/export plan in dependency order inside controlled database transactions.
6. Verifies the target tenant no longer has accessible records, while preserving any records explicitly required to remain.
7. Documents backup expiry and downstream deletion status.

Until a tested export/delete workflow and a tenant retention policy exist, treat tenant deletion as an operator-administered maintenance task, not a supported product feature.

## Optional Voight integration and data sharing

M4 does not poll Voight, forward events to Voight, or send tenant records to Voight. The direct ingestion endpoint remains the required path. The UI may display a `voight_adapter` health component if a separately installed integration writes one, but it does not receive a Voight credential or make a Voight API request.

Any future Voight adapter must remain opt-in and must pass V-08 (GET/POST field parity and privacy behavior), V-09 (service authentication), and V-10 (cross-path deduplication) before it is enabled for a tenant. Document the exact fields shared, purpose, retention, and operator consent before forwarding events.

## Production release gate

The public release checklist must not describe tenant export/deletion or automatic retention as implemented until those capabilities have separately designed, tested endpoints/procedures. A production operator must publish a retention policy and assign responsibility for backup, export, deletion, and expired-session cleanup.
