# CLI and SDK Reference

## Policy template validation

```bash
npm run m4:policy-validate
npm run policy:validate -- policies/templates/rate-limited-scout.yaml
```

The M4 aggregate validator loads each YAML template and validates it using the current M3 `PolicyDefinitionSchema`. It checks syntax and supported rule/action fields; it does not certify that the chosen threshold, asset, tool names, or action is safe for a particular agent.

## Event fixture replay

```bash
PRODUCER_TOKEN='...' INGESTION_URL='http://127.0.0.1:3000/v1/events' \
  npm run m4:event:replay -- --file examples/fixtures/tool-invoked.json
```

Repeat the exact fixture to exercise service deduplication:

```bash
npm run m4:event:replay -- --file examples/fixtures/tool-invoked.json --repeat 2
```

The CLI preserves the fixture's `event_id` across repeated sends. Use new fixture IDs for new logical events. It supports a single event object or an array of event objects.

## Operator bootstrap

```bash
npm run m4:operator:create
```

The bootstrap CLI prompts for email, tenant UUID, role, and a hidden password. It reads `ADMIN_API_KEY` from `.env` and sends the account creation request to `M4_API_URL` or `http://127.0.0.1:3000` by default.

## Agent SDK package

Path: `packages/nosana-agent-sdk`

Build:

```bash
npm run m4:sdk-build
```

Exports:

- `PolicyAgentClient`
- `AgentEvent`, `AgentEventType`, `TransactionEvent`
- `readNosanaIdentity`

`PolicyAgentClient.createToolInvocation(toolName, metadata?)` creates a versioned `tool.invoked` event.
`PolicyAgentClient.createTransactionEvent(transaction)` creates a transaction lifecycle event.
`PolicyAgentClient.createHeartbeat(metadata?)` creates an `agent.heartbeat` event.
`PolicyAgentClient.emit(event)` delivers the event and returns HTTP status, duplicate indicator, response body, and event ID.

Retries reuse the same serialized payload. Non-retryable 4xx responses fail immediately (except HTTP 429, which is retried).
