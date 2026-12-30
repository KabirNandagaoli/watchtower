CREATE TABLE god_workspace_settings (
  workspace_id uuid PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
  operating_mode text NOT NULL DEFAULT 'supervised' CHECK (operating_mode IN ('autonomous','supervised')),
  trial_credits integer NOT NULL DEFAULT 25 CHECK (trial_credits >= 0 AND trial_credits <= 10000),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE god_decisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  actor_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  agent_id uuid REFERENCES agents(id) ON DELETE SET NULL,
  action text NOT NULL CHECK (length(action) BETWEEN 1 AND 160),
  risk_level text NOT NULL CHECK (risk_level IN ('low','medium','high','critical')),
  outcome text NOT NULL CHECK (outcome IN ('allow','review','block')),
  rationale text NOT NULL,
  credits_charged integer NOT NULL DEFAULT 1 CHECK (credits_charged >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE god_workspace_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE god_workspace_settings FORCE ROW LEVEL SECURITY;
ALTER TABLE god_decisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE god_decisions FORCE ROW LEVEL SECURITY;
CREATE POLICY god_settings_workspace_select ON god_workspace_settings FOR SELECT USING (workspace_id = NULLIF(current_setting('watchtower.workspace_id', true),'')::uuid);
CREATE POLICY god_settings_workspace_insert ON god_workspace_settings FOR INSERT WITH CHECK (workspace_id = NULLIF(current_setting('watchtower.workspace_id', true),'')::uuid);
CREATE POLICY god_settings_workspace_update ON god_workspace_settings FOR UPDATE USING (workspace_id = NULLIF(current_setting('watchtower.workspace_id', true),'')::uuid) WITH CHECK (workspace_id = NULLIF(current_setting('watchtower.workspace_id', true),'')::uuid);
CREATE POLICY god_decisions_workspace_select ON god_decisions FOR SELECT USING (workspace_id = NULLIF(current_setting('watchtower.workspace_id', true),'')::uuid);
CREATE POLICY god_decisions_workspace_insert ON god_decisions FOR INSERT WITH CHECK (workspace_id = NULLIF(current_setting('watchtower.workspace_id', true),'')::uuid);
GRANT SELECT, INSERT, UPDATE ON god_workspace_settings TO watchtower_app;
GRANT SELECT, INSERT ON god_decisions TO watchtower_app;
