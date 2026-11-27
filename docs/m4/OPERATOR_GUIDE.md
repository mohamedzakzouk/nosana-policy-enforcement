# Operator Guide

## Sign-in and workspace access

Sign in at `/operator` using the operator account provisioned by the bootstrap CLI. Your account sees only tenants for which it has an `operator_tenant_memberships` record. The role is evaluated server-side for every UI data request.

- **owner:** read workspace data and enable/disable policies.
- **admin:** read workspace data and enable/disable policies.
- **viewer:** read-only access.

The UI session expires after eight hours. Sign out to revoke the current session. The operator UI does not store the global `ADMIN_API_KEY` in browser storage.

## Active policies

The policy list displays the current immutable policy version, agent scope, rule count, rule/action summary, and enabled status. Owners/admins can enable or disable a policy. The operation does not rewrite the policy definition or create a new policy version; it changes the `policies.enabled` flag and writes `policy.enabled_state_changed` to `audit_events`.

Review these before enabling a policy:

- Correct `agent_id` and server-side workload mapping.
- Correct network and token mint/contract asset identity.
- Correct atomic-unit threshold for the asset decimals.
- Whether pending transactions should count (`reserved_exposure`) or only confirmed spend (`settled_spend`).
- Whether the action is appropriate for the workload strategy.
- Whether the relevant M2/M3 live gates and provider validation items have passed.

## Recent violations

The incident timeline shows the trigger event's type/time and relevant tool or transaction fields, the policy/rule version, selected action, incident state, and resolution/error note. The interface does not expose the raw event payload.

## Enforcement history

The history view distinguishes `dry_run` and `live` records and displays action result, provider outcome/reference, retry attempts, deployment child-job reconciliation, credential issuer results, and sanitized evidence. `UNKNOWN` and `PARTIAL` are not success. Provider acceptance alone is not proof of a stop; use the independently observed state in the evidence.

## Workload mapping

Workload mapping is read-only in the M4 UI. It displays agent ID, Nosana job address, deployment ID, strategy, last event, last heartbeat, monitor state, and opaque managed credential references. Mapping changes continue to use the existing operator/admin API flow.

## Integration health

Health displays the API process/DB heartbeat rows, last event and heartbeat, workload counts, and stale count. A missing Voight adapter is reported as `not_configured`, not as an error: direct ingestion is the primary path.

## Policy templates

The three shipped policy templates are examples. They include placeholders for asset mint/contract addresses and assume specific event names. Review and adjust them for each workload. Do not treat the templates as a security certification.
