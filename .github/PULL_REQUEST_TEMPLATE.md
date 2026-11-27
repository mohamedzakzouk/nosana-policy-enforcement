## Summary

Describe the change and the problem it solves.

## Scope

- [ ] M1 ingestion/policy
- [ ] M2 job enforcement
- [ ] M3 deployment/heartbeat/revocation
- [ ] M4 operator UI/SDK/CLI/release
- [ ] Documentation only

## Verification

- [ ] `npm run typecheck`
- [ ] `npm test`
- [ ] `npm run build`
- [ ] `npm run m4:policy-validate`
- [ ] `npm run m4:sdk-build`
- [ ] Tenant-isolation/authorization checks added or updated

## Security and provider behavior

- [ ] No secrets or private keys added
- [ ] Provider-specific behavior is documented and versioned
- [ ] Unknown/partial outcomes remain explicit
- [ ] Live enforcement defaults/gates are unchanged or reviewed

## Evidence

Link tests, logs, screenshots, or sanitized provider evidence. Do not include credentials.
