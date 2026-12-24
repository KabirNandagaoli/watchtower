import "server-only";
import { cookies } from "next/headers";
import { db } from "@/lib/db";
import { createOpaqueToken, hashToken, SESSION_MAX_AGE } from "@/lib/security";
import { listWorkspaceMemberships, type WorkspaceRole } from "@/lib/workspace-access";
import { withDatabaseScope } from "@/lib/db-scope";

export const SESSION_COOKIE = "watchtower_session";
export const sessionCookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
  maxAge: SESSION_MAX_AGE,
};

export async function createSessionRecord(userId: string) {
  const token = createOpaqueToken();
  const expiresAt = new Date(Date.now() + SESSION_MAX_AGE * 1000);
  return withDatabaseScope({ userId }, async () => {
  const membership = await db.query<{ workspace_id: string }>(
    "SELECT workspace_id FROM workspace_memberships WHERE user_id = $1 ORDER BY created_at, workspace_id LIMIT 1",
    [userId],
  );
  await db.query(
    "INSERT INTO sessions(user_id, active_workspace_id, token_hash, expires_at) VALUES ($1, $2, $3, $4)",
    [userId, membership.rows[0]?.workspace_id ?? null, hashToken(token), expiresAt],
  );
  return token;
  });
}

export async function createSession(userId: string) {
  const token = await createSessionRecord(userId);
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE, token, sessionCookieOptions);
}

export async function revokeSessionToken(token: string) {
  await withDatabaseScope({ sessionTokenHash: hashToken(token) }, () => db.query("DELETE FROM sessions WHERE token_hash = $1", [hashToken(token)]));
}

export async function getCurrentSession() {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  return withDatabaseScope({ sessionTokenHash: hashToken(token) }, async () => {
  const result = await db.query<{
    session_id: string; id: string; name: string; email: string; email_verified_at: Date | null;
    workspace_id: string | null; workspace_name: string | null; workspace_role: WorkspaceRole | null;
  }>(
    `SELECT s.id AS session_id, u.id, u.name, u.email, u.email_verified_at,
            w.id AS workspace_id, w.name AS workspace_name, m.role AS workspace_role
     FROM sessions s JOIN users u ON u.id = s.user_id
     LEFT JOIN workspace_memberships m ON m.workspace_id = s.active_workspace_id AND m.user_id = s.user_id
     LEFT JOIN workspaces w ON w.id = m.workspace_id
     WHERE s.token_hash = $1 AND s.expires_at > now()`,
    [hashToken(token)],
  );
  if (!result.rowCount) return null;
  const row = result.rows[0];
  const workspaces = await listWorkspaceMemberships(row.id);
  return {
    sessionId: row.session_id,
    user: { id: row.id, name: row.name, email: row.email, emailVerified: Boolean(row.email_verified_at) },
    workspace: row.workspace_id ? { id: row.workspace_id, name: row.workspace_name!, role: row.workspace_role! } : null,
    workspaces,
  };
  });
}

export async function destroyCurrentSession() {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE)?.value;
  if (token) await revokeSessionToken(token);
  cookieStore.delete(SESSION_COOKIE);
}
