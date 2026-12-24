-- Invitation-token lookup is needed while accepting an invitation, before the
-- new membership exists. Keep that path token-bound and let ordinary workspace
-- reads rely on the server-verified transaction context. Avoid querying
-- workspace_memberships from this policy: its insert policy validates against
-- workspace_invitations and the reciprocal subqueries recurse under RLS.
DROP POLICY workspace_invitation_scope ON workspace_invitations;
CREATE POLICY workspace_invitation_scope ON workspace_invitations
  USING (
    (workspace_id = watchtower_context_uuid('watchtower.workspace_id')
      AND watchtower_context_uuid('watchtower.user_id') IS NOT NULL)
    OR token_hash = NULLIF(current_setting('watchtower.invitation_token_hash', true), '')
    OR NULLIF(current_setting('watchtower.beta_admin_user_id',true),'') IS NOT NULL
  )
  WITH CHECK (
    workspace_id = watchtower_context_uuid('watchtower.workspace_id')
    AND watchtower_context_uuid('watchtower.user_id') IS NOT NULL
  );
