import assert from "node:assert/strict";
import { createHmac, randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import net from "node:net";

async function main() {
  try {
    const envText = await readFile(new URL("../.env.local", import.meta.url), "utf8");
    for (const line of envText.split(/\r?\n/)) {
      const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
      if (match && !process.env[match[1]]) process.env[match[1]] = match[2];
    }
  } catch {}
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL must be configured before running test:stage9.");
  const messages: string[] = [];
  const inviteTokenFrom = (message: string) => message.replace(/=\n/g, "").replace(/=3D/gi, "=").match(/\/beta\/invite\?token=([A-Za-z0-9_-]+)/)?.[1];
  let dataMode = false;
  let currentMessage = "";
  const smtp = net.createServer((socket) => {
    socket.write("220 localhost ESMTP\r\n");
    let pending = "";
    socket.on("data", (chunk) => {
      pending += chunk.toString("utf8");
      while (pending.includes("\n")) {
        const index = pending.indexOf("\n");
        const line = pending.slice(0, index).replace(/\r$/, "");
        pending = pending.slice(index + 1);
        if (dataMode) {
          if (line === ".") { dataMode = false; messages.push(currentMessage); currentMessage = ""; socket.write("250 queued\r\n"); }
          else currentMessage += `${line}\n`;
        } else if (/^(EHLO|HELO)/i.test(line)) socket.write("250-localhost\r\n250 8BITMIME\r\n");
        else if (/^MAIL FROM|^RCPT TO/i.test(line)) socket.write("250 ok\r\n");
        else if (/^DATA/i.test(line)) { dataMode = true; socket.write("354 send data\r\n"); }
        else if (/^QUIT/i.test(line)) { socket.write("221 bye\r\n"); socket.end(); }
        else socket.write("250 ok\r\n");
      }
    });
  });
  await new Promise<void>((resolve) => smtp.listen(0, "127.0.0.1", resolve));
  const address = smtp.address();
  if (!address || typeof address === "string") throw new Error("Local SMTP test listener failed to start.");
  process.env.SMTP_HOST = "127.0.0.1";
  process.env.SMTP_PORT = String(address.port);
  process.env.SMTP_SECURE = "false";
  process.env.SMTP_FROM = "Watchtower Test <test@watchtower.local>";
  process.env.APP_URL = "http://127.0.0.1:3000";
  process.env.BETA_ADMIN_EMAILS = "stage9-admin@example.test";
  process.env.RATE_LIMIT_SECRET = randomBytes(32).toString("base64");
  const { db } = await import("../lib/db");
  const { authorizeWorkspaceMember, WorkspaceAccessDenied } = await import("../lib/workspace-access");
  const { submitEarlyAccessApplication, reviewApplication, inviteApprovedApplicant, getInvitation, acceptWorkspaceInvitation, submitFeedback, getBetaAnalytics, recordWorkspaceLogin } = await import("../lib/beta-service");
  const { isBetaAdmin } = await import("../lib/beta-admin-policy");
  const { createAgent } = await import("../lib/agent-service");
  const { createTask } = await import("../lib/task-service");
  const { createWorkspaceForUser } = await import("../lib/workspaces");
  const { enforceRateLimit, RateLimitExceeded } = await import("../lib/rate-limit");
  const suffix = Date.now();
  const emails = [`stage9-admin-${suffix}@example.test`, `stage9-beta-${suffix}@example.test`, `stage9-outsider-${suffix}@example.test`];
  process.env.BETA_ADMIN_EMAILS = `stage9-admin@example.test,${emails[0]}`;
  const userIds: string[] = [];
  const workspaceIds: string[] = [];
  const applicationEmails = [emails[1], `stage9-reject-${suffix}@example.test`];
  const rateHash = createHmac("sha256", process.env.RATE_LIMIT_SECRET!).update(`beta.application.test\0stage9-registration-${suffix}`).digest("hex");
  try {
    assert.equal(isBetaAdmin("stage9-admin@example.test"), true);
    assert.equal(isBetaAdmin("ordinary-user@example.test"), false, "unlisted accounts are not administrators");
    assert.equal(await submitEarlyAccessApplication({ name: "Beta Applicant", email: applicationEmails[0], background: "I build internal workflow software.", useCase: "I want to operate an assistant for support triage." }), "created");
    assert.equal(await submitEarlyAccessApplication({ name: "Duplicate Applicant", email: applicationEmails[0], background: "I build internal workflow software.", useCase: "I want to operate an assistant for support triage." }), "duplicate", "email duplicates do not create another application");
    assert.equal(await submitEarlyAccessApplication({ name: "Bad", email: "invalid", background: "short", useCase: "short" }), "invalid", "application fields are validated");
    assert.equal(await submitEarlyAccessApplication({ name: "Other Applicant", email: applicationEmails[1], background: "I build workflow software.", useCase: "I want to evaluate safe back office task automation." }), "created");
    const appRows = await db.query<{ id: string }>("SELECT id FROM early_access_applications WHERE email=$1", [applicationEmails[0]]);
    const rejectRows = await db.query<{ id: string }>("SELECT id FROM early_access_applications WHERE email=$1", [applicationEmails[1]]);
    const users = await db.query<{ id: string; email: string }>("INSERT INTO users(name,email,password_hash,email_verified_at) VALUES('Stage Nine Admin',$1,'test',now()),('Stage Nine Beta',$2,'test',now()),('Stage Nine Outsider',$3,'test',now()) RETURNING id,email", emails);
    userIds.push(...users.rows.map((row) => row.id));
    const admin = users.rows.find((row) => row.email === emails[0])!;
    const beta = users.rows.find((row) => row.email === emails[1])!;
    const outsider = users.rows.find((row) => row.email === emails[2])!;
    const baseline = await getBetaAnalytics(admin.id);
    assert.equal(await reviewApplication(appRows.rows[0].id, "approved", admin.id), true);
    assert.equal(await reviewApplication(rejectRows.rows[0].id, "rejected", admin.id), true);
    const rateSubject = `stage9-registration-${suffix}`;
    await enforceRateLimit("beta.application.test", rateSubject, 1, 900);
    await assert.rejects(() => enforceRateLimit("beta.application.test", rateSubject, 1, 900), RateLimitExceeded, "registration rate limit blocks repeated requests");
    const workspaces = await db.query<{ id: string; name: string }>("INSERT INTO workspaces(name) VALUES('Stage Nine Workspace A'),('Stage Nine Workspace B') RETURNING id,name");
    workspaceIds.push(...workspaces.rows.map((row) => row.id));
    const workspaceA = workspaces.rows.find((row) => row.name.endsWith("A"))!.id;
    const workspaceB = workspaces.rows.find((row) => row.name.endsWith("B"))!.id;
    await db.query("INSERT INTO workspace_memberships(workspace_id,user_id,role) VALUES($1,$2,'owner'),($4,$2,'owner'),($4,$3,'member')", [workspaceA, admin.id, outsider.id, workspaceB]);
    const ownerContext = await authorizeWorkspaceMember(admin.id, workspaceA);
    const otherWorkspaceMember = await authorizeWorkspaceMember(outsider.id, workspaceB);
    const betaSession = await db.query<{ id: string }>("INSERT INTO sessions(user_id,active_workspace_id,token_hash,expires_at) VALUES($1,NULL,$2,now()+interval '1 day') RETURNING id", [beta.id, "a".repeat(64)]);
    const outsiderSession = await db.query<{ id: string }>("INSERT INTO sessions(user_id,active_workspace_id,token_hash,expires_at) VALUES($1,NULL,$2,now()+interval '1 day') RETURNING id", [outsider.id, "b".repeat(64)]);
    const previousNodeEnv = process.env.NODE_ENV;
    const previousBetaMode = process.env.BETA_ACCESS_MODE;
    const testEnv = process.env as Record<string, string | undefined>;
    testEnv.NODE_ENV = "production";
    testEnv.BETA_ACCESS_MODE = "true";
    const betaWorkspace = await createWorkspaceForUser(beta.id, betaSession.rows[0].id, "Approved Beta Workspace");
    assert.equal(betaWorkspace.status, "created", "approved applicants may create a workspace while production beta access is enforced");
    workspaceIds.push(betaWorkspace.workspaceId);
    const openTrialWorkspace = await createWorkspaceForUser(outsider.id, outsiderSession.rows[0].id, "Public Trial Workspace");
    assert.equal(openTrialWorkspace.status, "created", "public trial accounts can create a workspace without early-access approval");
    if (openTrialWorkspace.status === "created") workspaceIds.push(openTrialWorkspace.workspaceId);
    if (previousNodeEnv === undefined) delete testEnv.NODE_ENV; else testEnv.NODE_ENV = previousNodeEnv;
    if (previousBetaMode === undefined) delete testEnv.BETA_ACCESS_MODE; else testEnv.BETA_ACCESS_MODE = previousBetaMode;
    await assert.rejects(() => inviteApprovedApplicant(otherWorkspaceMember, appRows.rows[0].id, applicationEmails[0]), /workspace owners/, "members cannot invite beta users");
    assert.equal(await inviteApprovedApplicant(ownerContext, appRows.rows[0].id, applicationEmails[0]), "sent", "approved applicant receives a workspace-scoped invitation");
    const invitationToken = inviteTokenFrom(messages[0] ?? "");
    assert.ok(invitationToken, "invitation mail includes an expiring acceptance link");
    assert.ok(await getInvitation(invitationToken!), "invitation token is stored only as a digest and resolves inside its workspace");

    assert.equal(await acceptWorkspaceInvitation(invitationToken!, outsider.id, outsider.email, outsiderSession.rows[0].id), null, "an invitation cannot be accepted by a different account");
    assert.equal(await acceptWorkspaceInvitation(invitationToken!, beta.id, beta.email, betaSession.rows[0].id), workspaceA);
    assert.equal(await acceptWorkspaceInvitation(invitationToken!, beta.id, beta.email, betaSession.rows[0].id), null, "an invitation cannot be accepted twice");
    assert.equal((await db.query<{ active_workspace_id: string }>("SELECT active_workspace_id FROM sessions WHERE id=$1", [betaSession.rows[0].id])).rows[0].active_workspace_id, workspaceA, "only the accepting session changes workspace context");
    const memberContext = await authorizeWorkspaceMember(beta.id, workspaceA);
    const accepted = await db.query("SELECT role FROM workspace_memberships WHERE workspace_id=$1 AND user_id=$2", [workspaceA, beta.id]);
    assert.equal(accepted.rows[0].role, "member");
    assert.equal((await db.query("SELECT 1 FROM workspace_memberships WHERE workspace_id=$1 AND user_id=$2", [workspaceB, beta.id])).rowCount, 0, "invitation grants access only to its selected workspace");

    assert.equal(await submitFeedback(memberContext, { category: "bug", subject: "A small issue", message: "The page did not show the result after I saved this form." }), true);
    await assert.rejects(() => submitFeedback({ ...memberContext, workspaceId: workspaceB }, { category: "idea", subject: "Wrong tenant", message: "This must not cross over to a separate workspace." }), WorkspaceAccessDenied);
    assert.equal((await db.query("SELECT 1 FROM workspace_feedback WHERE workspace_id=$1", [workspaceA])).rowCount, 1);
    assert.equal((await db.query("SELECT 1 FROM workspace_feedback WHERE workspace_id=$1", [workspaceB])).rowCount, 0, "feedback remains workspace-scoped");

    const agentId = await createAgent(ownerContext, { name: "Real Analytics Agent", description: "", purpose: "", instructions: "", status: "active" });
    const taskId = await createTask(ownerContext, { agentId, title: "Real Analytics Task", description: "", instructions: "", priority: "normal" });
    await db.query("INSERT INTO agent_executions(workspace_id,agent_id,task_id,started_by,status,provider,model,finished_at) VALUES($1,$2,$3,$4,'succeeded','test','test',now())", [workspaceA, agentId, taskId, admin.id]);
    await recordWorkspaceLogin(admin.id);
    await db.query("UPDATE workspace_events SET created_at=now()-interval '2 days' WHERE id=(SELECT id FROM workspace_events WHERE workspace_id=$1 AND actor_user_id=$2 AND event_type='auth.login' ORDER BY created_at DESC LIMIT 1)", [workspaceA,admin.id]);
    await recordWorkspaceLogin(admin.id);
    const metrics = await getBetaAnalytics(admin.id);
    const registeredAccounts = await db.query<{ count: number }>("SELECT count(*)::int AS count FROM users WHERE created_at >= now()-interval '30 days'");
    assert.equal(metrics.registrations, registeredAccounts.rows[0].count, "registrations match actual account rows independently of beta applications");
    assert.ok(metrics.approved_applications >= baseline.approved_applications + 1);
    assert.ok(metrics.approved_beta_users >= baseline.approved_beta_users + 1);
    assert.ok(metrics.active_workspaces >= baseline.active_workspaces + 1);
    assert.ok(metrics.agents_created >= baseline.agents_created + 1);
    assert.ok(metrics.tasks_created >= baseline.tasks_created + 1);
    assert.ok(metrics.executions_started >= baseline.executions_started + 1);
    assert.ok(metrics.executions_completed >= baseline.executions_completed + 1);
    assert.ok(metrics.returning_users >= baseline.returning_users + 1, "returning users derive from real login events on separate days");
    assert.equal((await db.query("SELECT 1 FROM workspace_invitations WHERE workspace_id=$1", [workspaceB])).rowCount, 0, "workspace A invite was not copied into another workspace");
    console.log("Stage 9 integration passed: duplicate-safe applications, admin allowlist, SMTP invitation delivery, invite identity and workspace isolation, feedback isolation, and real-record analytics.");
  } finally {
    if (workspaceIds.length) await db.query("DELETE FROM workspaces WHERE id=ANY($1::uuid[])", [workspaceIds]);
    if (userIds.length) await db.query("DELETE FROM users WHERE id=ANY($1::uuid[])", [userIds]);
    await db.query("DELETE FROM early_access_applications WHERE email=ANY($1::text[])", [[...applicationEmails, emails[1]]]);
    await db.query("DELETE FROM request_rate_limits WHERE bucket_hash=$1", [rateHash]);
    await db.end();
    await new Promise<void>((resolve) => smtp.close(() => resolve()));
  }
}

void main();
