# Quickstart — M4 Operator Console

This guide assumes M1, M2, and M3 are already installed in the same repository and their migrations have been applied.

## 1. Install M4

From the root of `nosana_m1_starter`:

```bash
bash milestone4/apply-m4.sh
npm run db:migrate:m4
```

The installer backs up replaced application/auth files under `.m4-backup/`, adds M4 files, and updates `package.json` scripts. It adds no new root runtime dependency.

## 2. Validate and test

```bash
npm run m4:policy-validate
npm run typecheck
npm test
npm run m4:sdk-build
```

## 3. Start the service

```bash
npm run dev
```

Check:

```bash
curl -i http://127.0.0.1:3000/health/ready
```

## 4. Create the first operator account

In a second terminal, from the project root:

```bash
npm run m4:operator:create
```

The CLI reads `ADMIN_API_KEY` from `.env`, asks for the tenant UUID and role, and prompts for a password without echoing it. Use the role `owner` for the primary tenant operator. It does not print the admin key or the new password.

## 5. Open the operator UI

Visit:

```text
http://127.0.0.1:3000/operator
```

Sign in with the operator account. Choose the workspace from the selector. The views show policies, incidents, enforcement attempts, workload mappings, and integration health.

## 6. Validate templates and replay an event

Validate templates:

```bash
npm run m4:policy-validate
```

Replay a test event after registering a producer for `agent-demo` and exporting its producer token:

```bash
export PRODUCER_TOKEN='YOUR_PRODUCER_TOKEN'
export INGESTION_URL='http://127.0.0.1:3000/v1/events'
npm run m4:event:replay -- --file examples/fixtures/tool-invoked.json
```

To submit the same event twice and test deduplication:

```bash
npm run m4:event:replay -- --file examples/fixtures/tool-invoked.json --repeat 2
```

The fixture's `agent_id` must match the producer credential binding and registered workload. Reusing the event ID should return an accepted response once and a duplicate response on subsequent sends.

## 7. Production notes

Use HTTPS, `NODE_ENV=production`, strong unique secrets, PostgreSQL backups, and an external uptime check. Do not expose the bootstrap admin bearer key to a browser. Keep M2/M3 live controls disabled until their provider acceptance tests are complete.
