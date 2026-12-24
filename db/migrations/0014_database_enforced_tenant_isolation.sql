DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'watchtower_app') THEN
    RAISE EXCEPTION 'Create the restricted watchtower_app role before applying migration 0014.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'watchtower_app' AND (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb)) THEN
    RAISE EXCEPTION 'watchtower_app must not be superuser, BYPASSRLS, CREATEROLE or CREATEDB.';
  END IF;
END $$;

GRANT USAGE ON SCHEMA public TO watchtower_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  workspaces, workspace_memberships, workspace_events, workspace_jobs, workspace_invitations,
  workspace_feedback, workspace_runtime_settings, agents, tasks, task_notes, security_policies,
  security_policy_versions, policy_agent_assignments, authorization_decisions, approval_requests,
  provider_connections, workspace_tools, agent_executions, execution_actions, workflows, automations,
  automation_runs, cloud_deployments, external_agent_credentials, agent_gateway_requests,
  users, sessions, auth_tokens, early_access_applications, request_rate_limits
TO watchtower_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO watchtower_app;
REVOKE ALL ON TABLE schema_migrations FROM watchtower_app;

CREATE TABLE admin_audit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  action text NOT NULL CHECK(length(action) BETWEEN 1 AND 100),
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT INSERT ON admin_audit_events TO watchtower_app;

CREATE OR REPLACE FUNCTION watchtower_context_uuid(setting_name text)
RETURNS uuid
LANGUAGE sql STABLE PARALLEL SAFE
AS $$ SELECT NULLIF(current_setting(setting_name, true), '')::uuid $$;

CREATE OR REPLACE FUNCTION watchtower_session_user()
RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
  SELECT s.user_id FROM public.sessions s
  WHERE s.token_hash = NULLIF(current_setting('watchtower.session_token_hash', true), '')
    AND s.expires_at > now()
  LIMIT 1
$$;
REVOKE ALL ON FUNCTION watchtower_context_uuid(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION watchtower_session_user() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION watchtower_context_uuid(text), watchtower_session_user() TO watchtower_app;

ALTER TABLE sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE sessions FORCE ROW LEVEL SECURITY;
CREATE POLICY sessions_user_scope ON sessions
  USING (user_id = watchtower_context_uuid('watchtower.user_id')
         OR token_hash = NULLIF(current_setting('watchtower.session_token_hash', true), ''))
  WITH CHECK (user_id = watchtower_context_uuid('watchtower.user_id'));

ALTER TABLE workspace_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE workspace_memberships FORCE ROW LEVEL SECURITY;
CREATE POLICY workspace_membership_scope ON workspace_memberships
  USING (
    (workspace_id = watchtower_context_uuid('watchtower.workspace_id') AND user_id = watchtower_context_uuid('watchtower.user_id'))
    OR user_id = watchtower_session_user()
    OR user_id = watchtower_context_uuid('watchtower.user_id')
    OR user_id = watchtower_context_uuid('watchtower.provisioning_user_id')
  )
  WITH CHECK (
    (workspace_id = watchtower_context_uuid('watchtower.workspace_id') AND user_id = watchtower_context_uuid('watchtower.user_id'))
    OR (user_id = watchtower_context_uuid('watchtower.provisioning_user_id') AND workspace_id = watchtower_context_uuid('watchtower.workspace_id'))
  );

ALTER TABLE workspaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE workspaces FORCE ROW LEVEL SECURITY;
CREATE POLICY workspace_scope ON workspaces
  USING (
    (id = watchtower_context_uuid('watchtower.workspace_id') AND EXISTS (
      SELECT 1 FROM workspace_memberships m
      WHERE m.workspace_id = workspaces.id AND m.user_id = watchtower_context_uuid('watchtower.user_id')
    ))
    OR EXISTS (SELECT 1 FROM workspace_memberships m WHERE m.workspace_id = workspaces.id AND m.user_id = watchtower_session_user())
    OR EXISTS (SELECT 1 FROM workspace_memberships m WHERE m.workspace_id = workspaces.id AND m.user_id = watchtower_context_uuid('watchtower.user_id'))
    OR EXISTS (SELECT 1 FROM workspace_invitations i WHERE i.workspace_id = workspaces.id AND i.token_hash = NULLIF(current_setting('watchtower.invitation_token_hash', true), ''))
    OR (id = watchtower_context_uuid('watchtower.workspace_id') AND watchtower_context_uuid('watchtower.provisioning_user_id') IS NOT NULL)
    OR NULLIF(current_setting('watchtower.beta_admin_user_id',true),'') IS NOT NULL
  )
  WITH CHECK (
    id = watchtower_context_uuid('watchtower.workspace_id')
    OR watchtower_context_uuid('watchtower.provisioning_user_id') IS NOT NULL
  );

DO $$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'workspace_events','workspace_jobs','workspace_invitations','workspace_feedback','workspace_runtime_settings',
    'agents','tasks','task_notes','security_policies','security_policy_versions','policy_agent_assignments',
    'authorization_decisions','approval_requests','provider_connections','workspace_tools','agent_executions',
    'execution_actions','workflows','automations','automation_runs','cloud_deployments'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', table_name);
    EXECUTE format('CREATE POLICY tenant_workspace_scope ON %I USING ((workspace_id = watchtower_context_uuid(''watchtower.workspace_id'') AND EXISTS (SELECT 1 FROM workspace_memberships m WHERE m.workspace_id = %I.workspace_id AND m.user_id = watchtower_context_uuid(''watchtower.user_id''))) OR NULLIF(current_setting(''watchtower.beta_admin_user_id'',true),'''') IS NOT NULL) WITH CHECK ((workspace_id = watchtower_context_uuid(''watchtower.workspace_id'') AND EXISTS (SELECT 1 FROM workspace_memberships m WHERE m.workspace_id = %I.workspace_id AND m.user_id = watchtower_context_uuid(''watchtower.user_id''))) OR NULLIF(current_setting(''watchtower.beta_admin_user_id'',true),'''') IS NOT NULL)', table_name, table_name, table_name, table_name);
  END LOOP;
END $$;

ALTER TABLE external_agent_credentials ENABLE ROW LEVEL SECURITY;
ALTER TABLE external_agent_credentials FORCE ROW LEVEL SECURITY;
CREATE POLICY external_agent_credential_scope ON external_agent_credentials
  USING (
    (workspace_id = watchtower_context_uuid('watchtower.workspace_id')
      AND EXISTS (SELECT 1 FROM workspace_memberships m WHERE m.workspace_id=external_agent_credentials.workspace_id AND m.user_id=watchtower_context_uuid('watchtower.user_id')))
    OR token_hash = NULLIF(current_setting('watchtower.external_token_hash', true), '')
    OR NULLIF(current_setting('watchtower.beta_admin_user_id',true),'') IS NOT NULL
  )
  WITH CHECK ((workspace_id = watchtower_context_uuid('watchtower.workspace_id') AND EXISTS (SELECT 1 FROM workspace_memberships m WHERE m.workspace_id=external_agent_credentials.workspace_id AND m.user_id=watchtower_context_uuid('watchtower.user_id'))) OR NULLIF(current_setting('watchtower.beta_admin_user_id',true),'') IS NOT NULL);

ALTER TABLE agent_gateway_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE agent_gateway_requests FORCE ROW LEVEL SECURITY;
CREATE POLICY agent_gateway_request_scope ON agent_gateway_requests
  USING ((workspace_id = watchtower_context_uuid('watchtower.workspace_id') AND EXISTS (SELECT 1 FROM workspace_memberships m WHERE m.workspace_id=agent_gateway_requests.workspace_id AND m.user_id=watchtower_context_uuid('watchtower.user_id'))) OR NULLIF(current_setting('watchtower.beta_admin_user_id',true),'') IS NOT NULL)
  WITH CHECK ((workspace_id = watchtower_context_uuid('watchtower.workspace_id') AND EXISTS (SELECT 1 FROM workspace_memberships m WHERE m.workspace_id=agent_gateway_requests.workspace_id AND m.user_id=watchtower_context_uuid('watchtower.user_id'))) OR NULLIF(current_setting('watchtower.beta_admin_user_id',true),'') IS NOT NULL);

ALTER TABLE workspaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE workspaces FORCE ROW LEVEL SECURITY;

ALTER TABLE workspace_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE workspace_invitations FORCE ROW LEVEL SECURITY;
DROP POLICY tenant_workspace_scope ON workspace_invitations;
CREATE POLICY workspace_invitation_scope ON workspace_invitations
  USING (
    workspace_id = watchtower_context_uuid('watchtower.workspace_id')
    OR token_hash = NULLIF(current_setting('watchtower.invitation_token_hash', true), '')
    OR NULLIF(current_setting('watchtower.beta_admin_user_id',true),'') IS NOT NULL
  )
  WITH CHECK (workspace_id = watchtower_context_uuid('watchtower.workspace_id') AND watchtower_context_uuid('watchtower.user_id') IS NOT NULL);

ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO watchtower_app;
