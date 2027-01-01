ALTER TABLE approval_requests
  ADD COLUMN action_fingerprint text,
  ADD COLUMN fingerprint_version integer,
  ADD COLUMN expires_at timestamptz,
  ADD COLUMN consumed_at timestamptz,
  ADD COLUMN required_approver_id uuid REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE approval_requests
  ADD CONSTRAINT approval_action_fingerprint_format
    CHECK (action_fingerprint IS NULL OR action_fingerprint ~ '^[a-f0-9]{64}$'),
  ADD CONSTRAINT approval_fingerprint_version_valid
    CHECK (fingerprint_version IS NULL OR fingerprint_version = 1),
  ADD CONSTRAINT approval_expiry_after_creation
    CHECK (expires_at IS NULL OR expires_at > created_at),
  ADD CONSTRAINT approval_consumption_requires_approval
    CHECK (consumed_at IS NULL OR status = 'approved');

CREATE INDEX approval_requests_expiry_idx
  ON approval_requests(workspace_id, expires_at)
  WHERE status = 'pending' AND expires_at IS NOT NULL;

COMMENT ON COLUMN approval_requests.action_fingerprint IS
  'SHA-256 fingerprint of the exact workspace, agent, tool, canonical arguments and target approved by a human.';
COMMENT ON COLUMN approval_requests.expires_at IS
  'Short expiry for action-bound approvals; execution must reject expired approvals.';
