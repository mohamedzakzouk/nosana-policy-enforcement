
---

# Nosana_Policy_Enforcement_Master_Reference.md


# Nosana Policy Enforcement & Automated Incident Response

## Master Project Reference

**Document status:** Consolidated project and grant reference
**Version:** 1.2
**Research and documentation review date:** 23 November 2026
**Project category:** Nosana workload infrastructure / developer tooling / agent safety
**Primary deployment model:** External, stateful control-plane service integrated with Nosana workloads
**Proposed implementation stack:** TypeScript / Node.js, PostgreSQL, `@nosana/kit`, open-source SDK and minimal operator interface

> **Document authority.** This is the consolidated reference for project definition, technical architecture, MVP scope, acceptance criteria, grant positioning, compute plan, risks, and source register. It supersedes the earlier architecture note as the working specification. It does not claim that provider integrations have been tested against live endpoints or that a grant has been awarded. Provider-specific behaviors remain subject to the acceptance tests in this document. Claims marked UNRESOLVED are carried as open items into the validation register in Section 21.

---

## 1. Executive Summary

Nosana Policy Enforcement & Automated Incident Response is an independent policy-control layer for autonomous agents and other managed workloads running on Nosana. It receives workload and agent telemetry, normalizes events into a canonical schema, evaluates deterministic operator-defined policies, and initiates authorized enforcement actions through Nosana or an operator-provided credential-management system.

The first release focuses on a deliberately narrow set of controls:

1. **Spend-threshold detection** based on normalized, attributable transaction events.
2. **Forbidden-tool detection** for explicitly configured tool names or action classes.
3. **Rate-limit enforcement** over defined event windows.
4. **Heartbeat and telemetry-staleness detection** for workloads expected to report periodically.
5. **Automated job or deployment termination**, with post-action state reconciliation and an auditable incident record.

The control plane runs outside the GPU workload. It is a lightweight CPU/network service with PostgreSQL-backed event history and policy state. GPU utilization comes from the agent workloads used to exercise and validate the system on Nosana, not from falsely claiming that policy evaluation itself is GPU-accelerated.

The decision path is deterministic. Policies are validated and compiled into a restricted rule representation; no LLM makes enforcement decisions. Every decision is reproducible from the event record, policy version, evaluation state, and enforcement result.

The service is designed to complement rather than replace Nosana and Voight:

- **Nosana** supplies decentralized GPU compute and workload lifecycle primitives.
- **Voight** supplies agent observability and telemetry capabilities where an operator chooses to integrate it.
- **This project** adds an operator-controlled policy decision and incident-response layer that can turn qualifying events into authorized stop or credential-revocation actions.

**Positioning in one sentence:** *Voight answers "what did the agent do?" This project answers "and what should happen because of it, and did it actually happen?"*

The project is a credible fit for Nosana's documented developer-tooling, AI-infrastructure, and agent-system interests. The grant case must nevertheless demonstrate actual Nosana workload use, measurable deliverables, a working end-to-end enforcement demo, and credible team evidence. Ecosystem interest in agent observability is an adjacent demand signal; it is not by itself proof that users have requested this specific product.

---

## 2. Product Definition and Positioning

### 2.1 Product statement

**A deterministic workload policy and incident-response control plane for autonomous agents running on Nosana.** It converts agent/workload telemetry into auditable policy decisions and authorized enforcement actions, helping operators limit the impact of runaway, compromised, misconfigured, or non-compliant agents.

### 2.2 One-sentence value proposition

Give Nosana builders an independent way to define operational limits for autonomous workloads and automatically stop or restrict a workload when observable behavior violates those limits.

### 2.3 Core product boundary

The product is an **out-of-process control plane**. It is not a GPU scheduler, compute marketplace, agent framework, general observability platform, or replacement for Nosana's native lifecycle APIs.

The system's principal value is the closed loop:

**Telemetry → canonical event → deterministic policy decision → authorized action → independently checked outcome → audit evidence.**

### 2.4 Primary users

- Developers operating autonomous agents on Nosana.
- Teams deploying long-running or scheduled GPU-backed services.
- Operators who need spend, action, or rate limits across multiple agents.
- Builders who want safety controls without relying exclusively on guardrails inside the agent process.

### 2.5 Initial use cases

| Use case | Observed condition | Initial response | Boundary |
|---|---|---|---|
| Runaway spend | Confirmed or operator-trusted transaction events exceed a configured rolling threshold | Stop the associated job or deployment | Detection is reactive unless an upstream authorization gate is added |
| Forbidden tool | An event reports an explicitly prohibited tool/action | Stop the job; optionally revoke a supported delegated credential | The control plane reacts after the event reaches it |
| Excessive tool activity | Event count for a defined tool/action exceeds a rolling rate threshold | Stop the deployment or job according to workload type | The rule depends on complete and timely event reporting |
| Silent workload | Expected heartbeat is absent beyond a configured interval and grace period | Raise an incident; optionally stop the workload under an explicit policy | Must distinguish an agent failure from an ingestion-service outage |
| Suspicious wallet behavior | A configured high-risk tool/action is observed | Revoke an issuer-managed delegated credential, then optionally stop workload | Cannot revoke a raw private key already controlled by the agent |

---

## 3. Problem and Rationale

Autonomous workloads can continue executing after their operator loses visibility into their behavior. An agent may enter a retry loop, exceed a cost threshold, repeatedly invoke a tool, use a forbidden action, or stop reporting while its compute allocation remains active. In-agent guardrails help, but they are not a sufficient external control when the agent is compromised, misconfigured, ignores instructions, or has no guardrails.

Nosana exposes workload lifecycle operations that an authorized account can use to stop jobs and manage deployments. Those primitives do not, by themselves, define an operator's application-specific policies, correlate agent telemetry to a workload, decide when an incident warrants intervention, or maintain a complete policy-decision and enforcement record.

Voight provides an adjacent observability layer for agent activity. The proposed service consumes telemetry from its own SDK/endpoint and may integrate with Voight, but owns the separate policy-evaluation and enforcement responsibility.

The product therefore addresses the control gap between **knowing what an agent did** and **taking an authorized operational action because it violated a configured rule**.

---

## 4. Ecosystem Fit and Differentiation

### 4.1 Nosana grant fit

The Nosana Grants Program information reviewed on 23 November 2026 describes year-round applications, milestone-based support in the stated range of **$5,000–$50,000**, and evaluation across technical merit, ecosystem impact, feasibility, team strength, and use of Nosana compute. The published areas include AI infrastructure, developer tooling, agent systems, and related automation. These details must be rechecked immediately before submission because grant terms can change. [N1]

The project maps most directly to:

- **Developer tooling:** policy configuration, SDK, CLI, operator incident history, and integration examples.
- **AI infrastructure:** a safety and control component for production-like agent workloads.
- **Agent systems:** external controls for autonomous agents running on decentralized GPU infrastructure.

The proposal must not rely only on category matching. It should prove the product's usefulness through a running Nosana workload, a deterministic policy violation, an actual stop action, and verification of the resulting workload state.

### 4.2 Relationship to Nosana

Nosana provides compute and workload lifecycle primitives. Its documented API includes job-stop functionality and deployment management. API scopes include job and deployment permissions. [N2][N3][N4]

The project does not replace these primitives. It supplies the policy layer that decides **when**, **why**, and **against which mapped workload** an authorized lifecycle operation should be invoked.

### 4.3 Relationship to Voight

The research reviewed Voight's event-ingestion, event-reading, and Nosana-integration documentation, together with Nosana's July 2026 announcement of its grant to Voight. The public positioning describes Voight in terms of agent observability, identity, deployment, and discovery. No public Voight API action for stopping a Nosana job/deployment or revoking an operator credential was identified in the material reviewed. That is a statement about the documented surface reviewed, not a claim that Voight could never add such functionality. [N5][N6][N7][N8]

**Division of labor in one sentence:** Voight answers *"what did the agent do?"* This project answers *"and what should happen because of it, and did it actually happen?"* The two are complementary, not redundant.

| Capability | Nosana | Voight | Proposed service |
|---|---|---|---|
| Decentralized GPU execution | Core platform | Uses/integrates with Nosana | Uses Nosana workloads for its pilot and integration tests |
| Agent event capture / observability | Workload and platform data | Core documented focus | Consumes events; does not aim to replace a full observability product |
| Policy definition and deterministic evaluation | Not identified as a native application-level policy engine in the reviewed material | Not identified as the primary product function in the reviewed material | Core responsibility |
| Stop job/deployment on a policy match | Provides lifecycle primitives to authorized accounts | No documented enforcement action identified in reviewed public API docs | Orchestrates authorized Nosana actions |
| Credential revocation | Not a general-purpose issuer for agent-held credentials | Not identified as a documented function | Adapter to an external credential issuer, when available |
| Incident evidence | Workload status and transaction context | Telemetry and traces | Policy version, matched rule, action attempt, reconciliation, and audit trail |

**Positioning statement:** Voight helps operators understand agent activity; this project is designed to act on defined policy violations. They are complementary layers, and integration should be pursued through compatible event schemas rather than by claiming an unconfirmed partnership.

### 4.4 Evidence of demand: what is known and what remains unproven

- Nosana has publicly funded adjacent agent and developer-tooling projects, including Voight and AiMo. This is evidence that the grant program supports adjacent ecosystem infrastructure. [N6][N8]
- Nosana's public materials describe its interest in decentralized AI infrastructure and agent-oriented tooling. [N1][N9]
- Voight's grant and public activity indicate ecosystem investment in agent observability. That does not establish that Voight users specifically need this enforcement service.
- No direct user interviews, signed pilot commitments, letters of intent, or quantified demand for this particular product are included in the source material reviewed.

**Required before submission:** obtain at least two or three short, attributable statements from Nosana builders/operators about spend limits, runaway agents, prohibited actions, or automated termination. If those cannot be obtained, the proposal must describe the demand case as a technical ecosystem gap and not present it as proven customer demand.

### 4.5 Threat Model and Trust Boundaries

This section states precisely what the system is designed to defend against, what it cannot defend against, and where trust boundaries sit. These boundaries are part of the product's security contract and are repeated where relevant in Sections 5.4, 12, and 23.

#### 4.5.1 Threats the system is designed to mitigate

- An agent executes a forbidden tool or action while its telemetry integration is operating.
- An agent enters a runaway tool-call or transaction loop.
- An agent exceeds a configured event-based spending threshold.
- An agent's workload continues running after a policy violation.
- A deployment creates future jobs after an individual job is stopped; the controller therefore evaluates whether deployment-level termination is required.
- An agent integration fails or stops sending expected heartbeats.
- An operator needs evidence of what was detected, which rule matched, what action was attempted, and what state was observed afterward.

#### 4.5.2 Threats not fully solved by agent-emitted telemetry

A compromised agent may falsify, delay, replay, or stop emitting events. It may also bypass its wrapper if it has an alternative network path. A heartbeat generated by the same compromised process is not independent proof that the process is healthy. For high-assurance deployments, telemetry should be supplemented by an independently monitored sidecar, wallet/on-chain observation, or other external signal.

The service therefore distinguishes three categories of evidence, and never conflates them:

- **Observed activity:** what the telemetry source reported.
- **Verified provider state:** what the Nosana API or another authoritative provider query reported.
- **Independent activity evidence:** external observations such as on-chain transactions, where such integrations are implemented.

The initial grant delivers a control-plane enforcement mechanism for instrumented workloads. It does not claim complete runtime attestation or prevention of every action by malicious code.

#### 4.5.3 Trust boundaries

- **Agent/workload boundary:** untrusted event producer. It receives only its own ingestion credential and never a provider credential.
- **Ingestion API boundary:** authenticates and validates incoming data; rate limits and rejects replayed or malformed requests.
- **Control-plane boundary:** trusted service environment containing policy state, tenant mappings, and provider credentials.
- **Operator credential boundary:** provider credentials belong to the operator and are isolated by tenant.
- **Provider boundary:** Nosana, Voight, or a credential issuer. Their API contracts are isolated in versioned adapters and covered by provider contract tests.
- **Operator UI boundary:** authenticated, role-scoped access to tenant incidents, policies, and audit information.

---

## 5. Goals, Non-Goals, and System Guarantees

### 5.1 MVP goals

1. Accept authenticated events through a first-party ingestion API and SDK wrapper.
2. Normalize events into a stable, versioned canonical schema.
3. Deduplicate events before they affect policy state.
4. Evaluate a deliberately limited set of deterministic policies.
5. Map each agent to an operator-authorized Nosana job and/or deployment.
6. Initiate job-stop and deployment-stop actions using operator-controlled, least-privilege credentials.
7. Reconcile action results against observed Nosana state.
8. Persist a queryable incident and audit history.
9. Publish integration examples, policy templates, and an open-source SDK/CLI.

### 5.2 Explicit non-goals for the first funded release

- Replacing Nosana's compute marketplace, scheduler, or native workload lifecycle system.
- Building a full observability product, tracing UI, or general log analytics platform.
- Making enforcement decisions with an LLM.
- Supporting arbitrary policy scripts or executing user-supplied code.
- Guaranteeing a hard spend ceiling when detection is based on post-action telemetry.
- Pausing or checkpointing a running container.
- Revoking a raw private key that an agent already controls.
- Supporting every GPU provider or universal cloud control plane in the first release.
- Implementing a universal blockchain transaction authorization system in the MVP.

### 5.3 System guarantees

The system will be designed to provide the following guarantees within the limits of its telemetry and provider APIs:

- **Deterministic decisions:** the same normalized event, policy version, and evaluation state produce the same decision.
- **Deduplicated processing:** a replayed event does not create additional spend/rate counts or duplicate enforcement actions when it retains the same stable event identity.
- **Traceable enforcement:** every attempted action has a persisted decision and action record, including dry runs and failures.
- **Idempotent retries:** a retry reuses the same action identity/idempotency key rather than intentionally creating a new logical action.
- **Explicit uncertainty:** timeouts and unconfirmed provider responses are represented as `UNKNOWN` or `PARTIAL`, not silently reported as successful.
- **Least privilege:** the service uses the smallest Nosana permissions required for the configured actions.

### 5.4 Things the system does not guarantee

- It cannot undo an action already executed before telemetry is received.
- It cannot guarantee that every agent action is observed if instrumentation is missing, bypassed, delayed, or compromised.
- It cannot guarantee a strict spend ceiling using reactive telemetry alone.
- It cannot guarantee that a stop preserves process memory or application state.
- It cannot guarantee immediate credential revocation unless the issuing system enforces it.
- It cannot assume a deployment stop has terminated every child job or stopped billing without checking those outcomes.

---

## 6. High-Level Architecture

### 6.1 Deployment model

The enforcement service runs as a separate control-plane application, not inside the GPU worker/container it may need to stop. The initial implementation is a Node.js/TypeScript service backed by PostgreSQL. It can be deployed on ordinary CPU infrastructure. Nosana is used to run the GPU-backed workloads that the service monitors and controls.

The service is stateful because rolling spend totals, event-rate windows, workload mappings, policy versions, incident state, and retries require durable state.

### 6.2 Logical components

| Component | Responsibility |
|---|---|
| Ingestion API | Authenticates and accepts SDK/agent events; validates payload size and schema version |
| SDK / CLI wrapper | Assigns stable event IDs, attaches Nosana workload identity, emits heartbeat events, and optionally forwards telemetry to Voight |
| Event normalizer | Converts provider- and SDK-specific payloads into the canonical event schema |
| Identity registry | Maps tenant, agent, Nosana job address, deployment ID, and optional credential references |
| Deduplication service | Enforces uniqueness on stable producer/event identity before policy state changes |
| Policy registry/compiler | Validates policy documents and compiles them into a restricted, typed representation |
| Policy evaluator | Runs deterministic event and window-based rules against persisted state |
| Decision service | Records matched rule, severity, and selected action |
| Enforcement controller | Calls the relevant Nosana adapter or credential issuer adapter |
| Transactional outbox | Reliably queues enforcement actions in the same database transaction as the policy decision |
| Reconciliation worker | Checks provider state after action submission, timeout, or partial response |
| Heartbeat monitor | Detects missing agent heartbeats while monitoring the health of the ingestion path separately |
| Audit API and operator UI | Exposes active policies, violations, action attempts, outcomes, and incident history |

### 6.3 End-to-end flow

1. An agent emits a structured event through the first-party SDK or service ingestion API.
2. The ingestion API authenticates the producer, validates the event, records receipt time, and normalizes the payload.
3. The service deduplicates on `(tenant_id, producer_id, event_id)` and stores the event.
4. The policy evaluator loads the active policy version and relevant rolling state for the mapped agent/workload.
5. If no rule matches, the event is retained and processing ends.
6. If a rule matches, the service records the decision and an enforcement command in a transactional outbox.
7. An enforcement worker dispatches the command through the operator's authorized Nosana adapter or supported credential issuer adapter.
8. The reconciliation worker observes the resulting job/deployment/credential state.
9. The service records `CONFIRMED`, `FAILED`, `UNKNOWN`, or `PARTIAL` with evidence and timestamps.
10. The operator sees the incident and its evidence in the minimal incident interface.

### 6.4 Primary and optional ingestion paths

**Primary path: direct ingestion.** The service's own authenticated endpoint is the required MVP path. A lightweight SDK wrapper sends each event to the service and may separately forward the event to Voight. This path does not depend on a long-lived Voight read credential or an undocumented webhook.

**Optional path: Voight adapter.** Voight documents `POST /v1/events` for ingestion and `GET /v1/me/events` for event retrieval. The reviewed documentation describes dashboard JWT authentication for the read endpoint and does not document an outbound webhook. The service therefore must not depend on polling for its core operation. A Voight adapter may be enabled after a service-appropriate authentication arrangement and event-field/privacy behavior are confirmed.

The `GET` and `POST` representations must be treated as separate contracts until a live or provider-confirmed test demonstrates field parity. The adapter must normalize them into the canonical schema and preserve source event identifiers where available.

---

## 7. Event Model and Ingestion Specification

### 7.1 Canonical event envelope

Every event must include:

| Field | Type | Required | Meaning |
|---|---|---:|---|
| `schema_version` | string | Yes | Version of the canonical event schema |
| `tenant_id` | string | Yes | Operator/account namespace |
| `producer_id` | string | Yes | Stable identity of the SDK/agent event producer |
| `event_id` | string | Yes | Stable event identifier generated once by the producer |
| `event_type` | enum/string | Yes | Typed event class, such as `tool.invoked`, `transaction.confirmed`, or `agent.heartbeat` |
| `occurred_at` | RFC 3339 timestamp | Yes | Producer-reported occurrence time |
| `received_at` | RFC 3339 timestamp | Service | Time the service accepted the event |
| `agent_id` | string | Yes | Canonical operator or agent identity |
| `nosana_job_address` | string | Conditional | Job account address when mapped |
| `nosana_deployment_id` | string | Conditional | Deployment ID when applicable |
| `tool_name` | string | Conditional | Normalized tool/action identifier |
| `transaction` | object | Conditional | Network, asset identifier, atomic amount, signature, and outcome |
| `metadata` | object | No | Bounded, non-secret extension fields |

The production schema must define maximum lengths, accepted enum values, timestamp tolerances, payload-size limits, and field-level validation. Unknown top-level fields should be rejected or explicitly handled through schema versioning; arbitrary metadata must be size-limited and must never be treated as trusted executable input.

### 7.2 Transaction amount representation

Amounts must not be accumulated using binary floating-point arithmetic. The canonical representation uses an integer/decimal string in atomic units plus an asset identity that includes the network and token mint/contract address. A token symbol such as `USDC` is not a globally unique asset identifier.

The event model must distinguish at least:

- `pending` or observed/submitted transaction;
- `confirmed`/settled transaction;
- `failed` transaction.

The MVP spend rule should use confirmed, attributable transaction amounts by default. A separate reservation/pending-exposure rule can be added when pending amounts are reliable and normalized. Failed events must not be counted as completed spend. Where event data is only self-reported by the agent, the operator must be told that the metric is agent-reported rather than independently chain-verified.

### 7.3 Event identity and deduplication

Deduplication happens before policy evaluation. The primary uniqueness constraint is `(tenant_id, producer_id, event_id)`.

- The SDK generates an event ID once and retains it across retries.
- A wrapper forwarding an event to more than one destination preserves the same producer event ID in the source metadata where allowed.
- Events read from Voight use the source event ID when available and are mapped to the same canonical producer identity where that mapping is unambiguous.
- If the same logical event arrives by two paths but no common stable identifier exists, the service must not silently assume that it can reliably deduplicate it. The adapter must either provide a stable cross-path key or mark the event as potentially duplicated and exclude it from double-count-sensitive aggregates until resolved.

Voight ingestion retry behavior described in the reviewed material is not relied on for idempotency; deduplication is enforced in this service.

### 7.4 Identity mapping

The registry maps:

`tenant_id + agent_id -> Nosana job address + optional deployment ID + optional credential references`.

Nosana documentation describes `NOSANA_ID` as an environment value available to a job. The Voight Nosana integration documents workload correlation metadata, including a job identifier. These can be used by the SDK/wrapper to populate identity fields, but the service must validate the exact field semantics against the SDK version used in the build. Where automatic mapping is unavailable, the operator registers the mapping during onboarding. `DEPLOYMENT_ID` availability is strategy/deployment-specific and must not be assumed for every job. [N10][N11]

### 7.5 Authentication and transport

- All service endpoints use TLS.
- SDK producers authenticate using tenant-scoped credentials or signed requests.
- Requests include timestamps/nonces or equivalent replay controls where a signed-request scheme is used.
- API credentials are scoped to one tenant/producer and are rotatable.
- The service rejects unknown tenants, unmapped workload actions, invalid signatures, stale timestamps, and oversized payloads.
- Secrets must not be placed in event metadata or audit payloads.

---

## 8. Deterministic Policy Engine

### 8.1 Design principles

The engine is deterministic and has no LLM in the enforcement decision path. Policies are expressed in YAML or JSON, validated against a versioned schema, compiled into a typed policy representation, and evaluated using a restricted set of operators and fields.

The engine must not evaluate arbitrary JavaScript, shell commands, SQL fragments, or user-defined code. Conditions are data, not executable expressions.

### 8.2 Initial rule families

1. **Spend threshold:** sum confirmed amounts for one precisely identified asset over a defined window.
2. **Forbidden action/tool:** match an exact normalized tool/action name or an explicitly defined allow/deny set.
3. **Rate limit:** count matching events over a defined time window.
4. **Heartbeat stale:** detect the absence of an expected heartbeat after interval plus grace period.

### 8.3 Illustrative policy document

The following is a schema-level example. The asset mint/address and agent identity are placeholders and must be replaced with real operator configuration.

```yaml
api_version: policy.nosana.example/v1
policy_id: trading-agent-safe
version: 1
scope:
  tenant_id: operator-001
  agent_id: trading-agent-01
rules:
  - rule_id: hourly-usdc-threshold
    description: Stop the job after confirmed spend exceeds the configured hourly threshold.
    when:
      event_type: transaction.confirmed
      aggregate:
        function: sum
        field: transaction.amount_atomic
        window: PT1H
        filter:
          network: solana
          asset_mint: "<USDC_MINT_ADDRESS>"
    condition:
      operator: gt
      value_atomic: "50000000"
    action:
      type: stop_job

  - rule_id: forbidden-tools
    description: Stop when a prohibited tool invocation is observed.
    when:
      event_type: tool.invoked
      field: tool_name
      operator: in
      values:
        - export_private_key
        - disable_logging
    action:
      type: stop_job

  - rule_id: tool-rate-limit
    description: Stop the deployment when the configured tool rate is exceeded.
    when:
      event_type: tool.invoked
      aggregate:
        function: count
        field: event_id
        window: PT1M
        filter:
          tool_name: "*"
    condition:
      operator: gt
      value: 10
    action:
      type: stop_deployment
```

This example is illustrative, not a finalized schema contract. The actual schema must be versioned and validated by tests before release.

### 8.4 Policy evaluation semantics

- Each event is evaluated against the active policy version that applies at its processing time; the decision record stores that policy version.
- Time-window calculations use a documented time basis. The MVP stores both `occurred_at` and `received_at`, uses service receipt time for operational windowing unless the operator explicitly selects event time, and records late/out-of-order events.
- Late events must not silently rewrite past enforcement decisions. The policy engine records whether the event was late and applies a defined late-arrival rule.
- Each aggregate is tenant- and agent-scoped; data from one tenant cannot affect another tenant's thresholds.
- Decimal/integer arithmetic is used for amounts.
- Event ordering and concurrent processing for the same agent are serialized or otherwise made concurrency-safe for window-based rules.
- Missing or malformed fields do not evaluate as zero or false by default. The rule result is `INSUFFICIENT_DATA` or a configured policy outcome, and the audit record explains why.
- A policy can specify `dry_run` during testing. Dry-run decisions are fully audited but do not dispatch enforcement.

### 8.5 Spend policy boundary

A reactive spend policy is a **threshold-triggered mitigation**, not a guaranteed hard cap. If a transaction pushes the aggregate above the threshold, the service can only react after the relevant event arrives and is evaluated. The next action may already be in flight. Strict prevention requires a separate pre-execution authorization gate, transaction signer policy, or spend-reservation mechanism. That capability is a future extension and is not claimed in the MVP.

### 8.6 Financial Aggregation Semantics

Financial policies require explicit transaction lifecycle semantics. This subsection is normative for the spend rule family and is covered by the tests in Section 17.

- A **pending** transaction **reserves** budget so that multiple pending transactions cannot each spend the same available balance.
- A **successful** transaction **commits** the expenditure.
- A **failed** transaction **releases** the reservation.
- A later lifecycle event **updates** the transaction's state; it does not count as a second independent transaction.
- The **transaction correlation identifier** associates lifecycle updates. Pending, success, and failed observations of the same transaction share that correlation ID but carry distinct event IDs.
- Amounts are represented using **decimal-safe arithmetic** (decimal strings at the API boundary, `NUMERIC` in PostgreSQL) and canonical asset identity.
- **Token symbols alone are not accepted as unique asset identifiers.** The asset identity is the network plus the token mint/contract address.

**Version 1 scope.** Version 1 enforces **per-asset** limits. If a policy is denominated in USD across multiple assets, an explicit, timestamped price source and stale-price behavior must be designed separately. Multi-asset USD aggregation is outside the initial release and is added only with a defined price-oracle adapter, timestamping, stale-price policy, and valuation tests.

**Policy declaration requirement.** Every spend rule must state whether it evaluates pending-plus-successful **reserved exposure** or **settled successful spend**. For a safety-oriented cap, pending transactions should normally reserve budget until they settle or fail.

---

## 9. Enforcement Controller

### 9.1 Supported actions

| Internal action | Purpose | Provider | MVP position |
|---|---|---|---|
| `STOP_JOB` | Terminate/delist one mapped job | Nosana Jobs API / SDK | Core |
| `STOP_DEPLOYMENT` | Stop a mapped deployment rather than only one child job | Nosana deployment API / SDK | Core after integration validation |
| `REVOKE_CREDENTIAL` | Revoke an issuer-managed delegated/session credential | Operator-supplied adapter | Interface and reference adapter; live issuer integration only where a real issuer is available |

> **UNRESOLVED — credential scope.** The exact API scope required to stop a job is not yet verified. The reviewed Nosana documentation identifies `jobs:write` as the permission for creating, extending, and stopping jobs. At least one secondary source suggests `wallet:sign` may also be required for on-chain job termination. This is validation item V-01 in Section 21 and must be resolved by a live integration test before the grant application states either scope as fact. If `wallet:sign` proves necessary, the security narrative in Section 12.1 must be revised and the trust model disclosed to operators before Milestone 2.

### 9.2 Job stop

Nosana's Jobs API documentation shows a job stop operation. The reviewed API-scope documentation identifies `jobs:write` as the permission for creating, extending, and stopping jobs (subject to the UNRESOLVED note above). [N2][N4]

Illustrative SDK usage:

```ts
const result = await client.api.jobs.stop(jobAddress, { idempotencyKey });
```

The implementation must pin and test the SDK/API version used by the release. It must handle provider outcomes including a running job ending, a queued job being delisted, or an already-terminal job. A transaction signature may be absent for some outcomes; the audit schema therefore permits a null transaction reference.

After submission, the service checks the job's observed state. It does not mark an action `CONFIRMED` merely because the API request returned successfully. A queued job may transition directly to a stopped state without an intermediate running state. The implementation should use the SDK's typed state constants (for example, `JobState.STOPPED`) rather than hard-coded numeric values.

### 9.3 Deployment stop

The Nosana deployment documentation exposes deployment retrieval and stop management. The reviewed material indicates a deployment lifecycle with stopping/stopped states. [N3]

Illustrative SDK usage:

```ts
const deployment = await client.api.deployments.get(deploymentId);
await deployment.stop();
```

The system must separately verify:

1. the deployment reaches its expected terminal/stopped state;
2. all child jobs that should have stopped are no longer running;
3. no replacement job is launched by the tested deployment strategy; and
4. compute/billing behavior is consistent with the operator's expected outcome, based on provider-observable evidence.

The design must not claim that deployment stop always terminates every child job or stops billing until those facts have been established through official documentation or reproducible integration tests. If the deployment stops but one or more child jobs remain active, the system records `PARTIAL` and uses separately authorized child-job stops only if that behavior is supported and tested.

A stop is not a pause or checkpoint. Restarting a deployment may create new jobs; it does not restore arbitrary container memory. The operator's inspection evidence is the event store and audit record, not preserved process state.

### 9.4 Deployment strategy handling

The initial implementation explicitly tests the supported strategies used by the pilot. A stopped child job in a scheduled/repeating strategy may be recreated on a later schedule; therefore a policy that intends to halt the service must target the deployment, not only one job. This behavior is an integration test requirement, not an assumption to encode without evidence.

The `INFINITE` strategy was identified as coming soon in the reviewed Nosana material and is excluded from the MVP compatibility promise until Nosana exposes it and the project tests it. [N12]

### 9.5 Credential revocation

Credential revocation is not a native Nosana or Voight action in this design. It is an adapter interface supplied by the operator and connected to the system that issued a delegated/session credential, such as a session-key manager or wallet-policy service.

The controller stores only a credential reference/identifier and the issuer mapping required to request revocation. It must not collect or store a raw private key. A raw private key already controlled by an agent cannot be remotely revoked by this service. Revocation only works when the issuer or authorization system can invalidate the credential and enforce that invalidation.

### 9.6 Permission model

Each operator supplies credentials for workloads owned by that operator/account. The service does not assume cross-account or third-party delegated control of arbitrary Nosana jobs.

The initial permission target is:

- `jobs:write` for job stop;
- `deployments:write` for deployment stop;
- the minimum read permissions required to inspect job/deployment state, as verified against the exact API calls and scope model.

Subject to the UNRESOLVED note in Section 9.1, the reviewed material does not identify a requirement for `wallet:sign` on the documented job-stop path. The implementation must avoid requesting broader scopes than the resolved endpoint contract requires. Scope definitions should be rechecked against the current official page before release. [N4]

---

## 10. Enforcement Reliability and State Model

### 10.1 Transactional outbox

The policy decision and the corresponding outbox command are committed in one PostgreSQL transaction. This prevents a crash between recording a violation and queuing its action from silently losing the enforcement command.

**Processing sequence:**

1. Validate and persist the event.
2. Acquire the per-agent/workload evaluation lock.
3. Evaluate the applicable policy versions and aggregates.
4. Persist the decision and incident.
5. Persist the enforcement operation in the outbox.
6. Commit the transaction.
7. A worker claims the outbox row using a lease/locking mechanism.
8. The worker calls the provider adapter.
9. The worker stores the submission response and provider request metadata.
10. A confirmation worker or the same worker polls provider state.
11. The operation and incident are advanced to their observed states.

The worker uses exponential backoff with bounded retries and a dead-letter/needs-operator state after repeated failure. Retry limits and polling intervals are configuration values recorded with the operation. The system distinguishes transient network failure, authorization failure, invalid workload mapping, provider rejection, and unknown outcome.

### 10.2 Action state machine

| State | Meaning |
|---|---|
| `PENDING` | Decision recorded; command awaits dispatch |
| `DISPATCHED` | Request sent to the provider/adapter |
| `CONFIRMED` | Independent state check confirms the requested outcome |
| `FAILED` | Provider/adapter returned a definitive failure or reconciliation proves the action did not occur |
| `UNKNOWN` | Timeout or ambiguous response; outcome is not yet known |
| `PARTIAL` | Some intended targets/states changed, but the full enforcement objective is not confirmed |

Every transition is timestamped and appended to the enforcement history. A terminal state is not overwritten; a later reconciliation creates a subsequent transition record with the new evidence.

### 10.3 Retry and idempotency

An enforcement action gets a stable internal action ID and an idempotency key generated once. The key is persisted and reused for every retry of that logical action. The implementation should use the Nosana SDK's `generateIdempotencyKey()` helper if the pinned SDK version exposes it and the provider contract supports the key in the required call. [N13]

For Nosana operations, the adapter uses `generateIdempotencyKey()` from the pinned `@nosana/kit` package. The same stored key is supplied to the stop call after transient errors or worker recovery. The service never generates a replacement key merely because an HTTP response timed out.

Before retrying an operation with an unknown outcome, the worker queries the provider state. If the provider already reflects the desired state, the operation advances to `CONFIRMED`. Otherwise, the worker retries with the original key under the configured retry policy. For provider operations that do not support idempotency keys, the adapter uses state reconciliation and records the provider's retry semantics explicitly.

A timeout is not treated as proof that the provider failed to execute the action. The reconciliation worker first checks current state. It retries only according to the provider's idempotency and current-state behavior.

The service guarantees durable at-least-once dispatch and idempotent/reconciled operations where supported. It does not claim a distributed atomic transaction across PostgreSQL and an external provider API.

### 10.4 Concurrency controls and recovery

Events that affect the same tenant/agent/window must be evaluated in a serializable or equivalent concurrency-safe manner. The implementation must prevent two simultaneous event handlers from both reading the same old aggregate and independently creating duplicate or inconsistent decisions.

Events for the same tenant/agent/workload scope are evaluated under a PostgreSQL transaction and per-agent/workload advisory lock. This serializes stateful aggregate updates and prevents concurrent spend events from both evaluating against the same stale total.

Each decision records: policy ID and immutable version, rule ID, engine version, triggering event ID(s), aggregate values and window boundaries used, missing-data result if applicable, decision timestamp, result and selected action. This makes the decision reproducible from the stored inputs.

On restart, workers reclaim expired outbox leases and reconcile operations in `SUBMITTED`, `CONFIRMING`, or `UNKNOWN` states by querying provider state before issuing another action. This handles the case where the external operation succeeded but the service crashed before persisting the response.

### 10.5 Incident State Machine

A policy match creates an incident. The incident lifecycle is distinct from the enforcement-action lifecycle in Section 10.2: one incident may produce one or more enforcement actions, and an incident can be resolved while its enforcement action remains `CONFIRMED` in history.

Incident states:

| State | Meaning |
|---|---|
| `OPEN` | Violation recorded; response not yet completed |
| `ACKNOWLEDGED` | Operator has reviewed the incident |
| `ENFORCEMENT_PENDING` | Enforcement operation persisted and queued |
| `ENFORCING` | Worker is executing the operation |
| `CONTAINED` | Required enforcement has been confirmed |
| `PARTIALLY_CONTAINED` | Only part of the requested response was confirmed |
| `FAILED` | Enforcement failed and no successful fallback was confirmed |
| `RESOLVED` | Operator or automated workflow has closed the incident with a recorded reason |

**Grouping rules.** Multiple matching events may be grouped under one open incident when they represent the same rule and workload condition. Incident grouping must not suppress distinct enforcement operations that are required to stop a newly created workload (for example, a scheduled deployment recreating a child job).

**Acknowledgement does not cancel enforcement.** Marking an incident `ACKNOWLEDGED` records operator review only. If an operator is permitted to suppress or cancel a pending action, that permission must be explicit, restricted to authorized roles, and fully audited with the operator identity, reason, and before/after state.

**Closure.** Moving an incident to `RESOLVED` requires a recorded reason. Automated closure is permitted only when the underlying condition is objectively cleared (for example, the workload is confirmed terminated and no new matching events arrive within the configured window). Manual closure records the operator identity and reason in the audit log.

---

## 11. Persistence and Audit Model

PostgreSQL is the source of truth for event history, policy versions, workload mappings, enforcement state, and audit evidence.

### 11.1 Core logical tables

| Table | Purpose |
|---|---|
| `tenants` | Operator/account namespaces and tenant settings |
| `agents` | Agent identities, ownership, and lifecycle status |
| `workloads` | Nosana job/deployment mappings and strategy metadata |
| `producers` | SDK producer identities, credentials, and last-seen metadata |
| `events` | Canonical normalized event records and source identifiers |
| `event_deduplication` | Unique producer/event identity keys |
| `policies` | Policy identity, owner, enabled state, and current version |
| `policy_versions` | Immutable policy snapshots used for evaluation |
| `policy_decisions` | Matched/non-matched/insufficient-data decisions and evidence |
| `enforcement_actions` | Logical action IDs, action state, provider references, and idempotency keys |
| `enforcement_attempts` | Individual dispatch attempts and responses |
| `outbox` | Pending durable commands for enforcement workers |
| `credentials` | Opaque external credential references and issuer/adapter metadata; no raw private keys |
| `audit_events` | Append-oriented incident and state-transition evidence |

The final physical schema may combine tables where appropriate, but tenant scoping, unique event identity, policy version snapshots, and the action state machine are mandatory concepts.

### 11.2 Audit requirements

Each incident/enforcement record includes:

- tenant, agent, job address, and deployment ID where applicable;
- triggering canonical event ID and its source;
- event occurrence and service receipt timestamps;
- policy ID and exact policy version;
- matched rule ID and normalized evaluation evidence;
- action type and dry-run flag;
- stable action ID and idempotency key;
- provider response/outcome and transaction reference where present;
- state-confirmation result and evidence;
- all dispatch, retry, timeout, and reconciliation timestamps;
- operator identity for manual policy changes or manual override actions.

The database should enforce application-level append-only behavior for incident and transition records by restricting update/delete permissions. If cryptographic tamper evidence is required, a hash chain or external immutable archive can be added and documented separately. The MVP must not call a normal database table cryptographically immutable or WORM storage.

---

## 12. Security, Privacy, and Operational Controls

### 12.1 Credential security

- Tenant credentials are scoped and rotatable.
- Nosana API keys are supplied by the workload owner/operator and limited to the required permissions.
- Secrets are stored encrypted using a managed secret store/KMS or are injected at runtime; plaintext secrets must not be written to event rows, logs, or audit evidence.
- Raw private keys are not collected, stored, or transmitted by the enforcement service.
- Credential adapters store opaque references and issuer metadata only.

If validation item V-01 resolves in favor of `wallet:sign`, this section must be updated to disclose the broader signing authority required and the additional trust model that accompanies it.

### 12.2 Tenant isolation

Every database query and policy evaluation is scoped by `tenant_id`. Authorization checks must be applied at the API boundary and in service-layer resource access. Tests must attempt cross-tenant event injection, policy access, and workload termination and confirm that all are rejected.

### 12.3 Ingestion security

- TLS for all network endpoints.
- Authentication per producer/tenant.
- Request-size and rate limits.
- Timestamp/nonce checks or equivalent replay controls.
- Schema validation and bounded metadata.
- No execution of event metadata or policy strings as code.
- Redaction of credentials and sensitive values from logs.

### 12.4 Failure policy

The system distinguishes an agent heartbeat failure from an ingestion-service or database outage. A transport outage must not automatically be interpreted as proof that every monitored agent is malicious or dead. Fail-open/fail-closed behavior is an explicit per-policy/operator choice; the MVP should default to raising an incident without automatic stop when the enforcement service itself cannot establish telemetry integrity.

### 12.5 Privacy and retention

The system stores only fields required for identity mapping, policy evaluation, incident review, and the operator's configured retention period. Free-form metadata is bounded and redacted. The first release should document retention defaults, export/delete workflows, access control, and the data passed to optional Voight integrations.

---

## 13. Heartbeat and Staleness Monitoring

The SDK emits a heartbeat at a configurable interval. The service records the last valid heartbeat per producer/agent and detects staleness when the expected interval plus grace period is exceeded.

Heartbeat handling requires three separate signals:

1. **Agent heartbeat:** the agent is reporting that it is alive.
2. **Ingestion health:** the service endpoint and queue/database are accepting events.
3. **Workload state:** Nosana reports whether the job/deployment is active/stopped.

The service must not infer an agent failure solely from missing events while its own ingestion path is unhealthy. A stale-heartbeat incident records the last heartbeat, expected interval, grace period, and health state of the ingestion service. Automatic stop is enabled only by an explicit policy.

---

## 14. Operator Interface and Developer Experience

The first release is an incident/policy interface, not a broad observability dashboard.

### 14.1 Required operator views

- **Active policies:** list, version, enabled/disabled state, scope, and dry-run/active status.
- **Recent violations:** event, rule, timestamp, agent, workload, selected action, and incident state.
- **Enforcement history:** action attempts, retries, provider responses, confirmed/unknown/partial result, and evidence.
- **Workload mapping:** agent-to-job/deployment mapping and credential adapter references.
- **Integration health:** last received event/heartbeat, ingestion status, and optional Voight adapter status.

### 14.2 SDK and CLI

The open-source package should provide:

- typed event definitions and schema validation;
- stable event ID generation and retry behavior;
- Nosana workload identity helpers;
- heartbeat helper;
- policy-validation command;
- dry-run/replay utility;
- example integration for a Nosana agent.

The SDK should be small enough to add to an existing agent without adopting a new agent framework.

### 14.3 Policy templates

The first template set should include:

1. **Budget-limited research agent:** confirmed-spend threshold and warning threshold.
2. **Rate-limited scout:** per-minute event/tool limit and deployment stop action.
3. **Restricted trading agent:** prohibited tool names, transaction amount monitoring, and optional delegated-credential revocation adapter.

Templates are examples, not security certifications. Operators must review them before enabling enforcement.

---

## 15. GPU Usage Plan for Nosana

### 15.1 Honest compute positioning

The policy engine, API, and PostgreSQL-backed control plane are CPU/network workloads. The project will not claim that these components require GPU acceleration. Nosana GPU credits will instead be used to deploy and run the reference autonomous workloads that the service protects, and to execute repeatable end-to-end enforcement tests under real Nosana lifecycle conditions.

This makes the compute relationship direct and demonstrable: the project will use Nosana to run the actual GPU-backed workloads being monitored, not merely to host a marketing demo.

### 15.2 The workload-multiplier argument

The grant-fit case does not rest solely on the validation GPU-hours consumed during the pilot. The stronger and more honest argument is a **workload multiplier**: every agent that this service protects is a GPU workload that stays running longer because the operator is not forced to manually kill it out of fear of runaway spend, prohibited actions, or silent failures. Operators currently mitigate risk by running agents in short bursts, killing them preemptively, or refusing to deploy them unattended at all. Automated, deterministic containment removes that inhibition. The 30 GPU-hours below are the validation cost that proves the mechanism works; the ecosystem value is the GPU-hours that operators gain by trusting their agents to run unattended. This is a hypothesis to test with early adopters, not a claim of measured demand, and the pilot report should report both the validation cost and any adopter-reported runtime extension.

### 15.3 Proposed pilot workload matrix

The following is a proposed pilot target, not historical usage or a measured forecast. One GPU is assumed per workload instance for planning; actual GPU-hours will be calculated from the GPU allocation and runtime returned by the Nosana workload records.

| Reference workload | GPU-backed activity | Enforcement scenarios | Planned runtime target |
|---|---|---|---:|
| Model-assisted research agent | GPU-backed model inference used during research/tool workflows | spend threshold, excessive tool rate, heartbeat loss | 10 workload-hours |
| Vision/media agent | GPU-backed image or media-generation task invoked by an autonomous agent | forbidden tool, repeated action, job termination | 10 workload-hours |
| Batch analysis agent | GPU-backed inference/analysis with repeated jobs or scheduled execution | deployment stop, child-job reconciliation, recovery/restart behavior | 10 workload-hours |
| **Initial pilot target** | **Three reference workloads** | **End-to-end tests across job and deployment lifecycle** | **30 workload-hours** |

If each workload consumes one GPU for its full planned runtime, the initial target is **30 GPU-hours**. The actual calculation is:

`GPU-hours = sum(GPU count allocated to each workload × measured runtime hours)`

The application must label 30 GPU-hours as a proposed pilot target, not as existing use or a commitment already achieved. Before submission, validate that the selected Nosana GPU types, deployment patterns, and grant credits support the proposed workloads. If the chosen workloads use more than one GPU or different runtime, recalculate the target from actual deployment configuration. The GPU-credit portion of the grant should be costed at current market rates and requested as a line item.

### 15.4 How GPU use demonstrates ecosystem value

- Each reference agent performs real GPU-backed work on Nosana.
- The service maps its events to an actual Nosana job/deployment.
- Policy violations are triggered during real workload execution.
- The service calls Nosana's authorized lifecycle API and checks the resulting state.
- Test evidence reports workload count, GPU type, actual runtime/GPU-hours, event volume, incident count, enforcement result, and any partial/failed outcomes.

The central compute metric is not an unsupported promise that policy enforcement will automatically increase total marketplace demand. It is the measured amount of Nosana GPU workload used to validate the integration and the number of GPU-backed workloads protected during the pilot. Longer-term demand expansion is a hypothesis to test with adopters.

---

## 16. Grant-Aligned Milestone Roadmap

The proposal should be funded against demonstrable acceptance criteria. The milestones below align the technical work to a practical end-to-end demo. Allocation percentages are planning suggestions only and are not represented as Nosana program rules.

### Milestone 1 — Core ingestion, deterministic policies, and dry-run evidence

**Deliverables**

- TypeScript service skeleton and PostgreSQL schema.
- Authenticated direct ingestion API and typed SDK event wrapper.
- Canonical event schema, producer identity, stable event IDs, and deduplication.
- Agent-to-Nosana job/deployment mapping.
- Deterministic policy compiler/evaluator for spend threshold and forbidden-tool/rate rules.
- Dry-run decision engine and audit history.
- Unit/integration test fixtures and a policy validation CLI.

**Acceptance criteria**

1. Valid events are accepted, normalized, persisted, and associated with the correct tenant/agent.
2. Replaying the same event ID does not increase rolling aggregates or create a second logical action.
3. Policy decisions are reproducible from event, policy version, and evaluation state.
4. Amount aggregation uses exact integer/decimal arithmetic and an asset identity, not token symbol alone.
5. Missing or invalid fields produce an explicit insufficient-data result rather than an implicit zero.
6. Dry-run violations produce complete audit records and no live Nosana stop request.
7. Automated tests cover ordering, duplicate events, malformed payloads, and concurrent events for one agent.

**Demonstration**

A GPU-backed reference agent running on Nosana emits events that cross a configured policy threshold. The service detects the breach and records the exact rule and evidence in dry-run mode.

### Milestone 2 — Live job enforcement on Nosana

**Deliverables**

- Nosana job adapter using a pinned `@nosana/kit` version.
- Operator-supplied least-privilege credential setup.
- Stable action IDs and idempotency key handling.
- Transactional outbox and retry/reconciliation worker.
- Live `STOP_JOB` flow and post-action state verification.
- End-to-end demo using a GPU-backed reference agent.

**Acceptance criteria**

1. The configured policy violation produces one logical enforcement action.
2. The service calls the job-stop API using the operator's authorized account and required scope (subject to V-01 resolution).
3. A retry reuses the same action/idempotency identity.
4. The service checks the observed job state and records `CONFIRMED`, `FAILED`, or `UNKNOWN` accurately.
5. The incident record includes trigger event, policy version, matched rule, Nosana response, transaction reference where present, and state-confirmation evidence.
6. A provider timeout is reconciled before an additional stop attempt is made.

**Demonstration**

A running Nosana job performs a configured forbidden action or crosses a configured threshold. The service detects it, calls the Nosana stop operation, confirms the resulting job state, and displays the complete incident record.

### Milestone 3 — Deployment controls, heartbeat, and security hardening

**Deliverables**

- Deployment stop adapter.
- Child-job reconciliation and explicit `PARTIAL` result handling.
- Heartbeat/staleness monitor with independent ingestion-health checks.
- Credential-revocation adapter interface and one reference/test adapter; production issuer integration only where an actual supported issuer is available.
- Tenant isolation, credential handling, rate limits, and failure-injection tests.
- GPU pilot workload matrix completed and actual GPU-hours reported.

**Acceptance criteria**

1. The service initiates a deployment stop for a configured policy violation.
2. The service checks deployment state and each relevant child job; it does not assume all work stopped from a deployment-level response alone.
3. The service tests a scheduled/repeating deployment pattern and documents whether stopped jobs are recreated.
4. `INFINITE` strategy is excluded unless released and validated by the time of the test.
5. Agent heartbeat staleness is detected without conflating ingestion outage with agent failure.
6. Credential revocation tests prove only an issuer-managed test credential is invalidated; raw private-key revocation is not claimed.
7. Cross-tenant authorization tests reject attempts to read policies or stop workloads outside the tenant scope.
8. The pilot report records actual workload IDs, GPU type/count, runtime, GPU-hours, and enforcement outcomes.

### Milestone 4 — Operator experience, open-source release, and ecosystem integration

**Deliverables**

- Minimal operator UI: active policies, recent incidents, enforcement history, integration health.
- CLI for validating policies and replaying event fixtures.
- Three documented policy templates.
- Quickstart and integration guide for a Nosana agent.
- Public source repository, license, issue tracker, and versioned release.
- End-to-end demonstration video and benchmark/test report.
- Optional Voight adapter if service authentication and payload semantics are confirmed.

**Acceptance criteria**

1. A new operator can deploy the reference integration using the published guide.
2. Policy templates pass schema validation and have documented assumptions.
3. The public repository contains automated tests and a reproducible demo path.
4. The demo shows event capture, policy match, action, state confirmation, and audit evidence.
5. Optional Voight integration is documented as optional and does not become a runtime dependency of the core service.

---

## 17. Test and Validation Strategy

### 17.1 Unit tests

- Canonical schema validation.
- Stable event ID and deduplication behavior.
- Policy compilation and validation.
- Spend aggregation and asset identity.
- Window boundaries, late events, and failed/pending transaction semantics.
- Forbidden-tool and rate-limit evaluation.
- Heartbeat grace-period evaluation.
- Action-state transitions.

### 17.2 Integration tests

- Direct ingestion from a real reference agent.
- Nosana job creation and stop through the selected SDK/API version.
- State confirmation through the official API/SDK.
- Deployment stop and child-job reconciliation.
- Scheduled strategy behavior after a child-job stop.
- Idempotency and ambiguous timeout behavior.
- Optional Voight event normalization and authentication, if enabled.
- Credential revocation against a test issuer adapter.

### 17.3 Failure-injection tests

- Duplicate event delivery.
- Out-of-order and late events.
- Database failure between event intake and decision processing.
- Worker crash after outbox enqueue and before dispatch.
- Timeout after provider accepted an action.
- Provider API error or permission failure.
- Deployment stopped while a child job remains active.
- Ingestion outage while agent heartbeats are expected.

### 17.4 Security tests

- Tenant-isolation tests.
- Replay and forged-event tests.
- Credential leakage checks in logs and audit data.
- Policy injection and malformed YAML/JSON tests.
- Authorization checks for job/deployment operations.
- Secret rotation and revocation tests.

### 17.5 Performance reporting

No throughput or latency target should be claimed before measurement. The benchmark report will measure event ingestion rate, policy evaluation latency, database write latency, queue delay, enforcement dispatch latency, reconciliation time, and behavior under duplicate/reordered events. Provider stop latency is reported separately from internal service latency.

---

## 18. Risks and Mitigations

| Risk | Why it matters | Mitigation |
|---|---|---|
| GPU-use objection | Control plane itself is not GPU-heavy | Run actual GPU-backed reference agents on Nosana; report measured GPU-hours and workload count honestly; lead with the workload-multiplier argument in Section 15.2 |
| Voight overlap | Adjacent grant recipient has an agent-observability product | Define the product boundary as deterministic enforcement and incident response; use Voight as optional telemetry input; do not claim a partnership |
| Credential scope ambiguity (V-01) | If `wallet:sign` is required, the least-privilege narrative weakens materially | Resolve by live test before submission; if broader scope is required, disclose the trust model explicitly and restrict enforcement actions to operator-approved scopes |
| Broad policy scope | Universal policy engines can expand indefinitely | Limit MVP to spend thresholds, forbidden tools, rate limits, and heartbeat staleness |
| Reactive spend limits | Spend may exceed a threshold before event delivery and stop | Describe it as post-event mitigation; reserve pre-execution authorization for future work |
| Event incompleteness | Missing or fabricated telemetry can cause false decisions | First-party SDK, authentication, identity mapping, explicit trust levels, and provider/chain verification where available |
| Deployment-stop ambiguity | Deployment state may not prove every child job stopped | Reconcile child jobs and report partial enforcement; test actual compute/billing behavior |
| Retry ambiguity | A timeout can occur after the provider accepted the action | Transactional outbox, stable idempotency identity, current-state reconciliation |
| Credential revocation limitations | Not every credential issuer supports revocation | Adapter contract and test issuer; never claim raw private-key revocation |
| Team credibility | Reviewers may not see evidence of delivery capacity | Provide actual repositories, demos, test reports, architecture ownership, relevant experience, and named responsibilities (see Section 19) |
| No prototype at application time | Proposal may appear speculative | Build a small CLI/API integration that can stop a test Nosana job before or during the grant application |

---

## 19. Team and Evidence Requirements

This document does not invent degrees, employment history, audit credentials, or prior partnerships. The final application must contain accurate team information and links that reviewers can verify.

### 19.1 Required team fields

- Team/founder name and role.
- Relevant systems engineering experience.
- TypeScript/Node.js and PostgreSQL experience.
- Solana/Nosana SDK/API experience, supported by code or a demo.
- Security and credential-management experience, supported by prior work or a clearly scoped external review plan.
- AI/agent integration experience, supported by a working sample or repository.
- Public repositories, shipped projects, test reports, technical writing, or other verifiable evidence.

### 19.2 Demonstrated evidence (to be completed before submission)

This section must be filled in only after the prototype integration described in Section 20.3 has been executed. It is expected to include:

- **Live scope test result (V-01):** outcome of the `jobs:write`-only vs `wallet:sign`-required integration test, including the recorded terminal session or log extract.
- **Prototype artifact:** a link to the public repository containing at minimum the ingestion endpoint, the deterministic policy evaluator, and a working `jobs.stop()` call against a test Nosana job.
- **Recorded end-to-end demo:** a short screen recording or transcript showing the closed loop (event → policy match → stop → state confirmed).
- **Pilot evidence (post-award):** the GPU pilot report referenced in Section 15.4, added during Milestone 3.

If none of these artifacts exist at submission time, state that explicitly and make their production the first milestone. Do not imply they exist.

### 19.3 Evidence hierarchy

Strongest evidence for a grant reviewer:

1. A working Nosana CLI/API prototype that stops a test workload.
2. A reproducible end-to-end demo with logs and state verification.
3. Public source code and automated tests.
4. Prior systems projects with accessible code, architecture notes, or test evidence.
5. Relevant professional background and references.

Do not write "expert in networking, security, and AI" without specific evidence. Use concrete artifacts and define any skill gaps honestly.

---

## 20. Grant Application Strategy

### 20.1 Recommended positioning

Present the project as **Nosana workload policy enforcement infrastructure**, not as a generic security platform or a generic observability dashboard.

Lead with this sentence:

> Nosana provides decentralized GPU compute and workload lifecycle primitives. This project adds a deterministic policy and incident-response layer that converts agent telemetry into authorized, verifiable workload actions, helping builders operate autonomous workloads with clearer limits and an auditable response path.

### 20.2 What the proposal must prove

- A real problem for Nosana workload operators.
- A clearly differentiated function relative to Nosana lifecycle APIs and Voight observability.
- A narrow and feasible MVP.
- Direct use of Nosana GPU workloads during integration and pilot validation.
- A working demonstration that reaches a real stop action and verifies the outcome.
- Open-source deliverables and an integration path usable by other builders.
- A team capable of delivering the milestones, supported by evidence.

### 20.3 Reviewer objections and responses

**"The project itself does not run on GPUs."**
Correct: the control plane is CPU/network-oriented. The project will use Nosana GPU credits to deploy and run GPU-backed reference agents that the control plane monitors and controls. The pilot targets three workload classes and 30 workload-hours initially, subject to the selected GPU allocation. The project reports actual GPU-hours from Nosana workload records and leads with the workload-multiplier argument in Section 15.2.

**"This overlaps with Voight."**
Voight is treated as an observability/identity/telemetry integration. The proposed service owns deterministic policy evaluation and enforcement orchestration. It can consume or forward events through compatible adapters, but it does not require Voight and does not claim a partnership or exclusivity.

**"The policy scope is too broad."**
The funded MVP is limited to confirmed-spend thresholds, explicit forbidden-tool rules, event-rate limits, and heartbeat staleness. Universal policy languages, broad compliance controls, and multi-provider orchestration are out of scope.

**"You cannot enforce a hard spend cap reactively."**
Agreed. The MVP provides threshold detection and mitigation after events are received. It does not promise to prevent the first transaction that crosses the threshold. A pre-execution authorization gate is a later extension.

**"The team has not demonstrated the integration."**
The proposal should include a CLI/API prototype or a short live demo showing a Nosana job being stopped through an authorized account. If that does not exist at submission time, say so and make it the first milestone rather than implying it has already been built.

**"The service could stop the wrong workload or expose powerful credentials."**
The system uses explicit tenant/workload mappings, operator-owned least-privilege credentials, strong tenant isolation, action confirmation, and a complete audit trail. It does not claim cross-account authority. If V-01 resolves toward `wallet:sign`, the trust model is disclosed explicitly and enforcement actions remain operator-scoped.

### 20.4 Recommended grant ask

Nosana's published material reviewed on 23 November 2026 lists a $5,000–$50,000 funding range and milestone-based support. The amount requested should follow a costed scope rather than be selected solely because it is available. [N1]

The recommended approach is to cost the four milestones and GPU pilot first, then request the smallest amount that funds a credible, complete end-to-end release. For reference, Voight's comparable-scope tooling grant was reported at approximately $15K plus GPU credits. This project's scope is larger (four milestones, SDK, UI, adapters), so a request in the $20K–$30K range plus GPU credits is defensible, but the number must be built from the milestone cost sheet, not anchored to precedent. The final application must specify whether the request includes engineering, infrastructure, GPU credits, security testing, documentation, and any external review.

### 20.5 Open-source commitment

The grant proposal should commit to a public repository, a clearly identified open-source license, documented SDK/API, example policies, reproducible tests, and a Nosana integration demo. Only make this commitment if the team is willing and able to publish the relevant source code.

---

## 21. Open Decisions and Integration Acceptance Register

These are ordinary provider-integration and implementation validations, not reasons to leave the architecture undefined. The design baseline is fixed as described above; these checks verify real behavior before the relevant milestone is accepted.

| ID | Validation item | Required evidence | Release rule |
|---|---|---|---|
| V-01 | Nosana job-stop authority and scopes (`jobs:write` vs `wallet:sign`) | Test key for workload owner's account; successful authorized stop and state read; documented outcome | Required for Milestone 2 and before submission |
| V-02 | Exact pinned SDK/API behavior | Versioned integration test for stop request, response, idempotency helper, and state constants | Required for Milestone 2 |
| V-03 | Deployment stop cascade | Test deployment stop and inspect all associated child jobs | Required before claiming deployment-wide enforcement |
| V-04 | Compute/billing cessation | Provider-observable evidence for jobs and billing/credit behavior after stop | Required before claiming resource-cost cessation |
| V-05 | Scheduled strategy behavior | Test whether stopped child job is re-listed/recreated | Required for strategy-specific compatibility claims |
| V-06 | `INFINITE` strategy | Confirm release status and execute tests if available | Excluded until validated |
| V-07 | `NOSANA_ID` and deployment identity mapping | Inspect real container environment and integration SDK metadata | Required for automatic mapping claim |
| V-08 | Voight GET/POST field parity and privacy | Compare event payloads and privacy settings using permitted credentials | Required only if Voight read adapter is enabled |
| V-09 | Voight service authentication | Provider-confirmed service credential or supported server-side token flow | Required only if Voight polling is enabled |
| V-10 | Cross-path deduplication | Demonstrate common stable event identity across paths | Required before enabling both paths for one event producer |
| V-11 | Idempotency semantics | Retry after timeout and inspect provider state and repeat behavior | Required for live enforcement |
| V-12 | Credential revocation | Test against a supported issuer-managed credential | Required before enabling production revocation |
| V-13 | Heartbeat versus ingestion outage | Simulate each failure independently | Required before enabling automatic stale-workload stop |

---

## 22. Release Definition

The first public release is complete when:

- The direct ingestion path works without Voight.
- The canonical event schema and SDK are versioned and documented.
- Duplicate delivery is safely deduplicated.
- The deterministic policy engine supports the initial rule families.
- An operator can map an agent to an authorized Nosana job/deployment.
- A live job-stop action is executed and independently confirmed.
- Deployment stop is included only with tested child-job reconciliation.
- Unknown and partial outcomes are visible and auditable.
- The operator can inspect policies and incident history.
- The reference GPU workload pilot has measured usage and an evidence report.
- The public repository contains tests, quickstart documentation, policy examples, and a demo.

---

## 23. Source Register

The research and documentation review was performed on **23 November 2026**. The URLs below are the source set used to frame this reference. Dynamic grant terms, scopes, API methods, and SDK behavior must be rechecked at implementation and submission time. The original architecture review examined documentation and the `@nosana/kit` 2.0.23 source; it did **not** execute live endpoint tests.

| ID | Source | Use in this reference |
|---|---|---|
| N1 | [Nosana Grants Program](https://nosana.com/grants/) | Grant range, application model, program priorities, and review criteria |
| N2 | [Nosana Jobs API](https://learn.nosana.com/api/jobs.html) | Job lifecycle and stop operation |
| N3 | [Nosana Manage Deployments](https://learn.nosana.com/api/manage-deployments.html) | Deployment retrieval and stop lifecycle |
| N4 | [Nosana Permissions / Scopes](https://learn.nosana.com/api/scopes.html) | API key scope model, including `jobs:write` and `deployments:write` |
| N5 | [Voight Events API](https://docs.voight.xyz/api-reference/events) | Event ingestion contract |
| N6 | [Nosana announcement: Voight grant](https://nosana.com/blog/voight-receives-a-nosana-grant/) | Public positioning and grant context for Voight |
| N7 | [Voight `/v1/me` API](https://docs.voight.xyz/api-reference/me) | Event retrieval and authentication contract reviewed |
| N8 | [Voight Nosana integration](https://docs.voight.xyz/integrations/nosana) | Agent-to-Nosana workload correlation/integration context |
| N9 | [Nosana grant announcement: AiMo Network](https://nosana.com/blog/nosana-grants-program-welcomes-aimo-network/) | Adjacent ecosystem grant example and GPU workload use |
| N10 | [Nosana Your First Job](https://learn.nosana.com/api/first-job.html) | Job/container setup context |
| N11 | [Nosana deployment strategies](https://learn.nosana.com/deployments/strategies.html) | Strategy-specific lifecycle considerations |
| N12 | [Nosana JobsProgram SDK reference](https://learn.nosana.com/kit/reference/interfaces/JobsProgram.html) | SDK lifecycle and job API reference |
| N13 | [@nosana/kit 2.0.23 JobsProgram source](https://app.unpkg.com/@nosana/kit@2.0.23/files/dist/services/programs/jobs/JobsProgram.js) | Source-level reference for SDK behavior/helpers used in the original architecture |
| N14 | [Nosana Monthly - October 2026](https://nosana.com/blog/nosana-monthly-october-2026/) | Recent program/ecosystem context and GPU capacity updates |
| N15 | [Voight company page](https://voight.xyz/company) | Publicly described Voight activity and grant context |

---

## 24. Final Project Position

The project should proceed as a **Nosana-specific workload policy and incident-response control plane**, with the first release centered on direct event ingestion, deterministic policies, and verified job termination. Deployment-wide control, credential revocation, and external telemetry adapters are added only to the extent that their provider contracts are validated.

The funding case is strongest when it is concrete: one GPU-backed agent runs on Nosana, emits an event that violates a deterministic policy, the control plane identifies the correct workload, submits an authorized stop request, independently verifies the resulting state, and produces an audit record that another developer can reproduce. That demonstration — rather than broad claims about AI safety, guaranteed spending limits, or unverified partnerships — is the central proof of value for the grant.

---

## Appendix A — Implementation Baseline

The first grant implementation uses the following baseline. These are implementation choices, not open research questions. Any later change is recorded as an Architecture Decision Record (ADR), with migration and test impact documented.

| Area | Baseline decision | Implementation consequence |
|---|---|---|
| Runtime | Node.js with TypeScript | Shared typed contracts across API, workers, adapters, and SDK. |
| HTTP/API validation | Fastify with Zod schemas | Runtime validation at every external request boundary. |
| Database | PostgreSQL | Authoritative storage for events, policies, aggregates, incidents, outbox, and audit records. |
| Event envelope | Versioned canonical JSON schema | Provider payloads are normalized before policy evaluation. |
| Event identity | UUID generated once by the producer per logical event | Same ID is reused across retries and forwarding destinations. |
| Initial ingestion mode | Single-event requests; bounded batch support is a later compatible extension | Simplifies ordering, acknowledgement, and retry behavior in the first release. |
| Agent authentication | Per-agent/workload high-entropy credential; HMAC-SHA256 request signing with timestamp and nonce | Ingestion credentials cannot invoke Nosana or credential-issuer operations. |
| Credential storage | Hash ingestion-token verifiers; encrypt provider secrets using envelope encryption backed by KMS/secret manager | Agent credentials and operator provider credentials have separate storage and permission paths. |
| Financial amounts | Decimal strings at API boundaries; PostgreSQL `NUMERIC` and decimal-safe application arithmetic | No JavaScript floating-point arithmetic for token amounts or spending. |
| Asset identity | Chain/network plus token contract or mint address | Token symbols are display labels, not accounting identifiers. |
| Transaction lifecycle | One correlation ID per transaction; distinct event IDs for pending, successful, and failed updates | Pending reserves budget, success commits, failure releases the reservation. |
| Policy language | Versioned YAML/JSON compiled into a restricted typed AST | No `eval`, arbitrary JavaScript, shell, or user-supplied SQL. |
| Policy time windows | Server-assigned `receivedAt` is the accounting clock for Version 1 spend and rate-limit windows; producer `occurredAt` is retained for evidence | Producer clock changes cannot move events into or out of a spend/rate window. |
| Late events | Retain late events for audit; do not silently rewrite a completed enforcement decision | Late-data handling is deterministic and recorded. |
| Per-agent serialization | PostgreSQL transaction plus per-agent/workload advisory lock | Concurrent events cannot race against the same stale aggregate. |
| Tenant isolation | Tenant checks in every service query plus PostgreSQL row-level security | Cross-tenant access is rejected at both application and database layers. |
| Durable dispatch | PostgreSQL transactional outbox | Policy decision and enforcement request commit together. |
| Worker coordination | PostgreSQL row locking/leases | No external message broker is required for the first grant. |
| Nosana integration | Pinned `@nosana/kit` 2.0.23 baseline for the initial adapter | SDK upgrades run the complete provider contract and end-to-end regression suite. |
| Job enforcement | `client.api.jobs.stop(jobAddress, { idempotencyKey })`; confirm with the SDK job monitor/state query | Provider calls are isolated behind `NosanaJobAdapter`. |
| Deployment enforcement | Deployment adapter retrieves the deployment, requests stop, and checks associated job states independently | Deployment and child-job results are separately auditable. |
| Idempotency | `generateIdempotencyKey()` once per logical Nosana enforcement operation | The key is stored before dispatch and reused on retry. |
| Voight integration | Direct ingestion is primary; Voight forwarding/read are adapter functions | Voight read access is not a dependency of the enforcement path. |
| Deployment topology | API service, evaluation/health worker, enforcement worker, PostgreSQL, managed secret store, operator UI | Start without Kubernetes, Redis, Kafka, or a separate analytics warehouse. |
| Audit | Append-oriented audit records with restricted database permissions | Stronger tamper evidence can be added through signed exports/WORM retention when required. |

### A.1 Implementation rules

1. The service persists an accepted event before acknowledging it.
2. A duplicate `(tenant_id, event_id)` returns the original acknowledgement and is not evaluated again.
3. The tenant ID is derived from the authenticated credential, never trusted from the event body.
4. Provider credentials never enter agent containers, event payloads, or application logs.
5. Every active policy is schema-validated and assigned an immutable version.
6. Every enforcement operation has a durable record and stable idempotency key before dispatch.
7. Provider state is reconciled after timeouts and worker restarts before a new external action is submitted.
8. Every incident distinguishes observed telemetry, policy decision, action submission, and confirmed provider state.
9. A workload is eligible for automatic enforcement only after its provider identity and operator authority have been registered.
10. A capability is exposed in the operator interface only when its adapter and acceptance tests are enabled for that deployment.

---

## Appendix B — Guarantee and Evidence Matrix

| Capability | Service guarantee | Evidence produced | Boundary |
|---|---|---|---|
| Telemetry ingestion | Authenticates and validates submissions and stores accepted events before acknowledgement. | Credential identity, event ID, schema version, receipt time, ingestion result. | Authentication proves who submitted the event, not that an agent's reported action is independently attested. |
| Deduplication | A canonical event ID is processed once per tenant. | Unique database constraint and duplicate-ingestion result. | Distinct transaction lifecycle events use distinct event IDs and one transaction correlation ID. |
| Policy evaluation | Executes deterministic, versioned rules without an LLM in the decision path. | Policy/rule version, engine version, inputs, aggregate values, decision. | Decisions are bounded by the telemetry available to the service. |
| Spend monitoring | Applies configured per-asset budgets using pending reservations and settled transaction states. | Transaction lifecycle ledger and spend-window calculation. | Event-driven monitoring is reactive; it does not prevent the first threshold-crossing transaction. |
| Telemetry health | Detects missing expected heartbeats and creates `TELEMETRY_STALE` incidents. | Last heartbeat, source, elapsed time, stale threshold, incident. | A self-reported heartbeat is not independent attestation against a compromised agent. |
| Job enforcement | Requests stop for a registered job using the operator's Nosana authority and records the provider result. | Operation ID, idempotency key, provider response, observed job state. | Only resources within the operator's authorization can be controlled. |
| Deployment enforcement | Stops a registered deployment and checks associated job states independently. | Deployment transition and per-child-job state records. | Only deployment strategies passing the acceptance suite are enabled. |
| Credential revocation | Revokes issuer-managed credentials and delegated permissions through supported adapters. | Issuer response and follow-up authorization result where available. | Raw private keys are not revocable by this service. |
| Incident evidence | Retains events, decisions, actions, and provider outcomes outside the workload. | Append-oriented audit record and export. | Protection against a privileged database administrator requires additional tamper-evident export controls. |
| Failure recovery | Recovers queued operations and reconciles uncertain provider outcomes. | Retry history, worker lease, provider-state reconciliation, final operation state. | External provider APIs do not share an atomic transaction with PostgreSQL; execution is durable at-least-once with idempotency/reconciliation. |

---

## Appendix C — Suggested Repository Structure


nosana-policy-enforcement/
├── apps/
│   ├── api/                    # ingestion and operator API
│   ├── worker/                 # policy, health, and outbox workers
│   └── web/                    # operator UI
├── packages/
│   ├── event-schema/           # canonical event types and validators
│   ├── agent-sdk/              # event IDs, signing, retries, heartbeat
│   ├── policy-schema/          # typed YAML/JSON schema and AST
│   ├── policy-engine/          # deterministic evaluator
│   ├── nosana-adapter/         # pinned Nosana SDK/API integration
│   ├── voight-adapter/         # optional Voight integration
│   ├── credential-adapters/    # revocation interfaces and implementations
│   ├── audit/                  # audit and evidence model
│   └── shared/                 # shared utilities and error types
├── database/
│   ├── migrations/
│   └── schema/
├── policies/
│   ├── safe-trading-agent.yaml
│   ├── budget-limited-research-agent.yaml
│   └── rate-limited-scout.yaml
├── examples/
│   └── nosana-agent/
├── tests/
│   ├── unit/
│   ├── contract/
│   ├── integration/
│   └── e2e/
├── docs/
│   ├── architecture.md
│   ├── threat-model.md
│   ├── provider-verification.md
│   └── integration-guide.md
└── README.md


The repository uses these package boundaries to keep policy logic independent from provider SDKs and to support isolated testing of each adapter.

---




