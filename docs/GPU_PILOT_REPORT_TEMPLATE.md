# Nosana GPU Pilot Report — Milestone 3

**Reporting period:** [start date] – [end date]  
**Repository commit:** [commit hash]  
**Operator / tenant reference:** [non-secret identifier]  
**Prepared by:** [name]

## 1. Workload inventory

| Workload name | Nosana job/deployment ID | GPU model | GPU count | Start time (UTC) | End time (UTC) | Runtime hours | GPU-hours |
|---|---|---|---:|---|---|---:|---:|
| Research agent | | | | | | | |
| Vision/media agent | | | | | | | |
| Batch analysis agent | | | | | | | |
| Additional workload | | | | | | | |
| **Total** | | | | | | | **0** |

`GPU-hours = sum(GPU count × measured runtime hours)`

Attach Nosana workload records or provider output supporting GPU type/count and runtime. Do not estimate actual use from planned runtime.

## 2. Deployment-stop tests

| Test ID | Strategy | Deployment ID | Initial child jobs | Final deployment state | Child jobs terminal | Recreated later? | Result/evidence |
|---|---|---|---:|---|---|---|---|
| V-03-A | | | | | | | |
| V-05-A | SCHEDULED | | | | | | |

Do not include `INFINITE` in the supported matrix unless V-06 is completed against the released provider strategy.

## 3. Enforcement measurements

| Metric | Test count | Successful | Partial | Failed | Unknown | Notes |
|---|---:|---:|---:|---:|---:|---|
| Deployment stop submission | | | | | | |
| Deployment STOPPED confirmation | | | | | | |
| Child-job terminal confirmation | | | | | | |
| Provider timeout recovery | | | | | | |
| Duplicate/replayed policy event | | | | | | |

Report internal service latency separately from Nosana provider response and confirmation latency.

## 4. Heartbeat validation (V-13)

| Scenario | Expected behavior | Observed behavior | Pass/Fail | Evidence |
|---|---|---|---|---|
| Regular heartbeat | Remains HEALTHY | | | |
| Missing heartbeat beyond interval + grace | One stale incident | | | |
| Heartbeat resumes | Recovery audit; stale incident auto-resolved with an explicit resolution reason | | | |
| API process heartbeat stale | Stale-agent evaluation paused | | | |
| Database unavailable | No false claim that agent failed | | | |
| Repeated scans while stale | No duplicate open incident | | | |

An external uptime probe must be recorded separately; the in-process heartbeat cannot detect total host/network outage by itself.

## 5. Credential revocation validation (V-12)

| Issuer | Credential type | Disposable credential reference | Revocation operation | Follow-up authorization check | Result | Evidence |
|---|---|---|---|---|---|---|
| | | | | | | |

Do not include credential secrets, private keys, seed phrases, bearer tokens, or raw authorization headers in this report.

## 6. Compute/billing observation (V-04)

Describe exactly what provider evidence was used to determine whether compute stopped and whether billing/credits ceased. A deployment state transition alone is not evidence that billing stopped.

## 7. Incidents and exceptions

| Incident ID | Triggering event | Policy/rule version | Action ID | Observed outcome | Operator follow-up |
|---|---|---|---|---|---|
| | | | | | |

## 8. Evidence attachments

- [ ] Sanitized test logs
- [ ] Deployment and child-job snapshots
- [ ] Nosana workload usage records
- [ ] Heartbeat failure-injection logs
- [ ] Credential issuer test response and follow-up authorization check
- [ ] Repository commit and automated test report

## 9. Summary and limitations

[State what passed, what failed, what remains unknown, what was not tested, and the exact provider/SDK version used. Do not overstate results.]
