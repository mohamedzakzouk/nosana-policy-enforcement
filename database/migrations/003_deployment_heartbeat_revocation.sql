BEGIN;

-- Extend the existing action vocabulary without changing existing action rows.
ALTER TABLE enforcement_actions DROP CONSTRAINT IF EXISTS enforcement_actions_action_type_check;
ALTER TABLE enforcement_actions ADD CONSTRAINT enforcement_actions_action_type_check
  CHECK (action_type IN ('stop_job', 'stop_deployment', 'revoke_credentials', 'flag'));

-- Deployment stop operations use a dedicated outbox so the M2 job worker never
-- claims an action it does not understand.
CREATE TABLE IF NOT EXISTS deployment_enforcement_outbox (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  action_id UUID NOT NULL UNIQUE REFERENCES enforcement_actions(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','PROCESSING','COMPLETED','DEAD')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  available_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  locked_at TIMESTAMPTZ,
  lock_token UUID,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS deployment_outbox_ready_idx
  ON deployment_enforcement_outbox(status, available_at, created_at);

CREATE TABLE IF NOT EXISTS credential_revocation_outbox (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  action_id UUID NOT NULL UNIQUE REFERENCES enforcement_actions(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','PROCESSING','COMPLETED','DEAD')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  available_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  locked_at TIMESTAMPTZ,
  lock_token UUID,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS credential_revocation_outbox_ready_idx
  ON credential_revocation_outbox(status, available_at, created_at);


-- Resolution reason is recorded when an objectively cleared heartbeat incident
-- is automatically closed after a subsequent valid heartbeat.
ALTER TABLE incidents
  ADD COLUMN IF NOT EXISTS resolution_reason TEXT,
  ADD COLUMN IF NOT EXISTS resolved_at TIMESTAMPTZ;

-- Deployment targets and child-job observations are persisted independently.
ALTER TABLE enforcement_actions
  ADD COLUMN IF NOT EXISTS provider_deployment_id TEXT,
  ADD COLUMN IF NOT EXISTS provider_deployment_state TEXT,
  ADD COLUMN IF NOT EXISTS child_job_results JSONB;

CREATE TABLE IF NOT EXISTS deployment_enforcement_targets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  action_id UUID NOT NULL REFERENCES enforcement_actions(id) ON DELETE CASCADE,
  deployment_id TEXT NOT NULL,
  deployment_strategy TEXT NOT NULL DEFAULT 'unknown'
    CHECK (deployment_strategy IN ('standalone','scheduled','infinite','unknown')),
  child_job_address TEXT NOT NULL,
  initial_state TEXT,
  final_state TEXT,
  result TEXT NOT NULL DEFAULT 'PENDING'
    CHECK (result IN ('PENDING','STOPPED','STILL_ACTIVE','UNKNOWN','QUERY_FAILED')),
  evidence JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(action_id, child_job_address)
);
CREATE INDEX IF NOT EXISTS deployment_targets_action_idx
  ON deployment_enforcement_targets(action_id);

-- Heartbeat settings are attached to a registered workload. First heartbeat
-- establishes the baseline; no stale incident is raised before that point.
CREATE TABLE IF NOT EXISTS heartbeat_monitor_settings (
  workload_id UUID PRIMARY KEY REFERENCES workloads(id) ON DELETE CASCADE,
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  expected_interval_seconds INTEGER NOT NULL CHECK (expected_interval_seconds BETWEEN 5 AND 86400),
  grace_period_seconds INTEGER NOT NULL CHECK (grace_period_seconds BETWEEN 5 AND 604800),
  response_action TEXT NOT NULL DEFAULT 'flag'
    CHECK (response_action IN ('flag','stop_job','stop_deployment')),
  automatic_enforcement_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS workload_heartbeats (
  workload_id UUID PRIMARY KEY REFERENCES workloads(id) ON DELETE CASCADE,
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  agent_id TEXT NOT NULL,
  last_heartbeat_at TIMESTAMPTZ NOT NULL,
  last_event_row_id UUID NOT NULL REFERENCES events(id) ON DELETE RESTRICT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS workload_heartbeats_tenant_idx
  ON workload_heartbeats(tenant_id, last_heartbeat_at);

CREATE TABLE IF NOT EXISTS heartbeat_monitor_state (
  workload_id UUID PRIMARY KEY REFERENCES workloads(id) ON DELETE CASCADE,
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  state TEXT NOT NULL DEFAULT 'HEALTHY' CHECK (state IN ('HEALTHY','STALE','WAITING_FOR_FIRST_HEARTBEAT')),
  open_incident_id UUID REFERENCES incidents(id) ON DELETE SET NULL,
  last_checked_at TIMESTAMPTZ,
  stale_since TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS service_health (
  component TEXT PRIMARY KEY,
  last_success_at TIMESTAMPTZ NOT NULL,
  details JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS managed_delegated_credentials (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  agent_id TEXT NOT NULL,
  issuer TEXT NOT NULL,
  credential_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','REVOKED','UNSUPPORTED','UNKNOWN')),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  registered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revoked_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(tenant_id, issuer, credential_id)
);
CREATE INDEX IF NOT EXISTS managed_credentials_agent_idx
  ON managed_delegated_credentials(tenant_id, agent_id, status);

CREATE TABLE IF NOT EXISTS credential_revocation_results (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  action_id UUID NOT NULL REFERENCES enforcement_actions(id) ON DELETE CASCADE,
  managed_credential_id UUID NOT NULL REFERENCES managed_delegated_credentials(id) ON DELETE RESTRICT,
  issuer TEXT NOT NULL,
  credential_id TEXT NOT NULL,
  result TEXT NOT NULL CHECK (result IN ('REVOKED','ALREADY_REVOKED','FAILED','UNKNOWN','UNSUPPORTED')),
  evidence JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(action_id, managed_credential_id)
);

-- Automatically update the heartbeat ledger when a canonical heartbeat event
-- is accepted. This avoids coupling M3 to changes in the M1 ingestion handler.
CREATE OR REPLACE FUNCTION nosana_record_workload_heartbeat() RETURNS trigger AS $$
BEGIN
  IF NEW.event_type = 'agent.heartbeat' AND NEW.workload_id IS NOT NULL THEN
    -- Serialize accepted heartbeats with the monitor's per-workload scan so a
    -- concurrent heartbeat cannot be missed by a stale decision.
    PERFORM pg_advisory_xact_lock(hashtextextended('heartbeat:' || NEW.tenant_id::text || ':' || NEW.workload_id::text, 0));
    INSERT INTO workload_heartbeats(workload_id, tenant_id, agent_id, last_heartbeat_at, last_event_row_id)
    VALUES(NEW.workload_id, NEW.tenant_id, NEW.agent_id, NEW.received_at, NEW.id)
    ON CONFLICT(workload_id) DO UPDATE SET
      tenant_id = EXCLUDED.tenant_id,
      agent_id = EXCLUDED.agent_id,
      last_heartbeat_at = GREATEST(workload_heartbeats.last_heartbeat_at, EXCLUDED.last_heartbeat_at),
      last_event_row_id = CASE WHEN EXCLUDED.last_heartbeat_at >= workload_heartbeats.last_heartbeat_at
                               THEN EXCLUDED.last_event_row_id ELSE workload_heartbeats.last_event_row_id END,
      updated_at = NOW();
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_record_workload_heartbeat ON events;
CREATE TRIGGER trg_record_workload_heartbeat
AFTER INSERT ON events
FOR EACH ROW EXECUTE FUNCTION nosana_record_workload_heartbeat();

COMMIT;
