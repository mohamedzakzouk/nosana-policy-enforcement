# Milestone 1 Implementation Decisions

This file records implementation choices made to turn Master Reference v1.2 into executable code. It supplements the Master Reference; it does not silently amend the reference architecture.

## ADR-001 — Producer authentication for Milestone 1

**Decision:** use a random per-producer bearer secret. The token includes the producer UUID as a lookup identifier. Store only a salted scrypt verifier in PostgreSQL and display the secret once at provisioning.

**Reason:** the Master Reference's Appendix A mentions both HMAC request signing and hashed token verifiers. A server cannot verify HMAC signatures using only a one-way hash of the shared signing secret. The first implementation therefore uses a hashed bearer-token model and does not claim HMAC signing. A future asymmetric-signature design (e.g. Ed25519) can be adopted through an ADR.

**Authorization binding:** each producer is bound to exactly one `agent_id` in the initial implementation. The event's `tenant_id` is never accepted from the body; it is derived from the producer record. `agent_id` must match the producer's registered agent ID. Nosana job/deployment identifiers are derived from the workload registry, not trusted from the event.

## ADR-002 — Financial accounting modes

Every spend rule explicitly selects one of two modes:

- `settled_spend`: sum only confirmed transactions whose confirmation was received within the policy window.
- `reserved_exposure`: sum confirmed transactions in the policy window plus pending transactions whose first observation is within `pending_ttl_seconds`.

A transaction is keyed by `(tenant_id, agent_id, correlation_id)`. Lifecycle events share that correlation ID but have distinct event IDs. In version 1, pending may transition to confirmed or failed; terminal states are not automatically reversed. Chain reorganization/reversal handling is outside the first milestone.

## ADR-003 — Canonical event deduplication

The unique key is `(tenant_id, producer_id, event_id)`, matching the event model in Master Reference v1.2. A duplicate is acknowledged but not re-evaluated. Cross-provider de-duplication requires a shared stable source identity and is not inferred from matching timestamps or payloads.

## ADR-004 — Milestone 1 enforcement mode

Milestone 1 is hard-limited to dry-run. A matched rule creates a decision, incident, dry-run action record, and audit entry. The application does not import or call the Nosana SDK and has no live stop worker. Live enforcement is introduced only in Milestone 2 after V-01/V-02 and operator authorization tests.

## ADR-005 — Scope of the initial policy evaluator

Implemented rule families: forbidden tool, event rate limit, and per-asset spend threshold. Heartbeat detection is a separate scheduled monitor and remains later milestone scope. No arbitrary expressions, JavaScript, SQL, or LLM-generated decisions are accepted.

## ADR-006 — Local administration

For local development, a single `ADMIN_API_KEY` gates tenant, producer, workload, policy and incident administration. This is not the final multi-operator production identity/RBAC system. Before production, replace it with operator accounts, role-based authorization, credential rotation, and managed secret storage.
