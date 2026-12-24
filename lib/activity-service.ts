import { workspaceScopedService } from "@/lib/db-scope";
import "server-only";
import { db } from "@/lib/db";
import { authorizeWorkspaceMember, type WorkspaceContext } from "@/lib/workspace-access";

export type ActivityFilters = { from?: string; to?: string; agentId?: string; taskId?: string; eventType?: string };
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const validDate = (value?: string) => Boolean(value && datePattern.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00.000Z`)));

function buildFilterSql(filters: ActivityFilters, params: unknown[]) {
  const where = ["e.workspace_id = $1"];
  if (filters.from) {
    if (!validDate(filters.from)) return null;
    params.push(filters.from);
    where.push(`e.created_at >= $${params.length}::date`);
  }
  if (filters.to) {
    if (!validDate(filters.to)) return null;
    params.push(filters.to);
    where.push(`e.created_at < ($${params.length}::date + interval '1 day')`);
  }
  if (filters.agentId) {
    if (!uuidPattern.test(filters.agentId)) return null;
    params.push(filters.agentId);
    const p = `$${params.length}`;
    where.push(`((e.entity_type = 'agent' AND e.entity_id::text = ${p}) OR e.payload->>'agentId' = ${p}
      OR (e.entity_type = 'task' AND EXISTS (SELECT 1 FROM tasks at WHERE at.workspace_id = e.workspace_id AND at.id = e.entity_id AND at.agent_id::text = ${p}))
      OR (e.entity_type = 'approval_request' AND EXISTS (SELECT 1 FROM authorization_decisions ad
          WHERE ad.workspace_id = e.workspace_id AND ad.id::text = e.payload->>'decisionId' AND ad.requested_agent_id = ${p})))`);
  }
  if (filters.taskId) {
    if (!uuidPattern.test(filters.taskId)) return null;
    params.push(filters.taskId);
    where.push(`e.entity_type = 'task' AND e.entity_id::text = $${params.length}`);
  }
  if (filters.eventType) {
    if (filters.eventType.length > 120) return null;
    params.push(filters.eventType);
    where.push(`e.event_type = $${params.length}`);
  }
  return where.join(" AND ");
}

async function listWorkspaceActivityImpl(context: WorkspaceContext, filters: ActivityFilters = {}, limit = 100) {
  await authorizeWorkspaceMember(context.userId, context.workspaceId);
  const params: unknown[] = [context.workspaceId];
  const where = buildFilterSql(filters, params);
  if (!where) return [];
  params.push(Math.max(1, Math.min(limit, 200)));
  const result = await db.query(
    `SELECT e.id, e.event_type, e.entity_type, e.entity_id, e.request_id, e.payload, e.created_at,
            u.name AS actor_name, a.name AS agent_name, t.title AS task_title
     FROM workspace_events e
     LEFT JOIN users u ON u.id = e.actor_user_id
     LEFT JOIN agents a ON a.workspace_id = e.workspace_id AND a.id::text =
       CASE WHEN e.entity_type = 'agent' THEN e.entity_id::text ELSE e.payload->>'agentId' END
     LEFT JOIN tasks t ON t.workspace_id = e.workspace_id AND e.entity_type = 'task' AND t.id = e.entity_id
     WHERE ${where} ORDER BY e.created_at DESC, e.id DESC LIMIT $${params.length}`,
    params,
  );
  return result.rows;
}

async function getActivityFilterOptionsImpl(context: WorkspaceContext) {
  await authorizeWorkspaceMember(context.userId, context.workspaceId);
  const [agents, tasks, eventTypes] = await Promise.all([
    db.query<{ id: string; name: string }>("SELECT id, name FROM agents WHERE workspace_id = $1 ORDER BY name", [context.workspaceId]),
    db.query<{ id: string; title: string; agent_name: string }>(
      `SELECT t.id, t.title, a.name AS agent_name FROM tasks t JOIN agents a
       ON a.workspace_id = t.workspace_id AND a.id = t.agent_id WHERE t.workspace_id = $1 ORDER BY t.created_at DESC LIMIT 500`,
      [context.workspaceId],
    ),
    db.query<{ event_type: string }>("SELECT DISTINCT event_type FROM workspace_events WHERE workspace_id = $1 ORDER BY event_type", [context.workspaceId]),
  ]);
  return { agents: agents.rows, tasks: tasks.rows, eventTypes: eventTypes.rows.map((row) => row.event_type) };
}

async function listAgentActivityImpl(context: WorkspaceContext, agentId: string, limit = 100) {
  await authorizeWorkspaceMember(context.userId, context.workspaceId);
  if (!uuidPattern.test(agentId)) return null;
  const agent = await db.query<{ id: string }>("SELECT id FROM agents WHERE workspace_id = $1 AND id = $2", [context.workspaceId, agentId]);
  if (!agent.rows[0]) return null;
  const result = await listWorkspaceActivity(context, { agentId }, limit);
  return result;
}

async function getWorkspaceActivityAnalyticsImpl(context: WorkspaceContext) {
  await authorizeWorkspaceMember(context.userId, context.workspaceId);
  const result = await db.query<{ day: string; total: number; agents: number; tasks: number; security: number }>(
    `WITH days AS (
       SELECT generate_series(CURRENT_DATE - interval '6 days', CURRENT_DATE, interval '1 day')::date AS day
     )
     SELECT days.day::text AS day, count(e.id)::int AS total,
            count(e.id) FILTER (WHERE e.event_type LIKE 'agent.%')::int AS agents,
            count(e.id) FILTER (WHERE e.event_type LIKE 'task.%')::int AS tasks,
            count(e.id) FILTER (WHERE e.event_type LIKE 'security.%')::int AS security
     FROM days LEFT JOIN workspace_events e ON e.workspace_id = $1
       AND e.created_at >= days.day AND e.created_at < days.day + interval '1 day'
     GROUP BY days.day ORDER BY days.day`,
    [context.workspaceId],
  );
  return result.rows;
}

export const listWorkspaceActivity = workspaceScopedService(listWorkspaceActivityImpl);
export const getActivityFilterOptions = workspaceScopedService(getActivityFilterOptionsImpl);
export const listAgentActivity = workspaceScopedService(listAgentActivityImpl);
export const getWorkspaceActivityAnalytics = workspaceScopedService(getWorkspaceActivityAnalyticsImpl);
