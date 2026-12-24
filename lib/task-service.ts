import { workspaceScopedService } from "@/lib/db-scope";
import "server-only";
import { db } from "@/lib/db";
import { authorizeWorkspaceMember, type WorkspaceContext } from "@/lib/workspace-access";
import { writeWorkspaceEvent } from "@/lib/workspace-records";

export type TaskStatus = "draft" | "pending" | "in_progress" | "completed" | "failed";
export type TaskPriority = "low" | "normal" | "high" | "urgent";
export type TaskInput = { agentId: string; title: string; description: string; instructions: string; priority: TaskPriority };
export type Task = TaskInput & { id: string; workspace_id: string; status: TaskStatus; created_by: string | null; created_at: Date; updated_at: Date; completed_at: Date | null; agent_name: string };

async function listTasksImpl(context: WorkspaceContext) {
  await authorizeWorkspaceMember(context.userId, context.workspaceId);
  const result = await db.query<Task>(
    `SELECT t.id, t.workspace_id, t.agent_id AS "agentId", t.title, t.description, t.instructions, t.priority,
            t.status, t.created_by, t.created_at, t.updated_at, t.completed_at, a.name AS agent_name
     FROM tasks t JOIN agents a ON a.workspace_id = t.workspace_id AND a.id = t.agent_id
     WHERE t.workspace_id = $1 ORDER BY t.updated_at DESC, t.created_at DESC`,
    [context.workspaceId],
  );
  return result.rows;
}

async function getTaskImpl(context: WorkspaceContext, taskId: string) {
  await authorizeWorkspaceMember(context.userId, context.workspaceId);
  const result = await db.query<Task>(
    `SELECT t.id, t.workspace_id, t.agent_id AS "agentId", t.title, t.description, t.instructions, t.priority,
            t.status, t.created_by, t.created_at, t.updated_at, t.completed_at, a.name AS agent_name
     FROM tasks t JOIN agents a ON a.workspace_id = t.workspace_id AND a.id = t.agent_id
     WHERE t.workspace_id = $1 AND t.id = $2`,
    [context.workspaceId, taskId],
  );
  if (!result.rows[0]) return null;
  const history = await db.query(
    `SELECT CASE e.event_type WHEN 'task.created' THEN 'created' WHEN 'task.status_changed' THEN 'status_changed' ELSE 'updated' END AS change_type,
            e.payload->>'fromStatus' AS from_status, e.payload->>'toStatus' AS to_status,
            COALESCE(e.payload->'details', '{}'::jsonb) AS details, e.created_at, u.name AS actor_name
     FROM workspace_events e LEFT JOIN users u ON u.id = e.actor_user_id
     WHERE e.workspace_id = $1 AND e.entity_type = 'task' AND e.entity_id = $2
     ORDER BY e.created_at DESC, e.id DESC`,
    [context.workspaceId, taskId],
  );
  return { task: result.rows[0], history: history.rows };
}

async function createTaskImpl(context: WorkspaceContext, input: TaskInput) {
  await authorizeWorkspaceMember(context.userId, context.workspaceId);
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const agent = await client.query<{ id: string }>(
      "SELECT id FROM agents WHERE workspace_id = $1 AND id = $2 AND status <> 'archived' FOR SHARE",
      [context.workspaceId, input.agentId],
    );
    if (!agent.rowCount) {
      await client.query("ROLLBACK");
      return null;
    }
    const result = await client.query<{ id: string; status: TaskStatus }>(
      `INSERT INTO tasks(workspace_id, agent_id, created_by, title, description, instructions, priority)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id, status`,
      [context.workspaceId, input.agentId, context.userId, input.title, input.description, input.instructions, input.priority],
    );
    await writeWorkspaceEvent(client, context, { eventType: "task.created", entityType: "task", entityId: result.rows[0].id, payload: { agentId: input.agentId, toStatus: result.rows[0].status, title: input.title } });
    await client.query("COMMIT");
    return result.rows[0].id;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function updateTaskStatusImpl(context: WorkspaceContext, taskId: string, status: TaskStatus) {
  await authorizeWorkspaceMember(context.userId, context.workspaceId);
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const existing = await client.query<{ status: TaskStatus }>(
      "SELECT status FROM tasks WHERE workspace_id = $1 AND id = $2 FOR UPDATE",
      [context.workspaceId, taskId],
    );
    const current = existing.rows[0]?.status;
    if (!current) {
      await client.query("ROLLBACK");
      return false;
    }
    if (current !== status) {
      await client.query(
        `UPDATE tasks SET status = $3, updated_at = now(),
           completed_at = CASE WHEN $3 = 'completed' THEN now() ELSE NULL END
         WHERE workspace_id = $1 AND id = $2`,
        [context.workspaceId, taskId, status],
      );
      const task = await client.query<{ agent_id: string; title: string }>("SELECT agent_id, title FROM tasks WHERE workspace_id = $1 AND id = $2", [context.workspaceId, taskId]);
      await writeWorkspaceEvent(client, context, { eventType: "task.status_changed", entityType: "task", entityId: taskId, payload: { agentId: task.rows[0].agent_id, title: task.rows[0].title, fromStatus: current, toStatus: status } });
    }
    await client.query("COMMIT");
    return true;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export const listTasks = workspaceScopedService(listTasksImpl);
export const getTask = workspaceScopedService(getTaskImpl);
export const createTask = workspaceScopedService(createTaskImpl);
export const updateTaskStatus = workspaceScopedService(updateTaskStatusImpl);
