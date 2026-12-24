import { workspaceScopedService } from "@/lib/db-scope";
import "server-only";
import { db } from "@/lib/db";
import { hashToken, createOpaqueToken } from "@/lib/security";
import { authorizeWorkspaceMember, type WorkspaceContext } from "@/lib/workspace-access";
import { sendAuthEmail, type AuthEmail } from "@/lib/email";
import { withDatabaseScope, withWorkspaceDatabaseScope } from "@/lib/db-scope";
import { isBetaAdmin } from "@/lib/beta-admin-policy";

export type ApplicationStatus = "pending" | "approved" | "rejected";
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function withVerifiedBetaAdmin<T>(adminUserId: string, actionName: string, action: () => Promise<T>): Promise<T> {
  const admin = await db.query<{ email: string; email_verified_at: Date | null }>("SELECT email,email_verified_at FROM users WHERE id=$1", [adminUserId]);
  if (!admin.rows[0]?.email_verified_at || !isBetaAdmin(admin.rows[0].email)) throw new Error("Beta administrator access required.");
  return withDatabaseScope({ userId: adminUserId, betaAdminUserId: adminUserId }, async () => {
    await db.query("INSERT INTO admin_audit_events(admin_user_id,action) VALUES($1,$2)", [adminUserId, actionName]);
    return action();
  });
}

export async function submitEarlyAccessApplication(input: { name: string; email: string; background: string; useCase: string }) {
  if (!input.name || input.name.length > 80 || !emailPattern.test(input.email) || input.email.length > 254 || input.background.length < 10 || input.background.length > 2000 || input.useCase.length < 10 || input.useCase.length > 3000) return "invalid" as const;
  try {
    await db.query("INSERT INTO early_access_applications(name,email,developer_background,intended_use_case) VALUES($1,$2,$3,$4)", [input.name, input.email.toLowerCase(), input.background, input.useCase]);
    return "created" as const;
  } catch (error) {
    if ((error as { code?: string }).code === "23505") return "duplicate" as const;
    throw error;
  }
}

export async function listApplications(status: ApplicationStatus | undefined, adminUserId: string) {
  return withVerifiedBetaAdmin(adminUserId, "beta.applications.list", async () => {
  const result = await db.query(`SELECT id,name,email,developer_background,intended_use_case,status,reviewed_at,created_at FROM early_access_applications ${status ? "WHERE status = $1" : ""} ORDER BY created_at DESC LIMIT 500`, status ? [status] : []);
  return result.rows;
  });
}

export async function reviewApplication(id: string, status: Exclude<ApplicationStatus, "pending">, reviewerId: string) {
  return withVerifiedBetaAdmin(reviewerId, `beta.application.${status}`, async () => {
    const result = await db.query("UPDATE early_access_applications SET status=$2,reviewed_by=$3,reviewed_at=now() WHERE id=$1 RETURNING id", [id, status, reviewerId]);
    return Boolean(result.rowCount);
  });
}

async function inviteApprovedApplicantImpl(context: WorkspaceContext, applicationId: string, email: string) {
  await authorizeWorkspaceMember(context.userId, context.workspaceId);
  if (context.role !== "owner") throw new Error("Only workspace owners can invite members.");
  const app = await db.query<{ name: string; email: string }>("SELECT name,email FROM early_access_applications WHERE id=$1 AND status='approved' AND email=$2", [applicationId, email.toLowerCase()]);
  if (!app.rows[0]) return "not-approved" as const;
  const token = createOpaqueToken();
  const url = new URL(`/beta/invite?token=${encodeURIComponent(token)}`, process.env.APP_URL ?? "http://127.0.0.1:3000").toString();
  const invitation = await db.query<{ id: string }>(
    `INSERT INTO workspace_invitations(workspace_id,email,token_hash,invited_by,expires_at)
     VALUES($1,$2,$3,$4,now()+interval '7 days')
     ON CONFLICT(workspace_id,email) DO UPDATE SET token_hash=EXCLUDED.token_hash,invited_by=EXCLUDED.invited_by,expires_at=EXCLUDED.expires_at,accepted_by=NULL,accepted_at=NULL,created_at=now()
     WHERE workspace_invitations.accepted_at IS NULL
     RETURNING id`,
    [context.workspaceId, app.rows[0].email, hashToken(token), context.userId],
  );
  if (!invitation.rowCount) return "already-member" as const;
  const workspace = await db.query<{ name: string }>("SELECT name FROM workspaces WHERE id=$1", [context.workspaceId]);
  try {
    const sent = await sendAuthEmail({ to: app.rows[0].email, subject: "Your Watchtower beta workspace invitation", text: `Hello ${app.rows[0].name},\n\nYou are invited to join ${workspace.rows[0]?.name ?? "a Watchtower workspace"} as a member. This link expires in seven days.\n\n${url}\n\nSign in or create an account using this email, verify it, then reopen this link to join.` });
    if (!sent) {
      await db.query("DELETE FROM workspace_invitations WHERE id=$1 AND accepted_at IS NULL", [invitation.rows[0].id]);
      return "delivery-unavailable" as const;
    }
    await db.query("INSERT INTO workspace_events(workspace_id,actor_user_id,event_type,entity_type,payload) VALUES($1,$2,'workspace.invitation_sent','workspace_invitation','{}'::jsonb)", [context.workspaceId, context.userId]);
  } catch {
    await db.query("DELETE FROM workspace_invitations WHERE id=$1 AND accepted_at IS NULL", [invitation.rows[0].id]);
    throw new Error("Invitation email could not be sent.");
  }
  return "sent" as const;
}

export async function getInvitation(token: string) {
  if (token.length < 32 || token.length > 128) return null;
  return withDatabaseScope({ invitationTokenHash: hashToken(token) }, async () => {
  const result = await db.query<{ workspace_name: string; email: string; expires_at: Date }>(
    `SELECT w.name AS workspace_name,i.email,i.expires_at FROM workspace_invitations i JOIN workspaces w ON w.id=i.workspace_id
     WHERE i.token_hash=$1 AND i.accepted_at IS NULL AND i.expires_at>now()`, [hashToken(token)]);
  return result.rows[0] ?? null;
  });
}

export async function acceptWorkspaceInvitation(token: string, userId: string, email: string, sessionId: string) {
  return withDatabaseScope({ invitationTokenHash: hashToken(token) }, async () => {
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const invitation = await client.query<{ id: string; workspace_id: string; email: string }>(
      "SELECT id,workspace_id,email FROM workspace_invitations WHERE token_hash=$1 AND accepted_at IS NULL AND expires_at>now() FOR UPDATE", [hashToken(token)]);
    const row = invitation.rows[0];
    if (!row || row.email !== email.toLowerCase()) { await client.query("ROLLBACK"); return null; }
    const user = await client.query("SELECT 1 FROM users WHERE id=$1 AND email=$2 AND email_verified_at IS NOT NULL", [userId, row.email]);
    if (!user.rowCount) { await client.query("ROLLBACK"); return null; }
    await client.query("SELECT set_config('watchtower.user_id',$1,true),set_config('watchtower.workspace_id',$2,true)", [userId, row.workspace_id]);
    await client.query("INSERT INTO workspace_memberships(workspace_id,user_id,role) VALUES($1,$2,'member') ON CONFLICT(workspace_id,user_id) DO NOTHING", [row.workspace_id, userId]);
    await client.query("UPDATE workspace_invitations SET accepted_by=$2,accepted_at=now() WHERE id=$1", [row.id, userId]);
    const activeSession = await client.query("UPDATE sessions SET active_workspace_id=$1 WHERE id=$2 AND user_id=$3 AND expires_at>now() RETURNING id", [row.workspace_id, sessionId, userId]);
    if (!activeSession.rowCount) throw new Error("An active session is required to accept an invitation.");
    await client.query("INSERT INTO workspace_events(workspace_id,actor_user_id,event_type,entity_type,entity_id,payload) VALUES($1,$2,'workspace.invitation_accepted','user',$2,'{}'::jsonb)", [row.workspace_id, userId]);
    await client.query("COMMIT");
    return row.workspace_id;
  } catch (error) { await client.query("ROLLBACK"); throw error; }
  finally { client.release(); }
  });
}

async function submitFeedbackImpl(context: WorkspaceContext, input: { category: string; subject: string; message: string }) {
  await authorizeWorkspaceMember(context.userId, context.workspaceId);
  if (!["bug", "idea", "other"].includes(input.category) || input.subject.trim().length < 1 || input.subject.length > 160 || input.message.trim().length < 10 || input.message.length > 4000) return false;
  await db.query("INSERT INTO workspace_feedback(workspace_id,user_id,category,subject,message) VALUES($1,$2,$3,$4,$5)", [context.workspaceId, context.userId, input.category, input.subject.trim(), input.message.trim()]);
  await db.query("INSERT INTO workspace_events(workspace_id,actor_user_id,event_type,entity_type,payload) VALUES($1,$2,'feedback.submitted','feedback','{}'::jsonb)", [context.workspaceId, context.userId]);
  return true;
}

export async function listFeedback(adminUserId: string) {
  return withVerifiedBetaAdmin(adminUserId, "beta.feedback.list", async () => {
  const result = await db.query(`SELECT f.id,f.workspace_id,w.name AS workspace_name,f.user_id,u.name AS user_name,f.category,f.subject,f.message,f.status,f.created_at
    FROM workspace_feedback f JOIN workspaces w ON w.id=f.workspace_id LEFT JOIN users u ON u.id=f.user_id
    ORDER BY f.created_at DESC LIMIT 500`);
  return result.rows;
  });
}

export async function updateFeedbackStatus(id: string, status: "open" | "reviewing" | "resolved", adminUserId: string) {
  return withVerifiedBetaAdmin(adminUserId, "beta.feedback.update", async () => {
  const result = await db.query("UPDATE workspace_feedback SET status=$2 WHERE id=$1 RETURNING id", [id,status]);
  return Boolean(result.rowCount);
  });
}

export async function getBetaAnalytics(adminUserId: string) {
  return withVerifiedBetaAdmin(adminUserId, "beta.analytics.view", async () => {
  const result = await db.query<{ registrations: number; approved_applications: number; approved_beta_users: number; active_workspaces: number; agents_created: number; tasks_created: number; executions_started: number; executions_completed: number; returning_users: number }>(
    `SELECT
      (SELECT count(*)::int FROM users WHERE created_at >= now()-interval '30 days') AS registrations,
      (SELECT count(*)::int FROM early_access_applications WHERE status='approved') AS approved_applications,
      (SELECT count(DISTINCT accepted_by)::int FROM workspace_invitations WHERE accepted_at IS NOT NULL) AS approved_beta_users,
      (SELECT count(DISTINCT e.workspace_id)::int FROM workspace_events e JOIN workspaces w ON w.id=e.workspace_id WHERE e.created_at >= now()-interval '30 days' AND w.is_demo=false) AS active_workspaces,
      (SELECT count(*)::int FROM agents a JOIN workspaces w ON w.id=a.workspace_id WHERE a.created_at >= now()-interval '30 days' AND w.is_demo=false) AS agents_created,
      (SELECT count(*)::int FROM tasks t JOIN workspaces w ON w.id=t.workspace_id WHERE t.created_at >= now()-interval '30 days' AND w.is_demo=false) AS tasks_created,
      (SELECT count(*)::int FROM agent_executions e JOIN workspaces w ON w.id=e.workspace_id WHERE e.created_at >= now()-interval '30 days' AND w.is_demo=false) AS executions_started,
      (SELECT count(*)::int FROM agent_executions e JOIN workspaces w ON w.id=e.workspace_id WHERE e.status='succeeded' AND e.finished_at >= now()-interval '30 days' AND w.is_demo=false) AS executions_completed,
      (SELECT count(DISTINCT actor_user_id)::int FROM (SELECT e.actor_user_id FROM workspace_events e JOIN workspaces w ON w.id=e.workspace_id WHERE e.event_type='auth.login' AND e.created_at >= now()-interval '30 days' AND w.is_demo=false GROUP BY e.actor_user_id HAVING count(DISTINCT e.created_at::date)>1) AS login_days) AS returning_users`);
  return result.rows[0];
  });
}

export async function recordWorkspaceLogin(userId: string) {
  const memberships = await withDatabaseScope({ userId }, () => db.query<{ workspace_id: string }>("SELECT workspace_id FROM workspace_memberships WHERE user_id=$1", [userId]));
  for (const membership of memberships.rows) {
    await withWorkspaceDatabaseScope({ userId, workspaceId: membership.workspace_id, role: "member" }, () => db.query(
      "INSERT INTO workspace_events(workspace_id,actor_user_id,event_type,entity_type,entity_id,payload) VALUES($1,$2,'auth.login','user',$2,'{}'::jsonb)", [membership.workspace_id, userId]));
  }
}

export async function completeOnboarding(userId: string) {
  await db.query("UPDATE users SET onboarding_completed_at=COALESCE(onboarding_completed_at,now()) WHERE id=$1", [userId]);
}

export const inviteApprovedApplicant = workspaceScopedService(inviteApprovedApplicantImpl);
export const submitFeedback = workspaceScopedService(submitFeedbackImpl);
