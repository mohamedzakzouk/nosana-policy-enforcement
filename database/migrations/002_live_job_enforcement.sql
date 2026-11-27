BEGIN;

-- M2 additive migration. Does not modify or remove M1 tables/data.
CREATE TABLE IF NOT EXISTS nosana_operator_credentials (
  tenant_id UUID PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  credential_kind TEXT NOT NULL DEFAULT 'api_key' CHECK (credential_kind IN ('api_key')),
  encrypted_secret TEXT NOT NULL,
  encryption_key_version TEXT NOT NULL DEFAULT 'v1',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS enforcement_outbox (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  action_id UUID NOT NULL UNIQUE REFERENCES enforcement_actions(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING', 'PROCESSING', 'COMPLETED', 'DEAD')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  available_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  locked_at TIMESTAMPTZ,
  lock_token UUID,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS enforcement_outbox_ready_idx
  ON enforcement_outbox(status, available_at, created_at);

CREATE TABLE IF NOT EXISTS enforcement_attempts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  action_id UUID NOT NULL REFERENCES enforcement_actions(id) ON DELETE CASCADE,
  attempt_number INTEGER NOT NULL CHECK (attempt_number > 0),
  phase TEXT NOT NULL CHECK (phase IN ('PRECHECK', 'STOP_REQUEST', 'RECONCILIATION')),
  outcome TEXT NOT NULL CHECK (outcome IN ('SUCCEEDED', 'FAILED', 'UNKNOWN', 'SKIPPED')),
  provider_outcome TEXT,
  provider_tx TEXT,
  provider_state TEXT,
  response JSONB,
  error_code TEXT,
  error_message TEXT,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at TIMESTAMPTZ,
  UNIQUE(action_id, attempt_number, phase)
);
CREATE INDEX IF NOT EXISTS enforcement_attempts_action_idx
  ON enforcement_attempts(action_id, started_at);

ALTER TABLE enforcement_actions
  ADD COLUMN IF NOT EXISTS provider_name TEXT,
  ADD COLUMN IF NOT EXISTS provider_job_address TEXT,
  ADD COLUMN IF NOT EXISTS provider_outcome TEXT,
  ADD COLUMN IF NOT EXISTS provider_tx TEXT,
  ADD COLUMN IF NOT EXISTS provider_response JSONB,
  ADD COLUMN IF NOT EXISTS confirmed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS last_error TEXT,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

COMMIT;
