# Public Repository and Versioned Release Checklist

## Repository setup

- [ ] Create public repository under the project owner's GitHub account.
- [ ] Repository URL: `[OWNER]/[REPOSITORY]` (fill only after creation).
- [ ] Add Apache-2.0 license.
- [ ] Add README, quickstart, M1–M4 architecture/specifications, API docs, SDK guide, and policy templates.
- [ ] Add CONTRIBUTING and SECURITY policies.
- [ ] Enable issue tracker and publish the bug/feature templates.
- [ ] Enable pull-request template and CI workflow.
- [ ] Protect the default branch and require CI before merge.
- [ ] Add release tags using semantic versioning after a clean CI run.

## Source and dependency readiness

- [ ] Migrations 001–004 apply in order on a clean database.
- [ ] `npm ci` succeeds from a clean clone.
- [ ] `npm run typecheck` passes.
- [ ] `npm test` passes.
- [ ] `npm run build` passes.
- [ ] `npm run m4:policy-validate` passes.
- [ ] `npm run m4:sdk-build` passes.
- [ ] `npm audit` reviewed; no unresolved critical/high issue is silently ignored.
- [ ] No `.env`, tokens, private keys, provider keys, database dumps, or personal test data are committed.

## Functional acceptance

- [ ] New operator follows the quickstart without undocumented steps.
- [ ] Tenant-scoped UI/RBAC checks pass, including cross-tenant negative tests.
- [ ] Policies, incidents, enforcement history, workload mapping, and integration health render correctly.
- [ ] Templates validate and template assumptions are documented.
- [ ] SDK retry keeps the same event ID and payload.
- [ ] Fixture replay demonstrates deduplication.
- [ ] Direct ingestion works without Voight.
- [ ] Live Nosana job/deployment/credential claims have the required earlier milestone evidence.

## Release evidence

- [ ] End-to-end demo video recorded by the project team.
- [ ] Benchmark/test report filled with actual measurements.
- [ ] GPU pilot report includes actual workload IDs, GPU types/counts, runtime, and GPU-hours.
- [ ] Validation register V-01–V-13 updated with evidence and unresolved items.
- [ ] Known limitations are published.
- [ ] Data retention periods, export workflow, deletion workflow, backup policy, and optional Voight data sharing are documented and approved before production use.
- [ ] Release notes include version, migration range, breaking changes, security notes, and verified provider versions.

## Version metadata

The package is a pre-release scaffold tagged `0.1.0-rc.1` in `release/version.json`. Create a public Git tag and GitHub release only after all required checks have actually passed.
