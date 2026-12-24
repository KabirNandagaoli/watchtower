ALTER TABLE automations DROP CONSTRAINT automations_workspace_id_workflow_id_fkey;
ALTER TABLE automations
  ADD CONSTRAINT automations_workspace_id_workflow_id_fkey
  FOREIGN KEY (workspace_id, workflow_id) REFERENCES workflows(workspace_id, id) ON DELETE CASCADE;

ALTER TABLE automation_runs DROP CONSTRAINT automation_runs_workspace_id_workflow_id_fkey;
ALTER TABLE automation_runs
  ADD CONSTRAINT automation_runs_workspace_id_workflow_id_fkey
  FOREIGN KEY (workspace_id, workflow_id) REFERENCES workflows(workspace_id, id) ON DELETE CASCADE;

ALTER TABLE cloud_deployments DROP CONSTRAINT cloud_deployments_workspace_id_workflow_id_fkey;
ALTER TABLE cloud_deployments
  ADD CONSTRAINT cloud_deployments_workspace_id_workflow_id_fkey
  FOREIGN KEY (workspace_id, workflow_id) REFERENCES workflows(workspace_id, id) ON DELETE CASCADE;
ALTER TABLE cloud_deployments DROP CONSTRAINT cloud_deployments_workspace_id_agent_id_fkey;
ALTER TABLE cloud_deployments
  ADD CONSTRAINT cloud_deployments_workspace_id_agent_id_fkey
  FOREIGN KEY (workspace_id, agent_id) REFERENCES agents(workspace_id, id) ON DELETE CASCADE;
