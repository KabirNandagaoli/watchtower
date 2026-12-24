CREATE TABLE provider_connections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (length(provider) BETWEEN 1 AND 80),
  encrypted_secret bytea,
  status text NOT NULL DEFAULT 'connected' CHECK (status IN ('connected', 'error', 'disconnected')),
  last_error text CHECK (last_error IS NULL OR length(last_error) <= 500),
  tested_at timestamptz,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, provider),
  CHECK (status <> 'connected' OR encrypted_secret IS NOT NULL),
  CHECK (status <> 'disconnected' OR encrypted_secret IS NULL)
);
CREATE INDEX provider_connections_workspace_idx ON provider_connections(workspace_id, provider);

CREATE TABLE workspace_tools (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 100),
  description text NOT NULL DEFAULT '' CHECK (length(description) <= 2000),
  adapter_id text NOT NULL CHECK (length(adapter_id) BETWEEN 1 AND 80),
  configuration jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(configuration) = 'object'),
  connection_status text NOT NULL DEFAULT 'registered' CHECK (connection_status IN ('registered', 'connected', 'disconnected', 'error')),
  last_error text CHECK (last_error IS NULL OR length(last_error) <= 500),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, id),
  UNIQUE (workspace_id, name)
);
CREATE INDEX workspace_tools_status_idx ON workspace_tools(workspace_id, connection_status, name);
