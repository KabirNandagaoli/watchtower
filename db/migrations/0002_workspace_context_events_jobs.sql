ALTER TABLE sessions
  ADD COLUMN active_workspace_id uuid;

UPDATE sessions s
SET active_workspace_id = (
  SELECT wm.workspace_id
  FROM workspace_memberships wm
  WHERE wm.user_id = s.user_id
  ORDER BY wm.created_at, wm.workspace_id
  LIMIT 1
);

ALTER TABLE sessions
  ADD CONSTRAINT sessions_active_membership_fk
  FOREIGN KEY (active_workspace_id, user_id)
  REFERENCES workspace_memberships(workspace_id, user_id)
  ON DELETE CASCADE;

CREATE INDEX sessions_active_workspace_idx ON sessions(active_workspace_id, user_id);

CREATE TABLE workspace_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  actor_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  event_type text NOT NULL CHECK (length(event_type) BETWEEN 1 AND 120),
  entity_type text,
  entity_id uuid,
  request_id uuid,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX workspace_events_timeline_idx ON workspace_events(workspace_id, created_at DESC, id DESC);
CREATE INDEX workspace_events_entity_idx ON workspace_events(workspace_id, entity_type, entity_id) WHERE entity_id IS NOT NULL;

CREATE TABLE workspace_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  job_type text NOT NULL CHECK (length(job_type) BETWEEN 1 AND 120),
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'succeeded', 'failed', 'cancelled')),
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  idempotency_key text,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  available_at timestamptz NOT NULL DEFAULT now(),
  locked_until timestamptz,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);
CREATE INDEX workspace_jobs_ready_idx ON workspace_jobs(status, available_at, created_at) WHERE status = 'queued';
CREATE INDEX workspace_jobs_workspace_idx ON workspace_jobs(workspace_id, created_at DESC);
CREATE UNIQUE INDEX workspace_jobs_idempotency_idx ON workspace_jobs(workspace_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
