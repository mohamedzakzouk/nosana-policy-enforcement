BEGIN;

CREATE TABLE IF NOT EXISTS tenants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS producers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  credential_hash TEXT NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, name)
);
CREATE INDEX IF NOT EXISTS producers_tenant_idx ON producers(tenant_id);
CREATE INDEX IF NOT EXISTS producers_tenant_agent_idx ON producers(tenant_id, agent_id);

CREATE TABLE IF NOT EXISTS workloads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  agent_id TEXT NOT NULL,
  nosana_job_address TEXT,
  nosana_deployment_id TEXT,
  deployment_strategy TEXT NOT NULL DEFAULT 'standalone'
    CHECK (deployment_strategy IN ('standalone', 'scheduled', 'infinite', 'unknown')),
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, agent_id),
  CHECK (nosana_job_address IS NOT NULL OR nosana_deployment_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS workloads_tenant_job_idx ON workloads(tenant_id, nosana_job_address);

CREATE TABLE IF NOT EXISTS policies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  agent_id TEXT NOT NULL,
  name TEXT NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  current_version INTEGER NOT NULL DEFAULT 1 CHECK (current_version > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, agent_id, name)
);
CREATE INDEX IF NOT EXISTS policies_active_agent_idx ON policies(tenant_id, agent_id) WHERE enabled = TRUE;

CREATE TABLE IF NOT EXISTS policy_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  policy_id UUID NOT NULL REFERENCES policies(id) ON DELETE CASCADE,
  version INTEGER NOT NULL CHECK (version > 0),
  definition JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (policy_id, version)
);

CREATE TABLE IF NOT EXISTS events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  producer_id UUID NOT NULL REFERENCES producers(id) ON DELETE RESTRICT,
  event_id UUID NOT NULL,
  schema_version TEXT NOT NULL,
  event_type TEXT NOT NULL,
  occurred_at TIMESTAMPTZ NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  agent_id TEXT NOT NULL,
  workload_id UUID REFERENCES workloads(id) ON DELETE SET NULL,
  nosana_job_address TEXT,
  nosana_deployment_id TEXT,
  tool_name TEXT,
  transaction_correlation_id TEXT,
  transaction_network TEXT,
  transaction_asset_id TEXT,
  transaction_amount_atomic NUMERIC(78, 0),
  transaction_status TEXT CHECK (transaction_status IN ('pending', 'confirmed', 'failed')),
  transaction_signature TEXT,
  raw_payload JSONB NOT NULL,
  UNIQUE (tenant_id, producer_id, event_id)
);
CREATE INDEX IF NOT EXISTS events_agent_received_idx ON events(tenant_id, agent_id, received_at DESC);
CREATE INDEX IF NOT EXISTS events_policy_window_idx ON events(tenant_id, agent_id, event_type, received_at DESC);
CREATE INDEX IF NOT EXISTS events_workload_idx ON events(tenant_id, workload_id, received_at DESC);

CREATE TABLE IF NOT EXISTS transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  agent_id TEXT NOT NULL,
  correlation_id TEXT NOT NULL,
  network TEXT NOT NULL,
  asset_id TEXT NOT NULL,
  amount_atomic NUMERIC(78, 0) NOT NULL CHECK (amount_atomic >= 0),
  status TEXT NOT NULL CHECK (status IN ('pending', 'confirmed', 'failed')),
  signature TEXT,
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  confirmed_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, agent_id, correlation_id)
);
CREATE INDEX IF NOT EXISTS transactions_spend_window_idx
  ON transactions(tenant_id, agent_id, network, asset_id, status, confirmed_at, first_seen_at);

CREATE TABLE IF NOT EXISTS policy_decisions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  event_row_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  policy_id UUID NOT NULL REFERENCES policies(id) ON DELETE CASCADE,
  policy_version INTEGER NOT NULL,
  rule_id TEXT NOT NULL,
  result TEXT NOT NULL CHECK (result IN ('MATCH', 'NO_MATCH', 'INSUFFICIENT_DATA')),
  matched BOOLEAN NOT NULL,
  evaluation JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS decisions_tenant_created_idx ON policy_decisions(tenant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS incidents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  agent_id TEXT NOT NULL,
  workload_id UUID REFERENCES workloads(id) ON DELETE SET NULL,
  policy_id UUID NOT NULL REFERENCES policies(id) ON DELETE RESTRICT,
  policy_version INTEGER NOT NULL,
  rule_id TEXT NOT NULL,
  triggering_event_id UUID NOT NULL REFERENCES events(id) ON DELETE RESTRICT,
  state TEXT NOT NULL DEFAULT 'OPEN'
    CHECK (state IN ('OPEN', 'ACKNOWLEDGED', 'ENFORCEMENT_PENDING', 'ENFORCING', 'CONTAINED', 'PARTIALLY_CONTAINED', 'FAILED', 'RESOLVED')),
  summary TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS incidents_tenant_created_idx ON incidents(tenant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS enforcement_actions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  incident_id UUID NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
  action_type TEXT NOT NULL CHECK (action_type IN ('stop_job', 'stop_deployment', 'flag')),
  mode TEXT NOT NULL CHECK (mode IN ('dry_run', 'live')),
  state TEXT NOT NULL CHECK (state IN ('DRY_RUN_RECORDED', 'PENDING', 'DISPATCHED', 'CONFIRMED', 'FAILED', 'UNKNOWN', 'PARTIAL')),
  idempotency_key UUID NOT NULL UNIQUE,
  action_payload JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  entity_type TEXT NOT NULL,
  entity_id UUID NOT NULL,
  event_type TEXT NOT NULL,
  payload JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS audit_tenant_created_idx ON audit_events(tenant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMIT;
