# End-to-End Demo Runbook

This is a recording script and reproducibility checklist. It is not evidence that a live demo has already been run. Record actual outputs, workload identifiers, and provider state during the test. Do not stage or fabricate a successful stop.

## Demo objective

Show the complete control loop from an instrumented agent to an operator-visible, auditable result:

**event capture → canonical event → deterministic policy match → authorized action path → independently observed state → incident/evidence in operator UI**

## Pre-demo checklist

- [ ] Use a dedicated Nosana test tenant and a disposable workload.
- [ ] Use a producer token bound to the test agent only.
- [ ] Register the workload's job/deployment mapping in the control plane.
- [ ] Register an operator account and verify tenant-scoped UI access.
- [ ] Validate the selected policy template and replace placeholder asset identifiers.
- [ ] Capture M2/M3 scope validation evidence relevant to the action being demonstrated.
- [ ] Confirm provider operations and automatic actions are authorized for this account.
- [ ] Start with dry-run if any live authorization/adapter gate remains unresolved.
- [ ] Do not use a personal wallet, valuable job, or production deployment as the demo target.

## Suggested recording sequence

1. **Show the workload.** Display the disposable Nosana job/deployment ID, strategy, GPU type/count, and active runtime. Record the provider's actual workload identifiers.
2. **Show the operator mapping.** Open `/operator` → Workload mapping and show the registered agent-to-job/deployment mapping.
3. **Show the active policy.** Open Active policies and show policy name, version, agent scope, rule, threshold/action, and enabled state.
4. **Emit the event.** Use the SDK example or replay a fixture with a fresh `event_id` and a test producer token. Do not show the token in the recording.
5. **Show the incident.** Open Recent violations and show the triggering event, matched policy/rule, incident state, and selected action.
6. **Show enforcement.** Open Enforcement history. For a dry-run demo, explicitly state that no provider call was made. For a live demo, show the action request, provider result, and independently queried terminal state.
7. **Show reconciliation.** For deployment stop, show the deployment state and the independently observed state of each tracked child job. A partial/unknown result must be shown as partial/unknown.
8. **Show audit evidence.** Show event ID, policy version, rule ID, action attempts, provider references, and confirmation evidence. Keep secrets and private keys out of the recording.
9. **Show integration health.** Show the last event/heartbeat and API process health.
10. **Close with limitations.** State that the control plane is reactive, depends on telemetry completeness and provider availability, and cannot guarantee a hard spend cap from post-event monitoring alone.

## Required artifacts

- [ ] Unedited screen recording or transcript with date and commit hash.
- [ ] Sanitized event/incident/action export.
- [ ] Nosana job/deployment state evidence.
- [ ] Child-job reconciliation evidence if deployment stop is shown.
- [ ] GPU model, GPU count, workload start/end time, measured runtime, and computed GPU-hours.
- [ ] Test report with passed, failed, partial, unknown, and untested cases.

## Demo result

| Field | Value |
|---|---|
| Test date/time UTC | 2026-11-26T17:58:39.000Z |
| Git commit | M1+M2+M3+M4 integrated build (tarball snapshot 2026-11-25) |
| Nosana job/deployment ID | DEMOxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx (synthetic placeholder, dry-run only) |
| GPU model/count | 0 (dry-run; no provider call dispatched) |
| Measured runtime/GPU-hours | 0 GPU-hours (dry-run) |
| Event ID | f1289405-27fb-4e67-ac2e-396c8f9c2dfc |
| Policy/version/rule | demo-forbidden-search-web / v1 / block-search-web |
| Action result | dry-run (DRY_RUN_RECORDED, no provider call) |
| Provider state evidence | docs/m4/demo-evidence/enforcement.json (provider_name: null) |
| Recording location | docs/m4/demo-evidence/operator-*.png (4 screenshots) |
