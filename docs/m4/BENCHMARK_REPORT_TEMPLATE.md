# M4 Benchmark and Test Report

**Date (UTC):** [fill in]  
**Repository commit:** [fill in]  
**Node.js version:** [fill in]  
**PostgreSQL version:** [fill in]  
**Nosana SDK/API version:** [fill in]  
**Environment:** [local / staging / Nosana pilot]  
**Dataset and fixture commit:** [fill in]

> No performance target or result is pre-filled. Record only measured values. Separate internal service latency from provider API and provider confirmation latency.

## 1. Test environment

| Component | Version/configuration |
|---|---|
| CPU / RAM | |
| Node.js | |
| PostgreSQL | |
| M1–M4 commit | |
| Nosana SDK | |
| GPU model/count | |
| Number of workloads | |
| Network/region | |

## 2. Functional test results

| Test | Total | Passed | Failed | Partial | Unknown | Evidence |
|---|---:|---:|---:|---:|---:|---|
| Event ingestion | | | | | | |
| Duplicate event replay | | | | | | |
| Policy validation | | | | | | |
| Policy evaluation | | | | | | |
| Operator session/RBAC | | | | | | |
| Job stop and confirmation | | | | | | |
| Deployment and child-job reconciliation | | | | | | |
| Heartbeat outage separation | | | | | | |
| Credential issuer test | | | | | | |

## 3. Internal service performance

| Metric | Sample count | p50 | p95 | p99 | Max | Test method |
|---|---:|---:|---:|---:|---:|---|
| Event ingestion latency | | | | | | |
| Policy evaluation latency | | | | | | |
| Database write latency | | | | | | |
| Outbox queue delay | | | | | | |
| Operator UI API latency | | | | | | |
| SDK retry/delivery time | | | | | | |

## 4. Provider performance (report separately)

| Metric | Sample count | p50 | p95 | p99 | Max | Provider reference |
|---|---:|---:|---:|---:|---:|---|
| Nosana stop request response | | | | | | |
| Job terminal-state confirmation | | | | | | |
| Deployment stop response | | | | | | |
| Deployment and child-job reconciliation | | | | | | |
| Issuer credential revocation confirmation | | | | | | |

## 5. Duplicate and failure-injection results

| Scenario | Expected behavior | Observed behavior | Pass/Fail | Evidence |
|---|---|---|---|---|
| Duplicate event ID | No second logical action | | | |
| Out-of-order event | Deterministic recorded decision | | | |
| Worker restart after queue write | Action recovered without duplicate logical intent | | | |
| Provider timeout after acceptance | Reconcile current state before retry | | | |
| Permission failure | Explicit failed result; no false confirmation | | | |
| Child job remains active | Partial/unknown result | | | |
| Ingestion DB outage | No false stale-agent inference | | | |

## 6. GPU workload pilot

| Workload | Nosana workload ID | GPU model | GPU count | Runtime hours | GPU-hours | Enforcement scenario |
|---|---|---|---:|---:|---:|---|
| Model-assisted research agent | | | | | | |
| Vision/media agent | | | | | | |
| Batch analysis agent | | | | | | |
| **Total measured** | | | | | | |

`GPU-hours = sum(GPU count × measured runtime hours)`

## 7. Issues and limitations

| ID | Severity | Description | User impact | Resolution/status |
|---|---|---|---|---|
| | | | | |

## 8. Summary

[State what was tested, measured, not tested, and what failed. Do not convert planned GPU-hours, design targets, or mock tests into measured results.]
