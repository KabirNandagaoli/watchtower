DROP POLICY early_access_admin_scope ON early_access_applications;
CREATE POLICY early_access_public_registration ON early_access_applications
  FOR INSERT WITH CHECK (status = 'pending' AND reviewed_by IS NULL AND reviewed_at IS NULL);
CREATE POLICY early_access_admin_read ON early_access_applications
  FOR SELECT USING (NULLIF(current_setting('watchtower.beta_admin_user_id',true),'') IS NOT NULL);
CREATE POLICY early_access_admin_update ON early_access_applications
  FOR UPDATE
  USING (NULLIF(current_setting('watchtower.beta_admin_user_id',true),'') IS NOT NULL)
  WITH CHECK (NULLIF(current_setting('watchtower.beta_admin_user_id',true),'') IS NOT NULL);
CREATE POLICY early_access_admin_delete ON early_access_applications
  FOR DELETE USING (NULLIF(current_setting('watchtower.beta_admin_user_id',true),'') IS NOT NULL);
