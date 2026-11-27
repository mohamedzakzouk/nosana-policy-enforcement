# Nosana_Grants_Program_deep-research-report.md

# Nosana Grants Program — Deep Research Report

**Document type:** Internal research reference
**Research and documentation review date:** 23 November 2026
**Document status:** Consolidated research artifact; supports the Master Project Reference
**Companion document:** `Nosana_Policy_Enforcement_Master_Reference.md` (v1.2)
**Scope:** Grant program terms, Nosana ecosystem capabilities, related funded projects, assessment of the proposed Policy Enforcement & Automated Incident Response project, fit with grant priorities, evidence and inference quality, concerns and mitigations, and open items requiring verification

> **Authority note.** This report summarizes publicly available information reviewed on the stated date. Grant terms, API scopes, and provider behaviors are dynamic and must be rechecked immediately before submission. Items marked **UNRESOLVED** have not been verified by the author and are carried as open items into the validation register (Section 21, V-01 through V-13) of the Master Project Reference. This document is internal research scaffolding; the Master Project Reference is the authoritative project specification.

---

## 1. Grant Program Overview

### 1.1 Program mechanics

Nosana's official Grants Program runs year-round and provides **$5,000–$50,000** in milestone-based, non-dilutive funding. Support is delivered as a mix of:

- **USDC** (stablecoin)
- **NOS** (Nosana's native token)
- **GPU compute credits** usable directly on the Nosana network

Funding is released **tranche by tranche** after milestone verification by the Nosana Foundation. There is no equity dilution; grantees retain full ownership of their intellectual property.

### 1.2 Evaluation criteria

The program's published evaluation rubric scores proposals across five dimensions:

1. **Technical merit** — is the approach sound, realistic, and well-architected?
2. **Ecosystem impact** — does the project add measurable value to the Nosana network or its users?
3. **Feasibility** — can the team deliver the proposed milestones on the stated timeline?
4. **Team strength** — is there verifiable evidence of delivery capability?
5. **Use of Nosana compute** — how concretely does the project consume GPU resources on the network?

Applications are reviewed in approximately **two weeks** using a structured rubric. Clarification requests can extend the review by a few days. Grantees receive GPU credits plus marketing visibility and mentor support.

### 1.3 Eligibility

Eligibility is deliberately broad. The published program welcomes:

- Open-source developers
- AI/ML engineers
- Early-stage startups (Web2 and Web3)
- Academic researchers
- Scale-ups and entrepreneurs
- Solo builders and small teams
- "Vibe coders, dreamers, and creative explorers" (the program's own phrasing)

There are no stated requirements for location, team size, prior funding, or company formation.

### 1.4 Published categories

Nosana solicits proposals across the following areas:

- **AI Infrastructure** — model hosting, deployment layers, scheduling systems, scalable inference
- **Developer Tooling** — SDKs, CLIs, IDE plugins, debugging tools, observability dashboards
- **AI Applications** — agents, copilots, creative tools, recommendation systems
- **Agent Systems** — autonomous agents, multi-agent patterns, agent runtimes, coordination protocols
- **Automation Systems** — workflow schedulers, orchestration layers, job runners
- **Training, Inference & Data Pipelines** — data preparation, training loops, evaluation flows
- **Emerging Concepts** — novel DePIN primitives, decentralized model hosting, and other unexplored applications

### 1.5 Current status

Applications are open continuously, with **no fixed deadline** and **no announced special track or focused call**. Nosana's public messaging consistently highlights support for agent-native AI systems and developer tooling. There is no evidence of an upcoming thematic call that would narrow the categories.

---

## 2. Nosana Ecosystem and Features

### 2.1 Core platform capabilities

Nosana operates a Solana-based GPU compute marketplace with REST APIs and a TypeScript SDK (`@nosana/kit`) for workload lifecycle management. The platform provides:

- **Job lifecycle control** — submit, extend, monitor, and stop jobs
- **Deployment management** — create, retrieve, list, and stop long-running deployments
- **Granular API key scopes** — least-privilege permissions including `jobs:write`, `deployments:write`, `deployments:read`, and `wallet:sign`
- **Multiple deployment strategies** — one-shot, scheduled/repeating, and `INFINITE` (release status subject to verification)
- **GPU market selection** — programmatic selection across heterogeneous GPU pools by price, VRAM, and availability
- **Container identity injection** — `NOSANA_ID` is available inside running containers, linking the process to its on-chain job account

The platform does **not** currently offer:

- Built-in spend or budget controls
- Native policy enforcement
- Automatic job pausing or checkpointing
- A webhook or event-streaming API for job or deployment lifecycle events (observation is performed by polling)
- Native anomaly detection or automated incident response

Stop operations are **terminal** — they do not checkpoint or preserve container state. Restarting a deployment may create new jobs; it does not restore arbitrary in-memory process state.

### 2.2 API scope model

The scope model is documented and intended to support least-privilege integrations. The reviewed material identifies:

- `jobs:write` — permission for creating, extending, and stopping jobs
- `deployments:write` — permission for deployment management and stop operations
- `deployments:read` — permission for deployment retrieval
- `wallet:sign` — wallet-signing permission

**UNRESOLVED — job-stop scope.** The exact scope required to stop a running job has **not been verified by the author**. The reviewed Nosana documentation identifies `jobs:write` as the permission for creating, extending, and stopping jobs. However, at least one secondary source suggests `wallet:sign` may also be required for on-chain job termination. These two claims are in direct conflict and must be resolved by a live integration test before the grant application states either as fact. This is validation item **V-01** in the Master Project Reference. If `wallet:sign` proves necessary, the project's least-privilege security narrative weakens materially, and the trust model must be disclosed explicitly to operators before Milestone 2.

### 2.3 Deployment strategies

The reviewed material describes multiple deployment strategies with distinct lifecycle behaviors. A stopped child job in a scheduled or repeating strategy may be recreated on the next schedule; therefore any policy that intends to halt a service must target the deployment, not only the individual job. This behavior is an integration test requirement (validation item **V-05**), not an assumption to encode without evidence.

The `INFINITE` strategy was identified as coming soon in the reviewed material and is excluded from the MVP compatibility promise until Nosana exposes it and the project tests it (validation item **V-06**).

### 2.4 Roadmap and community signals

Recent public updates emphasize:

- Developer support and documentation improvements
- User-friendly dashboards and improved transparency (Verified Build on-chain, staking explanations)
- High-end GPU capacity scaling (RTX 4090/5090 incentives)
- Participation in responsible AI initiatives (e.g., Dutch AI Coalition)
- "Open, composable, agent-native" architecture messaging

Nothing in the published updates suggests a native policy or security module is planned. Worker-level policy enforcement remains unaddressed in official documentation.

### 2.5 Compute economics

Live GPU market pricing observed during research (per hour):

| GPU Model | Price per Hour (USD) | Approx. Monthly Cost (24/7) |
|---|---|---|
| NVIDIA 3060 | $0.048/h | ~$35 |
| NVIDIA 4060 | $0.064/h | ~$47 |
| NVIDIA 3080 | $0.096/h | ~$70 |
| NVIDIA 3090 | $0.192/h | ~$140 |
| NVIDIA 4090 | $0.320/h | ~$233 |
| NVIDIA 5090 | $0.400/h | ~$292 |
| NVIDIA A100 80GB | $0.900/h | ~$657 |

These figures inform the GPU pilot budgeting in Section 15 of the Master Project Reference. They are subject to market fluctuation and must be rechecked at submission time.

---

## 3. Related Projects and Ecosystem Demand

### 3.1 Voight — agent observability (funded)

Nosana awarded Voight a grant in July 2026, publicly described in Nosana's announcement and reported at approximately **$15K plus GPU credits**. Voight captures AI agent decisions, tool calls, transactions, payments, and on-chain identity, and presents them through a monitoring dashboard with tracing and audit capabilities.

Public reporting cites **90K+ events across 88 instrumented agents** — meaningful evidence of demand for agent observability on Nosana.

**Voight's documented scope:**

- Observability: capturing agent decisions, tool calls, transactions, payments, and errors in a live timeline
- On-chain identity: linking an agent's `NOSANA_ID` to a verifiable Solana account and an MPL Agent Registry entry
- Deployment and hosting: deploying agents directly from Voight onto Nosana GPUs
- SDKs for multiple runtimes: coding agents (Claude Code, Cursor), ElizaOS, Solana Agent Kit, and custom LLM apps
- Basic alerts: anomaly alerts and privacy-tiered capture

**Voight does not** implement policy enforcement, automated job termination, credential revocation, or real-time intervention. That remains an unaddressed gap in the ecosystem.

### 3.2 AiMo Network — permissionless AI access layer (funded)

AiMo Network (March 2026) is building an open AI model routing layer that uses Nosana's GPU infrastructure for image and video generation workloads. It relies on Nosana compute for GPU-intensive inference but does not address runtime policy control or automated incident response.

### 3.3 AnveVoice — voice interaction infrastructure (funded)

AnveVoice (July 2026) is building a voice/chat interaction layer with streaming STT, LLM reasoning, tool execution, and TTS running on Nosana GPUs. It is latency-sensitive and GPU-intensive but does not address policy enforcement.

### 3.4 Other ecosystem projects and patterns

The Nosana Builders' Challenge and community activity have produced notable technical demonstrations:

- **AgentForge** — a meta-agent orchestrator that transforms natural-language missions into multi-agent DAG pipelines across Nosana's GPU network, with live market detection and mutex-based claim tracking. It demonstrates that production-grade orchestration on Nosana is technically feasible but does not itself provide policy enforcement or incident response.
- **Axiom** — a DeFi security and risk intelligence agent using Nosana primitives for on-chain data queries and inference.

### 3.5 Comparative landscape

**Within Nosana's ecosystem:** no funded project has tackled real-time policy enforcement, automated incident response, or operator-scoped credential revocation. Voight occupies the observability layer; AgentForge occupies orchestration; AiMo and AnveVoice occupy application-layer inference.

**Outside Nosana:** centralized enterprise AI-governance platforms exist (e.g., agent governance and audit solutions) but are not GPU-market-specific, do not integrate with decentralized compute lifecycle APIs, and do not accept operator-scoped on-chain credentials.

This constitutes a genuine **ecosystem gap**: as more autonomous agents run on Nosana, operators will need safeguards against runaway spending, prohibited actions, and silent failures. The proposed project addresses that gap by tying Nosana's execution APIs to an external deterministic policy engine.

### 3.6 Demand evidence quality

**Strong evidence:**

- Nosana's grant to Voight demonstrates the program funds adjacent agent tooling
- Voight's reported 90K+ events across 88 agents demonstrates real observability demand
- Nosana's public messaging consistently prioritizes agent-native systems

**Weak or missing evidence:**

- No direct user interviews with Nosana builders about enforcement needs
- No signed pilot commitments, letters of intent, or quantified demand for this specific product
- No public statements from Voight users indicating a desire for enforcement integration
- The inference that "observability demand implies enforcement demand" is reasonable but unproven

**Required before submission:** obtain at least two or three short, attributable statements from Nosana builders/operators about spend limits, runaway agents, prohibited actions, or automated termination. If those cannot be obtained, the proposal must describe the demand case as a technical ecosystem gap and must not present it as proven customer demand.

---

## 4. Assessment of the Proposed Project

### 4.1 What the project delivers

The proposed **Policy Enforcement & Automated Incident Response** service would provide:

- **Telemetry ingestion** — collects agent events via a first-party authenticated SDK, with optional Voight interoperability
- **Canonical event schema** — normalizes telemetry for deterministic evaluation
- **Policy engine** — applies spend, rate, tool-usage, and heartbeat policies without an LLM in the decision path
- **Heartbeat and staleness monitoring** — detects silent workload failures
- **Enforcement actions** — uses operator-scoped Nosana credentials to stop jobs, stop deployments, or revoke supported delegated credentials
- **Durability and audit** — transactional outbox, idempotent operations, append-oriented incident record
- **Open-source SDK and minimal operator UI**

### 4.2 Differentiation

Unlike Voight (observability) or Nosana's native lifecycle primitives, this project adds the missing **active control layer**. It complements Nosana by making agent deployments safer — preventing billing spikes, unauthorized resource use, and unbounded deployments — while leaving observability, compute scheduling, and lifecycle primitives to their existing owners.

**Division of labor in one sentence:** Voight answers *"what did the agent do?"* This project answers *"and what should happen because of it, and did it actually happen?"*

The project's contribution to the ecosystem is the integration of:

- Framework-independent telemetry ingestion
- Deterministic, versioned policy evaluation
- Workload-to-job/deployment identity mapping
- Automated job and deployment containment
- Optional delegated credential revocation
- Explicit verification and auditable incident evidence

### 4.3 Product boundary

The project is an **out-of-process control plane**, not a GPU scheduler, compute marketplace, agent framework, general observability platform, or replacement for Nosana's native lifecycle APIs. This boundary is central to the grant positioning and is stated explicitly in Sections 2.3, 4.3, and 20.1 of the Master Project Reference.

---

## 5. Fit with Grant Priorities

### 5.1 AI Infrastructure / Developer Tooling

**Direct fit.** The program explicitly calls out SDKs, observability, dashboards, and automation systems. Policy enforcement is a natural extension of observability plus control — it is the layer that turns "we can see what happened" into "we can act on what happened."

### 5.2 Agent Systems

**Direct fit.** Nosana explicitly funds agent-native tooling. This project ensures agents running on Nosana respect operator-defined limits, which is a prerequisite for production deployment of autonomous agents.

### 5.3 Automation Systems

**Direct fit.** The outbox-driven enforcement controller, retry/reconciliation worker, and incident state machine are automation infrastructure.

### 5.4 Compute usage — the primary grant-fit risk

This is the project's most significant grant-fit concern. The control plane itself is CPU/network-oriented and does not require GPU acceleration. Nosana expects grant projects to demonstrate compute usage, and a reviewer comparing this project to AiMo or AnveVoice (which run GPU-intensive inference) may see a control-plane project as not really "running on decentralized GPU compute."

**Mitigation strategy (expanded in Section 7.1 below):**

- Position the project as a **workload multiplier** rather than a GPU consumer
- Run actual GPU-backed reference workloads on Nosana during the pilot
- Budget pilot GPU-hours explicitly and cost them at current market rates
- Report measured GPU-hours from Nosana workload records

---

## 6. Evidence and Inference

### 6.1 Demand indicators

- Nosana's grant to Voight and continued investment in agent tooling show that the community values agent management on Nosana
- Voight's reported 90K+ events across 88 agents demonstrates real observability demand
- The absence of any funded enforcement product suggests the category is open

### 6.2 Inference

Enterprise and individual builders deploying autonomous agents on decentralized compute likely need cost and behavior controls. This is **inferred** from:

- General AI-governance trends (rising interest in agent safety and budget controls)
- The existence of adjacent funded observability work
- The structural gap between "observe" and "act"

It has **not been independently validated** with direct customer interviews, and the proposal must not present it as proven.

### 6.3 Ecosystem partnerships

No known partner currently tackles enforcement on Nosana. The project has little direct competition but must coordinate with:

- **Voight** (observability) — complementary, not competitive
- **Nosana's native lifecycle APIs** — the project orchestrates, it does not replace

A shared event schema with Voight would be a practical synergy, not a dependency. Voight read access is not required for the core enforcement path.

### 6.4 Comparative differentiation

- **vs. Voight:** Voight observes; this project enforces
- **vs. AgentForge:** AgentForge orchestrates execution; this project governs it
- **vs. Nosana native APIs:** Nosana provides lifecycle primitives; this project provides the policy layer that decides when and why to invoke them
- **vs. enterprise AI governance:** those are centralized and not GPU-market-specific; this project is built for decentralized compute

---

## 7. Concerns and Mitigations

### 7.1 GPU usage criterion (highest grant-fit risk)

**Concern.** The service itself does not require GPU compute. Reviewers will ask how the project uses Nosana GPU resources.

**Mitigation.** Position the project as a **workload multiplier**. Every agent the service protects is a GPU workload that stays active longer because operators are not forced to kill it manually out of fear of runaway behavior. Operators currently mitigate risk by:

- Running agents in short bursts
- Killing them preemptively
- Refusing to deploy them unattended at all

Automated, deterministic containment removes that inhibition. The validation cost is real GPU-hours on reference workloads (30 GPU-hours across three workload classes initially), but the ecosystem value is the GPU-hours that operators gain by trusting their agents to run unattended.

This is a **hypothesis to test with early adopters**, not a claim of measured demand. The pilot report must report both the validation cost and any adopter-reported runtime extension.

### 7.2 Overlap with Voight

**Concern.** Voight occupies the observability layer. The project must not appear to duplicate it.

**Mitigation.** State the division of labor in one sentence: *Voight answers "what did the agent do?" This project answers "and what should happen because of it, and did it actually happen?"* The project consumes Voight telemetry as an **optional adapter** and never depends on Voight for core enforcement. It does not claim a partnership or exclusivity.

### 7.3 Policy scope and feasibility

**Concern.** Reviewers may worry that a general policy engine is unbounded and unfeasible.

**Mitigation.** Limit the MVP to four rule families:

1. Confirmed-spend thresholds (per-asset)
2. Forbidden-tool rules
3. Event-rate limits
4. Heartbeat staleness

**Explicitly excluded from the first funded release:**

- Universal policy languages
- Pre-execution transaction authorization
- Arbitrary code execution
- Multi-provider orchestration
- Multi-asset USD aggregation

### 7.4 Credential scope ambiguity (UNRESOLVED)

**Concern.** If stopping a job requires `wallet:sign` rather than only `jobs:write`, the project's least-privilege security model requires restructuring. Operators would be asked to grant broader signing authority than currently described, which is a material trust issue.

**Mitigation.** Do not publish either claim as fact until the live integration test (**V-01**) resolves it. If `wallet:sign` proves necessary:

- Revise the security narrative to require operator-controlled, narrowly scoped signing authority
- Disclose the trust model explicitly to operators before Milestone 2
- Evaluate whether the project scope should remain enforcement-focused or pivot toward softer "flag/notify" actions that do not require signing

### 7.5 Event incompleteness and telemetry trust

**Concern.** Missing or fabricated telemetry can cause false decisions. A compromised agent may falsify, delay, replay, or stop emitting events.

**Mitigation.** The system uses:

- First-party authenticated SDK ingestion
- Per-agent credentials with HMAC signing and replay protection
- Explicit identity mapping validated against the provider
- Explicit trust levels in the event envelope
- Provider/chain verification where available (e.g., transaction signatures)
- Independent heartbeat sources for high-assurance deployments

The service distinguishes **observed activity**, **verified provider state**, and **independent activity evidence**, and never conflates them.

### 7.6 Deployment-stop ambiguity

**Concern.** Deployment state may not prove every child job stopped.

**Mitigation.** Reconcile child jobs independently and report `PARTIAL` enforcement when not all child jobs are confirmed stopped. Test actual compute/billing behavior separately. Do not claim resource-cost cessation without provider-observable evidence (validation item **V-04**).

### 7.7 Retry ambiguity

**Concern.** A timeout can occur after the provider accepted the action, leading to duplicate enforcement attempts.

**Mitigation.** Transactional outbox with stable idempotency identity, current-state reconciliation before retry, and explicit `UNKNOWN` state when provider state cannot be confirmed.

### 7.8 Credential revocation limitations

**Concern.** Not every credential issuer supports revocation. Raw private keys cannot be revoked.

**Mitigation.** Adapter contract with a test issuer; never claim raw private-key revocation. Only issuer-managed credentials and revocable delegated permissions are supported.

### 7.9 Team credibility

**Concern.** Reviewers may not see evidence of delivery capacity.

**Mitigation.** Provide actual repositories, demos, test reports, architecture ownership, relevant experience, and named responsibilities. The `jobs:write` test (V-01) executed before submission becomes the strongest single piece of team evidence. If no prototype exists at submission time, state that explicitly and make its production the first milestone.

### 7.10 No prototype at application time

**Concern.** A proposal without a working prototype may appear speculative.

**Mitigation.** Build a small CLI/API integration that can stop a test Nosana job before or during the grant application. Even a minimal 200-line Node script demonstrating the closed loop (ingestion → policy match → stop → state confirmation) converts the application from "speculative architecture" to "demonstrated integration."

---

## 8. Grant Application Positioning

### 8.1 Recommended framing

Present the project as **Nosana workload policy enforcement infrastructure**, not as a generic security platform or a generic observability dashboard.

Lead with the value statement from Section 20.1 of the Master Project Reference:

> Nosana provides decentralized GPU compute and workload lifecycle primitives. This project adds a deterministic policy and incident-response layer that converts agent telemetry into authorized, verifiable workload actions, helping builders operate autonomous workloads with clearer limits and an auditable response path.

### 8.2 What the proposal must prove

- A real problem for Nosana workload operators
- A clearly differentiated function relative to Nosana lifecycle APIs and Voight observability
- A narrow and feasible MVP
- Direct use of Nosana GPU workloads during integration and pilot validation
- A working demonstration that reaches a real stop action and verifies the outcome
- Open-source deliverables and an integration path usable by other builders
- A team capable of delivering the milestones, supported by evidence

### 8.3 Anticipated reviewer objections

The Master Project Reference (Section 20.3) catalogs six objections with prepared responses:

1. "The project itself does not run on GPUs" → workload-multiplier argument + GPU pilot
2. "This overlaps with Voight" → division of labor + optional adapter
3. "The policy scope is too broad" → four-rule MVP with explicit exclusions
4. "You cannot enforce a hard spend cap reactively" → mitigation not prevention; pre-execution is future work
5. "The team has not demonstrated the integration" → prototype-first, milestone-gated
6. "The service could stop the wrong workload or expose powerful credentials" → explicit mappings, operator-scoped credentials, tenant isolation, audit trail

### 8.4 Grant amount

The published range is $5,000–$50,000. Voight's comparable-scope tooling grant was reported at approximately $15K plus GPU credits. This project's scope is larger (four milestones, SDK, UI, adapters), so a request in the **$20K–$30K range plus GPU credits** is defensible.

**However**, the number must be built from the milestone cost sheet, not anchored to precedent. Cost the four milestones and GPU pilot first, then request the smallest amount that funds a credible, complete end-to-end release. Specify whether the request includes engineering, infrastructure, GPU credits, security testing, documentation, and any external review.

---

## 9. Open Items Requiring Verification

The following items must be resolved before or during the grant application and are tracked as validation items V-01 through V-13 in Section 21 of the Master Project Reference.

| ID | Item | Blocking | Source |
|---|---|---|---|
| R-01 | Confirm required API scope for job stop (`jobs:write` vs `wallet:sign`) | Yes — before submission | Master Ref V-01 |
| R-02 | Confirm required scope for deployment stop | Yes — before submission | Master Ref V-03 |
| R-03 | Recheck grant range, categories, and review criteria on the live grants page | Yes — day of submission | N1 |
| R-04 | Confirm Voight read API authentication model for service-to-service use | No — adapter-only | Master Ref V-09 |
| R-05 | Obtain 2–3 attributable demand statements from Nosana builders if feasible | No — strengthens proposal | Section 3.6 |
| R-06 | Validate `@nosana/kit` pinned version against the live SDK | Yes — before Milestone 2 | Master Ref V-02 |
| R-07 | Verify `INFINITE` deployment strategy release status | No — excluded until validated | Master Ref V-06 |
| R-08 | Confirm `NOSANA_ID` and deployment identity semantics in a real container | Yes — before automatic mapping claim | Master Ref V-07 |
| R-09 | Confirm deployment-stop child-job cascade behavior | Yes — before claiming deployment-wide enforcement | Master Ref V-03 |
| R-10 | Confirm compute/billing cessation evidence after stop | Yes — before claiming resource-cost cessation | Master Ref V-04 |
| R-11 | Confirm scheduled strategy behavior after child-job stop | Yes — before strategy-specific claims | Master Ref V-05 |
| R-12 | Confirm idempotency helper semantics in the pinned SDK version | Yes — before live enforcement | Master Ref V-11 |
| R-13 | Confirm heartbeat-vs-ingestion-outage distinction in tests | Yes — before automatic stale-workload stop | Master Ref V-13 |

---

## 10. Research Methodology and Limitations

### 10.1 What was reviewed

- Nosana Grants Program page and published announcements (N1, N6, N9, N14)
- Nosana Jobs API, deployment management, permissions/scopes, and first-job documentation (N2, N3, N4, N10)
- Nosana deployment strategies documentation (N11)
- Nosana `@nosana/kit` SDK reference and 2.0.23 source (N12, N13)
- Voight events API, `/v1/me` API, and Nosana integration documentation (N5, N7, N8)
- Voight company page and public positioning (N15)

### 10.2 What was not done

- No live endpoint tests were executed against Nosana or Voight APIs during research
- No user interviews, surveys, or direct demand validation with Nosana builders
- No independent verification of Voight's reported 90K+ events figure beyond the public announcement
- No live GPU pricing snapshot taken at submission time (prices in Section 2.5 are indicative)
- No comparison against unpublished or non-English Nosana materials

### 10.3 Implication for the grant application

All claims that depend on live provider behavior (scope requirements, deployment cascade, billing cessation, idempotency semantics) must be resolved by integration tests before the corresponding milestone is accepted. The application must not overstate the maturity of the research; it should present the open items transparently and commit to resolving them as part of the funded work.

---

## 11. Recommendation Summary

### 11.1 Proceed with the project

The project is a credible fit for Nosana's grant program. It addresses a genuine ecosystem gap (enforcement after observability), complements rather than duplicates the funded Voight project, and maps directly to three published grant categories (AI Infrastructure, Developer Tooling, Agent Systems).

### 11.2 Critical actions before submission

1. **Resolve V-01** (job-stop scope) with a live integration test. This is the single highest-priority action — it unblocks the security narrative, provides team evidence, and prevents a factual error in the application.
2. **Build a minimal working prototype** demonstrating the closed loop (ingestion → policy match → stop → state confirmation), even if only 200 lines.
3. **Cost the GPU pilot** at current market rates and request the GPU credits as a line item.
4. **Obtain 2–3 demand statements** from Nosana builders if feasible; otherwise frame demand as a technical gap.
5. **Draft the four application components** (project overview, roadmap, team, compute usage) from the Master Project Reference.

### 11.3 Recommended grant ask

$20K–$30K plus GPU credits, built from the milestone cost sheet rather than anchored to precedent. Specify engineering, infrastructure, GPU credits, security testing, documentation, and any external review as separate line items.

### 11.4 Success criteria for the grant

The grant succeeds if the pilot produces:

- One GPU-backed agent running on Nosana that emits a policy-violating event
- A deterministic policy match recorded with full evidence
- An authorized stop request submitted through the operator's credential
- Independent provider-state confirmation of the resulting terminal state
- An audit record that another developer can reproduce

That demonstration — rather than broad claims about AI safety, guaranteed spending limits, or unverified partnerships — is the central proof of value.

---

## 12. Source Register

The research and documentation review was performed on **23 November 2026**. The URLs below are the source set used to frame this report. Dynamic grant terms, scopes, API methods, and SDK behavior must be rechecked at implementation and submission time.

| ID | Source | Use in this report |
|---|---|---|
| N1 | [Nosana Grants Program](https://nosana.com/grants/) | Grant range, application model, program priorities, review criteria |
| N2 | [Nosana Jobs API](https://learn.nosana.com/api/jobs.html) | Job lifecycle and stop operation |
| N3 | [Nosana Manage Deployments](https://learn.nosana.com/api/manage-deployments.html) | Deployment retrieval and stop lifecycle |
| N4 | [Nosana Permissions / Scopes](https://learn.nosana.com/api/scopes.html) | API key scope model |
| N5 | [Voight Events API](https://docs.voight.xyz/api-reference/events) | Event ingestion contract |
| N6 | [Nosana announcement: Voight grant](https://nosana.com/blog/voight-receives-a-nosana-grant/) | Voight grant context and positioning |
| N7 | [Voight `/v1/me` API](https://docs.voight.xyz/api-reference/me) | Event retrieval and authentication contract |
| N8 | [Voight Nosana integration](https://docs.voight.xyz/integrations/nosana) | Agent-to-Nosana workload correlation |
| N9 | [Nosana grant announcement: AiMo Network](https://nosana.com/blog/nosana-grants-program-welcomes-aimo-network/) | Adjacent grant example and GPU workload use |
| N10 | [Nosana Your First Job](https://learn.nosana.com/api/first-job.html) | Job/container setup and `NOSANA_ID` context |
| N11 | [Nosana deployment strategies](https://learn.nosana.com/deployments/strategies.html) | Strategy-specific lifecycle considerations |
| N12 | [Nosana JobsProgram SDK reference](https://learn.nosana.com/kit/reference/interfaces/JobsProgram.html) | SDK lifecycle and job API reference |
| N13 | [@nosana/kit 2.0.23 JobsProgram source](https://app.unpkg.com/@nosana/kit@2.0.23/files/dist/services/programs/jobs/JobsProgram.js) | Source-level reference for SDK behavior/helpers |
| N14 | [Nosana Monthly - October 2026](https://nosana.com/blog/nosana-monthly-october-2026/) | Recent program/ecosystem context and GPU capacity |
| N15 | [Voight company page](https://voight.xyz/company) | Publicly described Voight activity and grant context |


---


