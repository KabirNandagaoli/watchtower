import { workspaceScopedService } from "@/lib/db-scope";
import "server-only";
import type { QueryResult, QueryResultRow } from "pg";
import { db } from "@/lib/db";
import { authorizeWorkspaceMember, type WorkspaceContext } from "@/lib/workspace-access";

export type EventInput = {
  eventType: string;
  entityType?: string;
  entityId?: string;
  requestId?: string;
  payload?: Record<string, unknown>;
};

export async function writeWorkspaceEvent(client: { query: <T extends QueryResultRow = any>(text: string, values?: any[]) => Promise<QueryResult<T>> }, context: WorkspaceContext, event: EventInput) {
  const result = await client.query<{ id: string }>(
    `INSERT INTO workspace_events(workspace_id, actor_user_id, event_type, entity_type, entity_id, request_id, payload)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb) RETURNING id`,
    [context.workspaceId, context.userId, event.eventType, event.entityType ?? null, event.entityId ?? null, event.requestId ?? null, JSON.stringify(event.payload ?? {})],
  );
  return result.rows[0].id;
}

async function appendWorkspaceEventImpl(context: WorkspaceContext, event: EventInput) {
  await authorizeWorkspaceMember(context.userId, context.workspaceId);
  return writeWorkspaceEvent(db, context, event);
}

async function listWorkspaceEventsImpl(context: WorkspaceContext, limit = 50) {
  await authorizeWorkspaceMember(context.userId, context.workspaceId);
  const result = await db.query(
    `SELECT id, actor_user_id, event_type, entity_type, entity_id, request_id, payload, created_at
     FROM workspace_events WHERE workspace_id = $1 ORDER BY created_at DESC, id DESC LIMIT $2`,
    [context.workspaceId, Math.max(1, Math.min(limit, 100))],
  );
  return result.rows;
}

async function enqueueWorkspaceJobImpl(context: WorkspaceContext, jobType: string, payload: Record<string, unknown> = {}, idempotencyKey?: string) {
  await authorizeWorkspaceMember(context.userId, context.workspaceId);
  const result = await db.query<{ id: string }>(
    `INSERT INTO workspace_jobs(workspace_id, job_type, payload, idempotency_key)
     VALUES ($1, $2, $3::jsonb, $4)
     ON CONFLICT (workspace_id, idempotency_key) WHERE idempotency_key IS NOT NULL
     DO UPDATE SET idempotency_key = EXCLUDED.idempotency_key
     RETURNING id`,
    [context.workspaceId, jobType, JSON.stringify(payload), idempotencyKey ?? null],
  );
  return result.rows[0].id;
}

async function listWorkspaceJobsImpl(context: WorkspaceContext, limit = 50) {
  await authorizeWorkspaceMember(context.userId, context.workspaceId);
  const result = await db.query(
    `SELECT id, job_type, status, payload, attempts, available_at, created_at, completed_at
     FROM workspace_jobs WHERE workspace_id = $1 ORDER BY created_at DESC, id DESC LIMIT $2`,
    [context.workspaceId, Math.max(1, Math.min(limit, 100))],
  );
  return result.rows;
}

export const appendWorkspaceEvent = workspaceScopedService(appendWorkspaceEventImpl);
export const listWorkspaceEvents = workspaceScopedService(listWorkspaceEventsImpl);
export const enqueueWorkspaceJob = workspaceScopedService(enqueueWorkspaceJobImpl);
export const listWorkspaceJobs = workspaceScopedService(listWorkspaceJobsImpl);
