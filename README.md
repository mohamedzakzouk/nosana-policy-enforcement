# Nosana Policy Enforcement — Milestone 1 Starter

This repository starts the implementation described in the **Nosana Policy Enforcement & Automated Incident Response Master Project Reference v1.2**.

## Reference documents

The source documents used for this implementation are included under `docs/reference/`. The project follows Master Reference v1.2; implementation-specific choices are recorded in `docs/IMPLEMENTATION_DECISIONS.md`.

## What this starter implements

- TypeScript / Node.js service using Fastify.
- PostgreSQL schema for tenants, producers, workload mappings, events, transaction lifecycle, policy versions, decisions, incidents, dry-run actions and audit events.
- First-party direct event ingestion at `POST /v1/events`.
- Tenant identity derived from the authenticated producer credential; producers cannot set `tenant_id` in the event body.
- One-time, per-agent producer tokens whose verifier is stored using salted scrypt. A producer token cannot submit telemetry for a different agent.
- Canonical event validation with Zod and payload limits.
- Event deduplication on `(tenant_id, producer_id, event_id)` before accounting or policy evaluation.
- Deterministic policy support for forbidden tools, event-rate limits, and per-asset spend thresholds.
- Pending transaction reservations and settled spend tracked separately using a transaction correlation ID.
- PostgreSQL advisory locking for per-tenant/agent event evaluation.
- Dry-run incident/action/audit records.

**Safety boundary:** Milestone 1 never calls Nosana to stop a job or deployment. All matching actions are recorded as `DRY_RUN_RECORDED`. Live Nosana enforcement belongs to Milestone 2 after the job-stop permission test (V-01), SDK contract tests, and operator credential model are resolved.

## Requirements

- Node.js 20.11 or newer.
- npm 10 or newer.
- Docker Compose v2 (for local PostgreSQL), or a PostgreSQL 16 database.

## 1. Install and configure

```bash
cp .env.example .env
```

Generate a real local admin key and put it in `.env`:

```bash
openssl rand -hex 32
```

Replace `ADMIN_API_KEY` with the generated value. Do not commit `.env`.

Install dependencies:

```bash
npm install
```

## 2. Start PostgreSQL and migrate

```bash
docker compose up -d postgres
npm run db:migrate
```

Wait until the database health check is healthy before migrating.

## 3. Start the API

```bash
npm run dev
```

Health checks:

```bash
curl http://127.0.0.1:3000/health/live
curl http://127.0.0.1:3000/health/ready
```

## 4. Create a tenant, producer and workload

Set the same admin key used in `.env` in your shell:

```bash
export ADMIN_API_KEY='YOUR_GENERATED_ADMIN_KEY'
```

Create a tenant:

```bash
curl -sS -X POST http://127.0.0.1:3000/v1/admin/tenants \
  -H "Authorization: Bearer $ADMIN_API_KEY" \
  -H 'Content-Type: application/json' \
  -d '{"name":"local-operator"}'
```

Copy the returned tenant `id`, then create a producer:

```bash
curl -sS -X POST http://127.0.0.1:3000/v1/admin/producers \
  -H "Authorization: Bearer $ADMIN_API_KEY" \
  -H 'Content-Type: application/json' \
  -d '{"tenant_id":"TENANT_UUID","name":"demo-agent-sdk","agent_id":"agent-demo"}'
```

Copy both the returned producer `id` and the `token`. The token is shown only once. Store it securely.

Register a workload mapping. For local development, a placeholder identifier is sufficient; before a live Nosana integration, use the actual job address from the registered operator account.

```bash
curl -sS -X POST http://127.0.0.1:3000/v1/admin/workloads \
  -H "Authorization: Bearer $ADMIN_API_KEY" \
  -H 'Content-Type: application/json' \
  -d '{"tenant_id":"TENANT_UUID","agent_id":"agent-demo","nosana_job_address":"REPLACE_WITH_REAL_JOB_ADDRESS"}'
```

## 5. Register the starter policy

Validate the YAML before registering it:

```bash
npm run policy:validate -- policies/safe-trading-agent.yaml
```

The policy creation endpoint accepts JSON. Convert the YAML to JSON (for example with `yq -o=json`) and wrap it with `tenant_id`, `agent_id`, `name`, and `enabled`, then POST it using. The server assigns the next immutable policy revision and stores that revision in the definition:

```bash
curl -sS -X POST http://127.0.0.1:3000/v1/admin/policies \
  -H "Authorization: Bearer $ADMIN_API_KEY" \
  -H 'Content-Type: application/json' \
  -d @policy-registration.json
```

`policy-registration.json` must have this outer shape:

```json
{
  "tenant_id": "TENANT_UUID",
  "agent_id": "agent-demo",
  "name": "safe-trading-agent",
  "enabled": true,
  "definition": {
    "api_version": "policy.nosana.example/v1",
    "version": 1,
    "rules": []
  }
}
```

Populate `rules` from the validated YAML. The example above shows the request wrapper only; an empty rule list is intentionally rejected. See `docs/IMPLEMENTATION_DECISIONS.md` for the V1 transaction and authentication decisions.

## 6. Submit a test event

Use the token returned by the producer creation endpoint:

```bash
export PRODUCER_TOKEN='PRODUCER_UUID.ONE_TIME_SECRET'

curl -sS -X POST http://127.0.0.1:3000/v1/events \
  -H "Authorization: Bearer $PRODUCER_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{
    "schema_version":"1",
    "event_id":"00000000-0000-4000-8000-000000000001",
    "event_type":"tool.invoked",
    "occurred_at":"2026-11-23T12:00:00.000Z",
    "agent_id":"agent-demo",
    "tool_name":"export_private_key"
  }'
```

Repeat the exact request to test deduplication. The second request should return `{"status":"duplicate","evaluated":false}` and must not create another decision or incident. Reusing the same event ID with a different payload returns `409 EVENT_ID_REUSE`.

Inspect dry-run incidents:

```bash
curl -sS "http://127.0.0.1:3000/v1/admin/incidents?tenant_id=TENANT_UUID" \
  -H "Authorization: Bearer $ADMIN_API_KEY"
```

## 7. Tests and build

```bash
npm test
npm run typecheck
npm run build
```

## API summary

| Method | Route | Auth | Purpose |
|---|---|---|---|
| GET | `/health/live` | None | Process liveness |
| GET | `/health/ready` | None | Database readiness |
| POST | `/v1/admin/tenants` | Admin bearer | Create tenant |
| POST | `/v1/admin/producers` | Admin bearer | Create producer and return one-time token |
| POST | `/v1/admin/workloads` | Admin bearer | Register agent-to-Nosana mapping |
| POST | `/v1/admin/policies` | Admin bearer | Create a new immutable policy version |
| GET | `/v1/admin/incidents` | Admin bearer | List tenant incidents |
| POST | `/v1/events` | Producer bearer | Ingest, deduplicate, evaluate and record dry-run outcome |

## Important implementation notes

1. This is a Milestone 1 codebase, not a production-ready deployment.
2. Admin authentication is a single environment-provided bearer key for local development. Before multi-user production, replace it with proper operator accounts, role-based authorization, rotation and secret management.
3. The starter enforces tenant boundaries in its query and service paths, but PostgreSQL row-level security is not yet enabled. Add and test RLS policies before treating the implementation as production-ready or marking the full tenant-isolation acceptance criterion complete.
4. Producer authentication uses a random bearer secret, selected by producer UUID and verified against a salted scrypt hash. It does not implement HMAC request signing. This is intentional to avoid storing a shared HMAC signing secret while the architecture's authentication decision is being finalized. If the project later adopts Ed25519 or HMAC, update the security design and threat model consistently.
5. Transaction states are monotonic in this first implementation: `pending` can become `confirmed` or `failed`; terminal states are not automatically reversed. Chain reorg/reversal handling is outside this milestone.
6. In this starter, `reserved_exposure` includes confirmed transactions in the configured window plus pending reservations within `pending_ttl_seconds`; `settled_spend` includes only confirmed transactions in the window.
7. The event payload does not accept `tenant_id`, Nosana job address, or deployment ID from the agent. Tenant identity comes from producer authentication; the agent ID is constrained by the producer credential; workload identity comes from server-side workload registration.
8. No Voight poller, Nosana SDK stop call, deployment stop, credential revocation, heartbeat scheduler, UI or live enforcement worker is implemented yet. Those belong to later milestones or optional adapters.

## Implementation decision record

See `docs/IMPLEMENTATION_DECISIONS.md` for the authentication model, transaction accounting modes, deduplication key, dry-run boundary, and administration scope selected for this Milestone 1 starter.

## Next engineering step

Once this code runs locally, implement Milestone 1 integration tests against PostgreSQL: concurrent duplicate ingestion, transaction lifecycle updates, per-asset spend windows, late event behavior, and incident/audit persistence. Then run the V-01 Nosana job-stop scope experiment separately before adding the Milestone 2 adapter.

## Milestone 4 — Operator UI and public developer experience

M4 adds a tenant-scoped operator console at `/operator`, operator accounts and sessions, policy enable/disable controls, incident and enforcement history, workload/health views, a small agent SDK, CLI policy validation and event-fixture replay, and three policy templates.

See `docs/m4/MILESTONE_4_IMPLEMENTATION.md`, `docs/m4/QUICKSTART.md`, and `docs/m4/AGENT_INTEGRATION.md`. Install by running `bash milestone4/apply-m4.sh`, then `npm run db:migrate:m4`. M4 does not replace the M1–M3 service or provider workers. Live enforcement remains governed by the earlier milestone gates.

Data handling boundaries and the current lack of self-service export/deletion are documented in `docs/m4/DATA_RETENTION.md`. Define retention and backup procedures before production use.
