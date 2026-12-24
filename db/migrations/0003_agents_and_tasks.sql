CREATE TABLE agents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 100),
  description text NOT NULL DEFAULT '' CHECK (length(description) <= 1000),
  purpose text NOT NULL DEFAULT '' CHECK (length(purpose) <= 2000),
  instructions text NOT NULL DEFAULT '' CHECK (length(instructions) <= 12000),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'archived')),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, id)
);
CREATE INDEX agents_workspace_created_idx ON agents(workspace_id, created_at DESC);
CREATE INDEX agents_workspace_status_idx ON agents(workspace_id, status);

CREATE TABLE tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  agent_id uuid NOT NULL,
  title text NOT NULL CHECK (length(title) BETWEEN 1 AND 180),
  description text NOT NULL DEFAULT '' CHECK (length(description) <= 4000),
  instructions text NOT NULL DEFAULT '' CHECK (length(instructions) <= 12000),
  priority text NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'pending', 'in_progress', 'completed', 'failed')),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  UNIQUE (workspace_id, id),
  CONSTRAINT tasks_workspace_agent_fk FOREIGN KEY (workspace_id, agent_id)
    REFERENCES agents(workspace_id, id) ON DELETE RESTRICT
);
CREATE INDEX tasks_workspace_created_idx ON tasks(workspace_id, created_at DESC);
CREATE INDEX tasks_workspace_status_idx ON tasks(workspace_id, status, updated_at DESC);
CREATE INDEX tasks_workspace_agent_idx ON tasks(workspace_id, agent_id);

CREATE TABLE task_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL,
  task_id uuid NOT NULL,
  actor_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  change_type text NOT NULL CHECK (change_type IN ('created', 'updated', 'status_changed')),
  from_status text CHECK (from_status IS NULL OR from_status IN ('draft', 'pending', 'in_progress', 'completed', 'failed')),
  to_status text CHECK (to_status IS NULL OR to_status IN ('draft', 'pending', 'in_progress', 'completed', 'failed')),
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT task_history_workspace_task_fk FOREIGN KEY (workspace_id, task_id)
    REFERENCES tasks(workspace_id, id) ON DELETE CASCADE
);
CREATE INDEX task_history_timeline_idx ON task_history(workspace_id, task_id, created_at DESC, id DESC);
