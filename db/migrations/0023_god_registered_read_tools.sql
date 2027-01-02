CREATE TABLE god_registered_read_tools (
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  tool_name text NOT NULL CHECK (tool_name ~ '^[a-z][a-z0-9_.:-]{0,119}$'),
  reviewed_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  reviewed_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  PRIMARY KEY (workspace_id, tool_name)
);

ALTER TABLE god_registered_read_tools ENABLE ROW LEVEL SECURITY;
ALTER TABLE god_registered_read_tools FORCE ROW LEVEL SECURITY;

CREATE POLICY god_registered_read_tools_workspace_select
  ON god_registered_read_tools FOR SELECT
  USING (workspace_id = nullif(current_setting('watchtower.workspace_id', true), '')::uuid);

CREATE POLICY god_registered_read_tools_workspace_insert
  ON god_registered_read_tools FOR INSERT
  WITH CHECK (
    workspace_id = nullif(current_setting('watchtower.workspace_id', true), '')::uuid
    AND reviewed_by = nullif(current_setting('watchtower.user_id', true), '')::uuid
  );

CREATE POLICY god_registered_read_tools_workspace_update
  ON god_registered_read_tools FOR UPDATE
  USING (workspace_id = nullif(current_setting('watchtower.workspace_id', true), '')::uuid)
  WITH CHECK (workspace_id = nullif(current_setting('watchtower.workspace_id', true), '')::uuid);

GRANT SELECT, INSERT, UPDATE ON god_registered_read_tools TO watchtower_app;
