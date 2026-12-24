ALTER TABLE admin_audit_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_audit_events FORCE ROW LEVEL SECURITY;
CREATE POLICY beta_admin_audit_insert ON admin_audit_events
  FOR INSERT WITH CHECK (admin_user_id = watchtower_context_uuid('watchtower.beta_admin_user_id'));

ALTER TABLE early_access_applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE early_access_applications FORCE ROW LEVEL SECURITY;
CREATE POLICY early_access_admin_scope ON early_access_applications
  USING (NULLIF(current_setting('watchtower.beta_admin_user_id',true),'') IS NOT NULL)
  WITH CHECK (NULLIF(current_setting('watchtower.beta_admin_user_id',true),'') IS NOT NULL);
