import "server-only";
import { randomUUID } from "node:crypto";
import { db } from "@/lib/db";
import { withDatabaseScope } from "@/lib/db-scope";

export async function createWorkspaceForUser(userId: string, sessionId: string, name: string) {
  const workspaceId = randomUUID();
  return withDatabaseScope({ userId, workspaceId, provisioningUserId: userId }, async () => {
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const user = await client.query<{ email: string; email_verified_at: Date | null }>("SELECT email,email_verified_at FROM users WHERE id = $1 FOR UPDATE", [userId]);
    if (!user.rows[0]?.email_verified_at) {
      await client.query("ROLLBACK");
      return { status: "unverified" as const };
    }
    if (process.env.NODE_ENV === "production" && process.env.BETA_ACCESS_MODE === "true") {
      const approved = await client.query("SELECT 1 FROM early_access_applications WHERE email=$1 AND status='approved'", [user.rows[0].email]);
      if (!approved.rowCount) { await client.query("ROLLBACK"); return { status: "beta-pending" as const }; }
    }
    const workspace = await client.query<{ id: string }>("INSERT INTO workspaces(id,name) VALUES ($1,$2) RETURNING id", [workspaceId, name]);
    if (workspace.rows[0]?.id !== workspaceId) throw new Error("Workspace provisioning failed.");
    await client.query("INSERT INTO workspace_memberships(workspace_id, user_id, role) VALUES ($1, $2, 'owner')", [workspaceId, userId]);
    const activeSession = await client.query(
      "UPDATE sessions SET active_workspace_id = $1 WHERE id = $2 AND user_id = $3 AND expires_at > now() RETURNING id",
      [workspaceId, sessionId, userId],
    );
    if (!activeSession.rowCount) throw new Error("The active session expired while creating the workspace.");
    await client.query("COMMIT");
    return { status: "created" as const, workspaceId, role: "owner" as const };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
  });
}
