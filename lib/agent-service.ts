import { workspaceScopedService } from "@/lib/db-scope";
import "server-only";
import { db } from "@/lib/db";
import { authorizeWorkspaceMember, type WorkspaceContext } from "@/lib/workspace-access";
import { writeWorkspaceEvent } from "@/lib/workspace-records";

export type AgentStatus = "active" | "paused" | "archived";
export type AgentInput = { name: string; description: string; purpose: string; instructions: string; status: AgentStatus };
export type Agent = AgentInput & { id: string; workspace_id: string; created_by: string | null; created_at: Date; updated_at: Date; task_count?: number };

async function listAgentsImpl(context: WorkspaceContext) {
  await authorizeWorkspaceMember(context.userId, context.workspaceId);
  const result = await db.query<Agent>(
    `SELECT a.*, count(t.id)::int AS task_count
     FROM agents a LEFT JOIN tasks t ON t.workspace_id = a.workspace_id AND t.agent_id = a.id
     WHERE a.workspace_id = $1 GROUP BY a.id ORDER BY a.created_at DESC`,
    [context.workspaceId],
  );
  return result.rows;
}

async function getAgentImpl(context: WorkspaceContext, agentId: string) {
  await authorizeWorkspaceMember(context.userId, context.workspaceId);
  const result = await db.query<Agent>(
    `SELECT a.*, count(t.id)::int AS task_count
     FROM agents a LEFT JOIN tasks t ON t.workspace_id = a.workspace_id AND t.agent_id = a.id
     WHERE a.workspace_id = $1 AND a.id = $2 GROUP BY a.id`,
    [context.workspaceId, agentId],
  );
  return result.rows[0] ?? null;
}

async function createAgentImpl(context: WorkspaceContext, input: AgentInput) {
  await authorizeWorkspaceMember(context.userId, context.workspaceId);
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const result = await client.query<{ id: string }>(
      `INSERT INTO agents(workspace_id, created_by, name, description, purpose, instructions, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [context.workspaceId, context.userId, input.name, input.description, input.purpose, input.instructions, input.status],
    );
    await writeWorkspaceEvent(client, context, { eventType: "agent.created", entityType: "agent", entityId: result.rows[0].id, payload: { name: input.name, status: input.status } });
    await client.query("COMMIT");
    return result.rows[0].id;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally { client.release(); }
}

async function updateAgentImpl(context: WorkspaceContext, agentId: string, input: AgentInput) {
  await authorizeWorkspaceMember(context.userId, context.workspaceId);
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const result = await client.query<{ id: string }>(
      `UPDATE agents SET name = $3, description = $4, purpose = $5, instructions = $6, status = $7, updated_at = now()
       WHERE workspace_id = $1 AND id = $2 RETURNING id`,
      [context.workspaceId, agentId, input.name, input.description, input.purpose, input.instructions, input.status],
    );
    if (!result.rowCount) { await client.query("ROLLBACK"); return false; }
    await writeWorkspaceEvent(client, context, { eventType: "agent.updated", entityType: "agent", entityId: agentId, payload: { name: input.name, status: input.status } });
    await client.query("COMMIT");
    return true;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally { client.release(); }
}

async function deleteAgentImpl(context: WorkspaceContext, agentId: string) {
  await authorizeWorkspaceMember(context.userId, context.workspaceId);
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const agent = await client.query<{ name: string }>("SELECT name FROM agents WHERE workspace_id = $1 AND id = $2 FOR UPDATE", [context.workspaceId, agentId]);
    if (!agent.rows[0]) { await client.query("ROLLBACK"); return { deleted: false, hasTasks: false }; }
    const tasks = await client.query("SELECT 1 FROM tasks WHERE workspace_id = $1 AND agent_id = $2 LIMIT 1", [context.workspaceId, agentId]);
    if (tasks.rowCount) { await client.query("ROLLBACK"); return { deleted: false, hasTasks: true }; }
    await writeWorkspaceEvent(client, context, { eventType: "agent.deleted", entityType: "agent", entityId: agentId, payload: { name: agent.rows[0].name } });
    await client.query("DELETE FROM agents WHERE workspace_id = $1 AND id = $2", [context.workspaceId, agentId]);
    await client.query("COMMIT");
    return { deleted: true, hasTasks: false };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally { client.release(); }
}

async function getAgentTaskCountsImpl(context: WorkspaceContext) {
  await authorizeWorkspaceMember(context.userId, context.workspaceId);
  const [agents, activeAgents, tasks, openTasks, inProgress] = await Promise.all([
    db.query<{ count: number }>("SELECT count(*)::int AS count FROM agents WHERE workspace_id = $1", [context.workspaceId]),
    db.query<{ count: number }>("SELECT count(*)::int AS count FROM agents WHERE workspace_id = $1 AND status = 'active'", [context.workspaceId]),
    db.query<{ count: number }>("SELECT count(*)::int AS count FROM tasks WHERE workspace_id = $1", [context.workspaceId]),
    db.query<{ count: number }>("SELECT count(*)::int AS count FROM tasks WHERE workspace_id = $1 AND status NOT IN ('completed', 'failed')", [context.workspaceId]),
    db.query<{ count: number }>("SELECT count(*)::int AS count FROM tasks WHERE workspace_id = $1 AND status = 'in_progress'", [context.workspaceId]),
  ]);
  return { agents: agents.rows[0].count, activeAgents: activeAgents.rows[0].count, tasks: tasks.rows[0].count, openTasks: openTasks.rows[0].count, inProgress: inProgress.rows[0].count };
}

export const listAgents = workspaceScopedService(listAgentsImpl);
export const getAgent = workspaceScopedService(getAgentImpl);
export const createAgent = workspaceScopedService(createAgentImpl);
export const updateAgent = workspaceScopedService(updateAgentImpl);
export const deleteAgent = workspaceScopedService(deleteAgentImpl);
export const getAgentTaskCounts = workspaceScopedService(getAgentTaskCountsImpl);
