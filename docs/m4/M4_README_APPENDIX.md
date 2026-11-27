
## Milestone 4 — Operator UI and public developer experience

M4 adds a tenant-scoped operator console at `/operator`, operator accounts and sessions, policy enable/disable controls, incident and enforcement history, workload/health views, a small agent SDK, CLI policy validation and event-fixture replay, and three policy templates.

See `docs/m4/MILESTONE_4_IMPLEMENTATION.md`, `docs/m4/QUICKSTART.md`, and `docs/m4/AGENT_INTEGRATION.md`. Install by running `bash milestone4/apply-m4.sh`, then `npm run db:migrate:m4`. M4 does not replace the M1–M3 service or provider workers. Live enforcement remains governed by the earlier milestone gates.

Data handling boundaries and the current lack of self-service export/deletion are documented in `docs/m4/DATA_RETENTION.md`. Define retention and backup procedures before production use.
