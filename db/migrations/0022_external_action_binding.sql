ALTER TABLE approval_requests
  DROP CONSTRAINT approval_fingerprint_version_valid,
  ADD CONSTRAINT approval_fingerprint_version_valid
    CHECK (fingerprint_version IS NULL OR fingerprint_version IN (1, 2));

COMMENT ON COLUMN approval_requests.action_fingerprint IS
  'HMAC-SHA-256 fingerprint of the exact workspace, agent, policy action, tool, canonical arguments and target approved by a human.';

ALTER TABLE agent_gateway_requests
  ADD COLUMN tool_name text,
  ADD COLUMN action_arguments jsonb,
  ADD COLUMN target text,
  ADD COLUMN action_fingerprint text,
  ADD COLUMN fingerprint_version integer;

ALTER TABLE agent_gateway_requests
  ADD CONSTRAINT gateway_tool_name_valid
    CHECK (tool_name IS NULL OR (length(tool_name) BETWEEN 1 AND 120)),
  ADD CONSTRAINT gateway_arguments_object
    CHECK (action_arguments IS NULL OR jsonb_typeof(action_arguments) = 'object'),
  ADD CONSTRAINT gateway_target_valid
    CHECK (target IS NULL OR length(target) BETWEEN 1 AND 512),
  ADD CONSTRAINT gateway_action_fingerprint_format
    CHECK (action_fingerprint IS NULL OR action_fingerprint ~ '^[a-f0-9]{64}$'),
  ADD CONSTRAINT gateway_fingerprint_version_valid
    CHECK (fingerprint_version IS NULL OR fingerprint_version = 2);

COMMENT ON COLUMN agent_gateway_requests.action_fingerprint IS
  'HMAC-SHA-256 fingerprint binding the exact external tool call to its workspace, agent, policy action and target.';
COMMENT ON COLUMN agent_gateway_requests.action_arguments IS
  'Exact JSON object arguments submitted by the external agent for approval and later execution verification.';
