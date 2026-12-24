CREATE TABLE security_policies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  current_version integer NOT NULL DEFAULT 1 CHECK (current_version > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, id)
);

CREATE TABLE security_policy_versions (
  workspace_id uuid NOT NULL,
  policy_id uuid NOT NULL,
  version integer NOT NULL CHECK (version > 0),
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 100),
  description text NOT NULL DEFAULT '' CHECK (length(description) <= 2000),
  is_active boolean NOT NULL DEFAULT true,
  rules jsonb NOT NULL CHECK (jsonb_typeof(rules) = 'array'),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, policy_id, version),
  FOREIGN KEY (workspace_id, policy_id) REFERENCES security_policies(workspace_id, id) ON DELETE CASCADE
);

CREATE TABLE policy_agent_assignments (
  workspace_id uuid NOT NULL,
  agent_id uuid NOT NULL,
  policy_id uuid NOT NULL,
  assigned_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, agent_id, policy_id),
  FOREIGN KEY (workspace_id, agent_id) REFERENCES agents(workspace_id, id) ON DELETE CASCADE,
  FOREIGN KEY (workspace_id, policy_id) REFERENCES security_policies(workspace_id, id) ON DELETE CASCADE
);
CREATE INDEX policy_agent_policy_idx ON policy_agent_assignments(workspace_id, policy_id);

CREATE TABLE authorization_decisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  agent_id uuid,
  requested_agent_id text NOT NULL CHECK (length(requested_agent_id) BETWEEN 1 AND 120),
  actor_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  request_id uuid,
  action text NOT NULL CHECK (length(action) BETWEEN 1 AND 120),
  decision text NOT NULL CHECK (decision IN ('ALLOW', 'BLOCK', 'REVIEW')),
  reason text NOT NULL CHECK (length(reason) BETWEEN 1 AND 240),
  policy_versions jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(policy_versions) = 'array'),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, id),
  FOREIGN KEY (workspace_id, agent_id) REFERENCES agents(workspace_id, id) ON DELETE SET NULL (agent_id)
);
CREATE UNIQUE INDEX authorization_decisions_request_idx ON authorization_decisions(workspace_id, request_id) WHERE request_id IS NOT NULL;
CREATE INDEX authorization_decisions_timeline_idx ON authorization_decisions(workspace_id, created_at DESC, id DESC);
CREATE INDEX authorization_decisions_agent_idx ON authorization_decisions(workspace_id, requested_agent_id, created_at DESC);

CREATE TABLE approval_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL,
  decision_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  requested_by uuid REFERENCES users(id) ON DELETE SET NULL,
  resolved_by uuid REFERENCES users(id) ON DELETE SET NULL,
  resolved_at timestamptz,
  comment text CHECK (comment IS NULL OR length(comment) <= 1000),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, id),
  UNIQUE (workspace_id, decision_id),
  FOREIGN KEY (workspace_id, decision_id) REFERENCES authorization_decisions(workspace_id, id) ON DELETE CASCADE
);
CREATE INDEX approval_requests_pending_idx ON approval_requests(workspace_id, created_at) WHERE status = 'pending';
