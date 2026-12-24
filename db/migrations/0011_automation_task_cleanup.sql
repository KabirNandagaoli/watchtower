ALTER TABLE automation_runs DROP CONSTRAINT automation_runs_workspace_id_task_id_fkey;
ALTER TABLE automation_runs
  ADD CONSTRAINT automation_runs_workspace_id_task_id_fkey
  FOREIGN KEY (workspace_id, task_id) REFERENCES tasks(workspace_id, id) ON DELETE CASCADE;
