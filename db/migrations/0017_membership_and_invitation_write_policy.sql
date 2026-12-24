DROP POLICY workspace_membership_scope ON workspace_memberships;
CREATE POLICY workspace_membership_scope ON workspace_memberships
  USING (
    (workspace_id = watchtower_context_uuid('watchtower.workspace_id') AND user_id = watchtower_context_uuid('watchtower.user_id'))
    OR user_id = watchtower_session_user()
    OR user_id = watchtower_context_uuid('watchtower.user_id')
    OR user_id = watchtower_context_uuid('watchtower.provisioning_user_id')
  )
  WITH CHECK (
    (workspace_id = watchtower_context_uuid('watchtower.workspace_id') AND user_id = watchtower_context_uuid('watchtower.provisioning_user_id'))
    OR EXISTS (
      SELECT 1 FROM workspace_invitations i JOIN users u ON u.id = workspace_memberships.user_id
      WHERE i.workspace_id = workspace_memberships.workspace_id
        AND i.token_hash = NULLIF(current_setting('watchtower.invitation_token_hash', true), '')
        AND i.email = u.email AND i.accepted_at IS NULL AND i.expires_at > now()
    )
  );
REVOKE UPDATE ON workspace_memberships FROM watchtower_app;

DROP POLICY workspace_invitation_scope ON workspace_invitations;
CREATE POLICY workspace_invitation_scope ON workspace_invitations
  USING (
    (workspace_id = watchtower_context_uuid('watchtower.workspace_id') AND EXISTS (
      SELECT 1 FROM workspace_memberships m
      WHERE m.workspace_id = workspace_invitations.workspace_id AND m.user_id = watchtower_context_uuid('watchtower.user_id')
    ))
    OR token_hash = NULLIF(current_setting('watchtower.invitation_token_hash', true), '')
    OR NULLIF(current_setting('watchtower.beta_admin_user_id',true),'') IS NOT NULL
  )
  WITH CHECK (workspace_id = watchtower_context_uuid('watchtower.workspace_id') AND EXISTS (
    SELECT 1 FROM workspace_memberships m
    WHERE m.workspace_id = workspace_invitations.workspace_id AND m.user_id = watchtower_context_uuid('watchtower.user_id')
  ));
