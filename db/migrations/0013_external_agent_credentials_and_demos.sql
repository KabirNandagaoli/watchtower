ALTER TABLE workspaces ADD COLUMN is_demo boolean NOT NULL DEFAULT false;

CREATE TABLE external_agent_credentials (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL,
  agent_id uuid NOT NULL,
  label text NOT NULL CHECK (length(label) BETWEEN 1 AND 100),
  token_hash text NOT NULL CHECK (length(token_hash) = 64),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  last_used_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, id),
  UNIQUE (token_hash),
  FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE,
  FOREIGN KEY (workspace_id, agent_id) REFERENCES agents(workspace_id, id) ON DELETE CASCADE
);
CREATE INDEX external_agent_credentials_agent_idx ON external_agent_credentials(workspace_id, agent_id, created_at DESC);

CREATE TABLE agent_gateway_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL,
  credential_id uuid NOT NULL,
  agent_id uuid NOT NULL,
  client_request_id uuid NOT NULL,
  authorization_request_id uuid NOT NULL DEFAULT gen_random_uuid(),
  action text NOT NULL CHECK (length(action) BETWEEN 1 AND 120),
  decision_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, id),
  UNIQUE (workspace_id, credential_id, client_request_id),
  UNIQUE (workspace_id, authorization_request_id),
  FOREIGN KEY (workspace_id, credential_id) REFERENCES external_agent_credentials(workspace_id, id) ON DELETE CASCADE,
  FOREIGN KEY (workspace_id, agent_id) REFERENCES agents(workspace_id, id) ON DELETE CASCADE,
  FOREIGN KEY (workspace_id, decision_id) REFERENCES authorization_decisions(workspace_id, id) ON DELETE SET NULL (decision_id)
);
CREATE INDEX agent_gateway_request_timeline_idx ON agent_gateway_requests(workspace_id, agent_id, created_at DESC);
