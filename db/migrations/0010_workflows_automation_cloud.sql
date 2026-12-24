CREATE TABLE workflows (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  description text NOT NULL DEFAULT '' CHECK (length(description) <= 1000),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','archived')),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  definition jsonb NOT NULL CHECK (octet_length(definition::text) <= 65536),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz,
  UNIQUE (workspace_id, id)
);
CREATE INDEX workflows_workspace_idx ON workflows(workspace_id, updated_at DESC);

CREATE TABLE automations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL,
  workflow_id uuid NOT NULL,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused','archived')),
  trigger_type text NOT NULL DEFAULT 'manual' CHECK (trigger_type IN ('manual','event','scheduled')),
  trigger_config jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, id),
  FOREIGN KEY (workspace_id, workflow_id) REFERENCES workflows(workspace_id, id) ON DELETE RESTRICT
);
CREATE INDEX automations_workspace_idx ON automations(workspace_id, created_at DESC);

CREATE TABLE automation_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL,
  automation_id uuid NOT NULL,
  workflow_id uuid NOT NULL,
  workflow_version integer NOT NULL CHECK (workflow_version > 0),
  definition_snapshot jsonb NOT NULL CHECK (octet_length(definition_snapshot::text) <= 65536),
  task_id uuid NOT NULL,
  started_by uuid REFERENCES users(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','running','awaiting_approval','succeeded','failed','cancelled')),
  idempotency_key text NOT NULL CHECK (length(idempotency_key) BETWEEN 1 AND 120),
  execution_id uuid,
  approval_request_id uuid,
  result text CHECK (result IS NULL OR length(result) <= 4000),
  error text CHECK (error IS NULL OR length(error) <= 500),
  created_at timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  UNIQUE (workspace_id, id),
  UNIQUE (workspace_id, automation_id, idempotency_key),
  FOREIGN KEY (workspace_id, automation_id) REFERENCES automations(workspace_id, id) ON DELETE CASCADE,
  FOREIGN KEY (workspace_id, workflow_id) REFERENCES workflows(workspace_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (workspace_id, task_id) REFERENCES tasks(workspace_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (workspace_id, execution_id) REFERENCES agent_executions(workspace_id, id) ON DELETE SET NULL (execution_id),
  FOREIGN KEY (workspace_id, approval_request_id) REFERENCES approval_requests(workspace_id, id) ON DELETE SET NULL (approval_request_id)
);
CREATE INDEX automation_runs_timeline_idx ON automation_runs(workspace_id, automation_id, created_at DESC);
CREATE UNIQUE INDEX automation_runs_one_active_idx ON automation_runs(workspace_id, automation_id)
  WHERE status IN ('queued','running','awaiting_approval');
CREATE INDEX automation_runs_execution_idx ON automation_runs(workspace_id, execution_id) WHERE execution_id IS NOT NULL;

CREATE TABLE cloud_deployments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  workflow_id uuid,
  agent_id uuid,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  state text NOT NULL DEFAULT 'draft' CHECK (state IN ('draft','pending','active','suspended','failed')),
  resource_config jsonb NOT NULL DEFAULT '{"cpuMilli":250,"memoryMb":256,"storageMb":100,"maxExecutionSeconds":120}'::jsonb,
  runtime_id text,
  last_error text CHECK (last_error IS NULL OR length(last_error) <= 500),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, id),
  CHECK (workflow_id IS NOT NULL OR agent_id IS NOT NULL),
  FOREIGN KEY (workspace_id, workflow_id) REFERENCES workflows(workspace_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (workspace_id, agent_id) REFERENCES agents(workspace_id, id) ON DELETE RESTRICT,
  CHECK (state = 'draft' OR runtime_id IS NOT NULL OR state IN ('pending','failed'))
);
CREATE INDEX cloud_deployments_workspace_idx ON cloud_deployments(workspace_id, created_at DESC);

CREATE TABLE workspace_runtime_settings (
  workspace_id uuid PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
  hosted_execution_enabled boolean NOT NULL DEFAULT false,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
