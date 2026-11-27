# Milestone 4 — Operator Experience, Open-Source Release, and Ecosystem Integration

## 1. Purpose and source alignment

This milestone implements the Milestone 4 scope in the Master Project Reference v1.2, Sections 14, 16, 17, 20.5, 21, and 22. It deliberately delivers an incident/policy interface rather than a general observability dashboard.

**M4 deliverables in the reference:**

- Minimal operator UI: active policies, recent incidents, enforcement history, integration health.
- CLI for validating policies and replaying event fixtures.
- Three documented policy templates.
- Quickstart and integration guide for a Nosana agent.
- Public source repository scaffolding, license, issue tracker templates, and versioned release metadata.
- End-to-end demonstration runbook and benchmark/test report template.
- Optional Voight adapter only if service authentication and payload semantics are confirmed.

The optional Voight adapter is not made a runtime dependency. V-08 and V-09 remain explicit release gates; direct ingestion continues to work without Voight.

## 2. Operator UI

The UI is served by the existing Fastify application at `/operator`. It uses the same TypeScript/PostgreSQL control plane and a small same-origin HTML/CSS/JavaScript client. No separate frontend build system or frontend runtime dependency is introduced.

### 2.1 Required views

| View | Data shown |
|---|---|
| Active policies | Policy name, version, agent scope, enabled state, rule count, rule/action summary, dry-run/live state where available |
| Recent violations | Trigger time, agent, policy, rule, event/tool or transaction context, selected action, incident state, resolution/error summary |
| Enforcement history | Action type, dry-run/live mode, action result, provider outcome/reference, retry attempts, deployment child-job results, credential issuer results, sanitized evidence |
| Workload mapping | Agent ID, Nosana job/deployment mapping, deployment strategy, last event/heartbeat, heartbeat state, opaque credential references and status |
| Integration health | API process/DB signals, last event/heartbeat, stale workload count, optional Voight adapter status |

The UI never displays Nosana operator API keys, producer bearer tokens, password hashes, session tokens, or raw private keys. Authenticated UI API responses carry `Cache-Control: no-store` so tenant data is not cached by browsers or shared proxies. Provider/issuer evidence is recursively redacted for secret-like property names before it is returned to the browser.

### 2.2 Operator authentication and authorization

M4 adds `operator_users`, `operator_tenant_memberships`, and `operator_sessions`.

- Passwords are stored as salted scrypt verifiers, not plaintext.
- The browser receives an opaque random session cookie marked `HttpOnly`, `SameSite=Strict`, and `Secure` in production.
- A separate same-origin CSRF cookie is echoed in `X-CSRF-Token`; the server verifies it against a hash stored with the session.
- Sessions expire after eight hours and can be revoked on sign-out.
- Login is rate-limited to five attempts per minute per IP through the existing rate-limit plugin.
- `owner` and `admin` members may enable/disable a policy; `viewer` members are read-only.
- Every UI data request requires an active session and an explicit membership for the requested tenant. Tenant IDs from the browser do not grant access by themselves.
- Policy state changes produce an `audit_events` record. When the global enforcement mode is `live`, enabling a policy requires an additional explicit UI confirmation and an API confirmation flag; disabling remains available without that acknowledgement.

The existing `ADMIN_API_KEY` remains a bootstrap-only credential for creating operator accounts. It is never placed in the browser UI. M4 documents that retention periods and tenant export/deletion are not implemented as self-service features; these remain production release gates. The existing M1/M2/M3 legacy admin endpoints retain their prior authentication model; converting every administrative API to user/RBAC sessions is a separate migration and must be done before treating those legacy routes as a multi-user public service.

### 2.3 Provisioning the first operator

After applying migration 004, run:

```bash
npm run m4:operator:create
```

The CLI reads `ADMIN_API_KEY` from `.env`, asks for the tenant UUID and role, and reads the new password without echoing it. It calls `POST /v1/admin/operators`. The operator then signs in at `http://127.0.0.1:3000/operator`.

This initial bootstrap flow creates one operator membership. Additional operator accounts can be created by repeating the command with a new email and the intended tenant.

## 3. UI/API routes

| Method | Route | Authentication | Purpose |
|---|---|---|---|
| GET | `/operator` | Static shell | Serve operator UI |
| POST | `/v1/admin/operators` | Bootstrap admin bearer | Create an operator user and tenant role |
| POST | `/v1/ui/session` | Email/password | Create operator session |
| GET | `/v1/ui/session` | Session cookie | Return operator and tenant memberships |
| DELETE | `/v1/ui/session` | Session + CSRF | Revoke current session |
| GET | `/v1/ui/tenants` | Session | List allowed tenants |
| GET | `/v1/ui/policies?tenant_id=...` | Session + membership | List policies and current rules |
| PATCH | `/v1/ui/policies/:policyId` | Owner/admin + CSRF | Enable or disable policy |
| GET | `/v1/ui/incidents?tenant_id=...` | Session + membership | List recent violations/incidents |
| GET | `/v1/ui/enforcement?tenant_id=...` | Session + membership | List action attempts and evidence |
| GET | `/v1/ui/workloads?tenant_id=...` | Session + membership | List workload mappings and integration references |
| GET | `/v1/ui/health?tenant_id=...` | Session + membership | Show integration and heartbeat health |

All data endpoints are tenant-scoped. Queries use parameterized SQL. Mutation routes check both tenant membership and role.

## 4. SDK and CLI

### 4.1 Small agent SDK

`packages/nosana-agent-sdk` is a small TypeScript package that can be added to an existing Node agent without adopting another agent framework. It provides:

- Typed canonical event envelope and event-type definitions.
- Stable UUID event IDs.
- Direct authenticated event delivery.
- Bounded retries that reuse the same serialized payload and event ID.
- Tool-invocation, transaction, and heartbeat event helpers.
- Optional `NOSANA_ID` and `DEPLOYMENT_ID` environment readers.

The SDK only receives the producer's own ingestion token. It does not receive or manage a Nosana operator API key. Plain HTTP is accepted only for exact loopback hosts (`localhost`, `127.0.0.1`, `[::1]`); lookalike hostnames are rejected. `NOSANA_ID` and `DEPLOYMENT_ID` are diagnostic metadata; the service-side workload registry remains authoritative for enforcement mapping.

### 4.2 Policy CLI

- `npm run m4:policy-validate` validates all three shipped templates using the M3 policy schema.
- Existing `npm run policy:validate -- path/to/policy.yaml` remains available for a single policy.

### 4.3 Event fixture replay CLI

`npm run m4:event:replay -- --file examples/fixtures/tool-invoked.json` submits a fixture to the direct ingestion endpoint. It reads `PRODUCER_TOKEN` and optional `INGESTION_URL` from the environment. `--repeat 2` resends the same fixture with the same event ID to demonstrate deduplication. It must not be used with live enforcement policies against a real production workload unless that effect is intended.

## 5. Policy template library

The three templates match Section 14.3 of the Master Reference:

1. **Budget-limited research agent** — lower confirmed-spend threshold generates a `flag`; a higher threshold selects `stop_job`.
2. **Rate-limited scout** — tool invocation count per minute selects `stop_deployment`.
3. **Restricted trading agent** — prohibited tools select `stop_job`; wallet-drain tool names select `revoke_credentials`; a confirmed-spend threshold selects `stop_job`.

The examples contain placeholder asset IDs where a network-specific token mint/contract address must be supplied. Atomic amounts must be recalculated for the actual asset decimals. These templates are examples, not certifications or safe defaults for every agent. Review policy scope, workload mapping, action permissions, and dry-run evidence before enabling enforcement.

## 6. Security and privacy boundaries

- The operator UI is same-origin and served by the existing API process.
- Production deployment must use TLS so session cookies can be marked `Secure`.
- Sessions are opaque random values; only SHA-256 token hashes are stored in PostgreSQL.
- CSRF is protected using `SameSite=Strict`, a separate CSRF cookie, and a verified request header.
- Operator passwords use salted scrypt.
- UI routes enforce tenant membership at the data boundary.
- UI read responses exclude raw event payloads, redact secret-like evidence fields, and mask issuer credential references. Authenticated UI APIs use `Cache-Control: no-store`.
- Workload credential references are displayed as issuer/opaque ID/status; no provider API key or private key is exposed.
- Policy enable/disable operations are audit logged.
- This UI does not create or manage Nosana operator API keys; the M2/M3 encrypted-credential route remains separate.

## 7. Optional Voight interoperability

No Voight polling/read path is enabled or required by M4. The Master Reference makes Voight optional and carries V-08/V-09 as validations. Until service authentication and GET/POST payload parity/privacy behavior are confirmed, the UI reports the Voight adapter as `not_configured`. Direct ingestion remains the guaranteed path.

## 8. Public repository and versioned release kit

This package includes:

- Apache-2.0 license text.
- `CONTRIBUTING.md` and `SECURITY.md`.
- GitHub Actions CI workflow.
- Bug/feature issue templates and pull-request template.
- Version metadata (`release/version.json`).
- Release checklist, demo runbook, and benchmark/test report template.

It does not create a public GitHub repository, publish a release, register an issue tracker, or record a video on the user's behalf. Data retention, export and deletion boundaries are documented in `docs/DATA_RETENTION.md`; M4 does not claim self-service export/deletion. Those steps require the project owner's GitHub account and an actual end-to-end run. The release checklist uses placeholders rather than inventing a repository URL or test measurements.

## 9. Acceptance checklist

### Operator interface

- [ ] Operator account is created using bootstrap admin credentials.
- [ ] Operator can sign in and sign out.
- [ ] Session cookie is HttpOnly/SameSite=Strict and Secure in production.
- [ ] CSRF failures reject write operations.
- [ ] Viewer cannot toggle a policy; owner/admin can.
- [ ] Operator cannot read or mutate another tenant by changing `tenant_id`.
- [ ] Active policy list shows version, enabled state, scope, and rules.
- [ ] Recent violations show trigger, rule, action, and incident state.
- [ ] Enforcement history shows attempts and confirmed/unknown/partial outcomes.
- [ ] Workload mapping and integration health views work.
- [ ] UI responses do not expose producer/provider credentials or raw private keys.

### CLI and developer experience

- [ ] All three templates pass schema validation.
- [ ] Fixture replay accepts a valid event.
- [ ] Replaying the same fixture event ID returns duplicate without a second logical action.
- [ ] SDK retries reuse the same event ID and body.
- [ ] Existing Nosana workload identity is shown as diagnostic metadata and does not bypass server-side mapping.

### Open-source release

- [ ] Public repository exists under the project owner's account.
- [ ] Apache-2.0 license and contribution/security guidance are visible.
- [ ] CI passes on a clean checkout.
- [ ] Quickstart is followed successfully by a new operator.
- [ ] Reproducible dry-run demonstration is recorded.
- [ ] Live demonstration includes event capture, policy match, actual authorized action, state confirmation, and audit evidence; do not fake or stage provider success.
- [ ] Benchmark/test report contains measurements from an actual run, not estimates.
- [ ] Optional Voight integration is documented as optional and not a runtime dependency.

## 10. Known boundaries

- M4 does not replace the M1/M2/M3 service or provider adapters.
- M4 does not add general dashboards, tracing, log search, user invitation workflows, password reset, or granular policy authoring UI. Policy documents remain managed through the existing API/CLI.
- The current M1/M2/M3 legacy admin routes still use the bootstrap admin bearer key; M4 session/RBAC applies to the operator UI APIs.
- No live Nosana or Voight request is made by the UI implementation.
- Public release, video capture, and benchmark measurements require an actual operator run and repository publication.
