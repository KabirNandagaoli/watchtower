import "server-only";
import { db } from "@/lib/db";
import { withDatabaseScope, withWorkspaceDatabaseScope } from "@/lib/db-scope";

export type WorkspaceRole = "owner" | "member";
export type WorkspaceMembership = { id: string; name: string; role: WorkspaceRole };
export type WorkspaceContext = { userId: string; workspaceId: string; role: WorkspaceRole };

export class WorkspaceAccessDenied extends Error {
  constructor() {
    super("The user is not a member of this workspace.");
    this.name = "WorkspaceAccessDenied";
  }
}

export async function listWorkspaceMemberships(userId: string): Promise<WorkspaceMembership[]> {
  return withDatabaseScope({ userId }, async () => {
  const result = await db.query<WorkspaceMembership>(
    `SELECT w.id, w.name, m.role
     FROM workspace_memberships m JOIN workspaces w ON w.id = m.workspace_id
     WHERE m.user_id = $1
     ORDER BY m.created_at, m.workspace_id`,
    [userId],
  );
  return result.rows;
  });
}

export async function authorizeWorkspaceMember(userId: string, workspaceId: string): Promise<WorkspaceContext> {
  return withWorkspaceDatabaseScope({ userId, workspaceId, role: "member" }, async () => {
  const result = await db.query<{ role: WorkspaceRole }>(
    "SELECT role FROM workspace_memberships WHERE user_id = $1 AND workspace_id = $2",
    [userId, workspaceId],
  );
  const membership = result.rows[0];
  if (!membership) throw new WorkspaceAccessDenied();
  return { userId, workspaceId, role: membership.role };
  });
}

export async function setActiveWorkspaceForSession(sessionId: string, userId: string, workspaceId: string) {
  return withWorkspaceDatabaseScope({ userId, workspaceId, role: "member" }, async () => {
  const result = await db.query(
    `UPDATE sessions s SET active_workspace_id = m.workspace_id
     FROM workspace_memberships m
     WHERE s.id = $1 AND s.user_id = $2 AND s.expires_at > now()
       AND m.user_id = s.user_id AND m.workspace_id = $3
     RETURNING s.id`,
    [sessionId, userId, workspaceId],
  );
  return result.rowCount === 1;
  });
}
