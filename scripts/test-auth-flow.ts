import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import pg from "pg";

async function main() {
try {
  const envText = await readFile(new URL("../.env.local", import.meta.url), "utf8");
  for (const line of envText.split(/\r?\n/)) {
    const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (match && !process.env[match[1]]) process.env[match[1]] = match[2];
  }
} catch {}

if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL must be configured before running test:auth.");
const appUrl = process.env.APP_URL ?? "http://127.0.0.1:3000";
const { db } = await import("../lib/db");
const admin = new pg.Pool({ connectionString: process.env.TEST_ADMIN_DATABASE_URL ?? "postgresql://postgres@/watchtower_dev?host=/private/tmp/wtpg&port=54329" });
const { registerUser, checkCredentials, verifyEmailToken, requestPasswordReset, resetPasswordWithToken } = await import("../lib/auth-service");
const { hashPassword, hashToken } = await import("../lib/security");
const { createWorkspaceForUser } = await import("../lib/workspaces");
const { createSessionRecord, revokeSessionToken } = await import("../lib/session");
const { authorizeWorkspaceMember, setActiveWorkspaceForSession, WorkspaceAccessDenied } = await import("../lib/workspace-access");
const { appendWorkspaceEvent, listWorkspaceEvents, enqueueWorkspaceJob, listWorkspaceJobs } = await import("../lib/workspace-records");

const email = `stage2-${Date.now()}@example.test`;
const originalPassword = "StageTwo-password-123";
const replacementPassword = "StageTwo-updated-456";
const memberEmail = `stage2-member-${Date.now()}@example.test`;
const userIds: string[] = [];
const workspaceIds: string[] = [];

async function requireRedirect(response: Response, pathname: string) {
  assert.ok(response.status >= 300 && response.status < 400, `expected redirect, got ${response.status}`);
  assert.equal(new URL(response.headers.get("location")!, appUrl).pathname, pathname);
}

try {
  const signup = await registerUser("Stage Two Tester", email, originalPassword);
  assert.ok(signup, "signup should create a user");
  userIds.push(signup.id);
  assert.equal((await checkCredentials(email, originalPassword)).status, "unverified", "unverified users cannot log in yet");

  const verifyResponse = await fetch(`${appUrl}/verify-email?token=${encodeURIComponent(signup.verificationToken)}`, { redirect: "manual" });
  await requireRedirect(verifyResponse, "/onboarding");
  assert.equal(verifyResponse.headers.get("cache-control"), "no-store, max-age=0", "verification links are not cached");
  assert.equal(verifyResponse.headers.get("referrer-policy"), "no-referrer", "verification tokens are not sent as referrers");
  const cookieHeader = verifyResponse.headers.get("set-cookie");
  assert.ok(cookieHeader?.includes("HttpOnly"), "session cookie must be HttpOnly");
  const initialCookie = cookieHeader!.split(";")[0];
  const initialSessionToken = decodeURIComponent(initialCookie.slice(initialCookie.indexOf("=") + 1));
  const verificationSession = await admin.query<{ id: string }>("SELECT id FROM sessions WHERE token_hash = $1", [hashToken(initialSessionToken)]);
  const sessionId = verificationSession.rows[0].id;
  assert.equal((await checkCredentials(email, originalPassword)).status, "verified", "verified account accepts its password");
  assert.equal(await verifyEmailToken(signup.verificationToken), null, "verification links can only be used once");

  const onboarding = await fetch(`${appUrl}/onboarding`, { headers: { cookie: initialCookie } });
  assert.equal(onboarding.status, 200);
  assert.match(await onboarding.text(), /Create (?:a|your) workspace/);
  const workspace = await createWorkspaceForUser(signup.id, sessionId, "Stage Two Test Workspace");
  assert.equal(workspace.status, "created");
  workspaceIds.push(workspace.workspaceId);
  assert.equal(workspace.role, "owner");

  const ownerMembership = await admin.query<{ role: string }>("SELECT role FROM workspace_memberships WHERE user_id = $1 AND workspace_id = $2", [signup.id, workspace.workspaceId]);
  assert.equal(ownerMembership.rows[0]?.role, "owner");
  const dashboard = await fetch(appUrl, { headers: { cookie: initialCookie } });
  assert.equal(dashboard.status, 200);
  assert.equal(dashboard.headers.get("x-content-type-options"), "nosniff", "security headers are set");
  assert.equal(dashboard.headers.get("x-frame-options"), "DENY", "dashboard cannot be framed");
  const dashboardHtml = await dashboard.text();
  assert.match(dashboardHtml, /Stage Two Tester/);
  assert.match(dashboardHtml, /Stage Two Test Workspace/);
  await requireRedirect(await fetch(`${appUrl}/admin/early-access`, { headers: { cookie: initialCookie }, redirect: "manual" }), "/");
  const health = await fetch(`${appUrl}/api/health`, { headers: { "x-real-ip": "127.0.0.2" } });
  assert.equal(health.status, 200, "health endpoint checks the local database");
  assert.equal(health.headers.get("cache-control"), "no-store, max-age=0");
  assert.doesNotMatch(await health.text(), /DATABASE_URL|ENCRYPTION_KEY|SMTP_PASSWORD/);
  for (const [path, heading] of [["/agents", /Agents/], ["/tasks", /Tasks/], ["/executions", /Executions/], ["/security", /Security/], ["/approvals", /Approvals/], ["/activity", /Activity/], ["/integrations", /Integrations/]] as const) {
    const protectedPage = await fetch(`${appUrl}${path}`, { headers: { cookie: initialCookie } });
    assert.equal(protectedPage.status, 200, `${path} is available to the authenticated workspace member`);
    assert.match(await protectedPage.text(), heading, `${path} renders its Stage 3/4 page`);
  }

  const secondWorkspace = await createWorkspaceForUser(signup.id, sessionId, "Stage 2 Second Workspace");
  assert.equal(secondWorkspace.status, "created");
  workspaceIds.push(secondWorkspace.workspaceId);
  const secondDashboard = await fetch(appUrl, { headers: { cookie: initialCookie } });
  assert.match(await secondDashboard.text(), /Stage 2 Second Workspace/, "creating a workspace makes it active for this session");
  assert.equal(await setActiveWorkspaceForSession(sessionId, signup.id, workspace.workspaceId), true);
  const switchedDashboard = await fetch(appUrl, { headers: { cookie: initialCookie } });
  assert.match(await switchedDashboard.text(), /Stage Two Test Workspace/, "switching restores the selected workspace context");
  await assert.rejects(
    () => authorizeWorkspaceMember(signup.id, "00000000-0000-4000-8000-000000000001"),
    WorkspaceAccessDenied,
    "a workspace with no membership is denied",
  );

  const publicHome = await fetch(appUrl);
  assert.equal(publicHome.status, 200, "signed-out visitors can see the early-access landing page");
  assert.match(await publicHome.text(), /Request early access/);
  await requireRedirect(await fetch(`${appUrl}/agents`, { redirect: "manual" }), "/login");
  await revokeSessionToken(initialSessionToken);
  await requireRedirect(await fetch(`${appUrl}/agents`, { headers: { cookie: initialCookie }, redirect: "manual" }), "/login");

  assert.equal((await checkCredentials(email, originalPassword)).status, "verified", "login credentials remain valid after logout");
  const loginToken = await createSessionRecord(signup.id);
  const loginCookie = `watchtower_session=${loginToken}`;
  assert.equal((await fetch(appUrl, { headers: { cookie: loginCookie } })).status, 200, "a valid session opens the dashboard");

  const resetToken = await requestPasswordReset(email);
  assert.ok(resetToken, "verified account receives a password-reset link");
  assert.equal(await resetPasswordWithToken(resetToken, replacementPassword), true);
  assert.equal(await resetPasswordWithToken(resetToken, replacementPassword), false, "reset link is single-use");
  assert.equal((await checkCredentials(email, originalPassword)).status, "invalid", "old password is revoked");
  assert.equal((await checkCredentials(email, replacementPassword)).status, "verified", "new password is accepted");
  const revokedSession = await admin.query("SELECT 1 FROM sessions WHERE token_hash = $1", [hashToken(loginToken)]);
  assert.equal(revokedSession.rowCount, 0, "password reset revokes existing sessions");

  const resetLoginToken = await createSessionRecord(signup.id);
  const resetLoginCookie = `watchtower_session=${resetLoginToken}`;
  assert.equal((await fetch(appUrl, { headers: { cookie: resetLoginCookie } })).status, 200);
  await revokeSessionToken(resetLoginToken);
  await requireRedirect(await fetch(`${appUrl}/agents`, { headers: { cookie: resetLoginCookie }, redirect: "manual" }), "/login");

  const memberPassword = await hashPassword("Temporary-member-password-456");
  const member = await admin.query<{ id: string }>(
    "INSERT INTO users(name, email, password_hash, email_verified_at) VALUES ('Test Member', $1, $2, now()) RETURNING id",
    [memberEmail, memberPassword],
  );
  userIds.push(member.rows[0].id);
  await admin.query("INSERT INTO workspace_memberships(workspace_id, user_id, role) VALUES ($1, $2, 'member')", [workspace.workspaceId, member.rows[0].id]);
  const memberRole = await admin.query<{ role: string }>("SELECT role FROM workspace_memberships WHERE user_id = $1 AND workspace_id = $2", [member.rows[0].id, workspace.workspaceId]);
  assert.equal(memberRole.rows[0]?.role, "member");

  const ownerContext = await authorizeWorkspaceMember(signup.id, workspace.workspaceId);
  const memberContext = await authorizeWorkspaceMember(member.rows[0].id, workspace.workspaceId);
  await appendWorkspaceEvent(ownerContext, { eventType: "test.owner_event", payload: { source: "integration" } });
  await appendWorkspaceEvent(memberContext, { eventType: "test.member_event" });
  const workspaceEvents = await listWorkspaceEvents(memberContext);
  assert.deepEqual(workspaceEvents.map((event: { event_type: string }) => event.event_type).sort(), ["test.member_event", "test.owner_event"]);
  const idempotencyKey = `idempotent-${Date.now()}`;
  const jobId = await enqueueWorkspaceJob(memberContext, "test.noop", { test: true }, idempotencyKey);
  assert.equal(await enqueueWorkspaceJob(memberContext, "test.noop", { test: true }, idempotencyKey), jobId);
  assert.equal((await listWorkspaceJobs(ownerContext)).length, 1, "workspace jobs are scoped to that workspace");
  await assert.rejects(() => listWorkspaceEvents({ userId: member.rows[0].id, workspaceId: secondWorkspace.workspaceId, role: "member" }), WorkspaceAccessDenied);
  await assert.rejects(() => listWorkspaceJobs({ userId: member.rows[0].id, workspaceId: secondWorkspace.workspaceId, role: "member" }), WorkspaceAccessDenied);
  assert.equal(await setActiveWorkspaceForSession(sessionId, member.rows[0].id, secondWorkspace.workspaceId), false, "a non-member cannot switch another user's session");

  console.log("Workspace/auth integration passed: signup, verification, protected routes, active workspace creation and switching, Owner/Member roles, tenant isolation, event/job scoping and idempotency, login, logout, and password reset.");
} finally {
  if (workspaceIds.length) await admin.query("DELETE FROM workspaces WHERE id = ANY($1::uuid[])", [workspaceIds]);
  if (userIds.length) await admin.query("DELETE FROM users WHERE id = ANY($1::uuid[])", [userIds]);
  await admin.end();
  await db.end();
}
}

void main();
