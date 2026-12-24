CREATE TABLE agent_executions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  agent_id uuid NOT NULL,
  task_id uuid NOT NULL,
  started_by uuid REFERENCES users(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'awaiting_approval', 'succeeded', 'failed', 'cancelled')),
  provider text NOT NULL,
  model text NOT NULL,
  result text,
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  UNIQUE (workspace_id, id),
  CONSTRAINT executions_workspace_agent_fk FOREIGN KEY (workspace_id, agent_id) REFERENCES agents(workspace_id, id) ON DELETE RESTRICT,
  CONSTRAINT executions_workspace_task_fk FOREIGN KEY (workspace_id, task_id) REFERENCES tasks(workspace_id, id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX agent_executions_active_task_idx ON agent_executions(workspace_id, task_id)
  WHERE status IN ('running', 'awaiting_approval');
CREATE INDEX agent_executions_timeline_idx ON agent_executions(workspace_id, created_at DESC);

CREATE TABLE execution_actions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL,
  execution_id uuid NOT NULL,
  sequence integer NOT NULL CHECK (sequence > 0),
  tool_name text NOT NULL CHECK (length(tool_name) BETWEEN 1 AND 100),
  action text NOT NULL CHECK (length(action) BETWEEN 1 AND 120),
  arguments jsonb NOT NULL DEFAULT '{}'::jsonb,
  authorization_decision_id uuid REFERENCES authorization_decisions(id) ON DELETE SET NULL,
  approval_request_id uuid REFERENCES approval_requests(id) ON DELETE SET NULL,
  status text NOT NULL CHECK (status IN ('blocked', 'awaiting_approval', 'approved', 'executing', 'executed', 'rejected', 'failed')),
  result jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, id),
  UNIQUE (workspace_id, execution_id, sequence),
  FOREIGN KEY (workspace_id, execution_id) REFERENCES agent_executions(workspace_id, id) ON DELETE CASCADE
);
CREATE INDEX execution_actions_timeline_idx ON execution_actions(workspace_id, execution_id, sequence);

CREATE TABLE task_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL,
  task_id uuid NOT NULL,
  execution_id uuid NOT NULL,
  body text NOT NULL CHECK (length(body) BETWEEN 1 AND 2000),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (workspace_id, task_id) REFERENCES tasks(workspace_id, id) ON DELETE CASCADE,
  FOREIGN KEY (workspace_id, execution_id) REFERENCES agent_executions(workspace_id, id) ON DELETE CASCADE
);
CREATE INDEX task_notes_timeline_idx ON task_notes(workspace_id, task_id, created_at DESC);
