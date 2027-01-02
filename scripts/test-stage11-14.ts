import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import pg from "pg";

async function main() {
  try { const env = await readFile(new URL("../.env.local", import.meta.url), "utf8"); for (const line of env.split(/\r?\n/)) { const match = line.match(/^([A-Z0-9_]+)=(.*)$/); if (match && !process.env[match[1]]) process.env[match[1]] = match[2]; } } catch {}
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required for Stage 11–14 integration tests and must use the restricted watchtower_app role.");
  const adminUrl = process.env.TEST_ADMIN_DATABASE_URL;
  if (!adminUrl) throw new Error("TEST_ADMIN_DATABASE_URL is required for Stage 11–14 fixture setup/cleanup. Keep DATABASE_URL on the restricted watchtower_app role; the admin URL is used only for test fixtures and catalog checks.");
  const admin = new pg.Pool({ connectionString: adminUrl, max: 2 });
  const { db } = await import("../lib/db");
  const { authorizeWorkspaceMember, WorkspaceAccessDenied } = await import("../lib/workspace-access");
  const { createAgent, getAgent } = await import("../lib/agent-service");
  const { createTask, getTask } = await import("../lib/task-service");
  const { createSecurityPolicy, setAgentPolicyAssignment, evaluateAgentAction, resolveApprovalRequest } = await import("../lib/security-service");
  const { registerGodReadTool } = await import("../lib/god-service");
  process.env.ACTION_APPROVAL_SECRET ??= "stage11-test-action-approval-secret-32-bytes";
  const { createExternalAgentCredential, listExternalAgentCredentials, revokeExternalAgentCredential, evaluateExternalAgentRequest, consumeExternalAgentApproval } = await import("../lib/external-agent-service");
  const { runDemoScenario, createDemoWorkspace } = await import("../lib/demo-service");
  const { getBetaAnalytics } = await import("../lib/beta-service");
  const suffix = Date.now();
  process.env.BETA_ADMIN_EMAILS = `s11-a-${suffix}@example.test`;
  const users: string[] = [];
  const workspaces: string[] = [];
  const applicantEmails = [`s11-a-${suffix}@example.test`];
  try {
    const insertedUsers = await admin.query<{ id: string }>("INSERT INTO users(name,email,password_hash,email_verified_at) VALUES($1,$2,'test',now()),($3,$4,'test',now()) RETURNING id", [`Isolation A ${suffix}`, `s11-a-${suffix}@example.test`, `Isolation B ${suffix}`, `s11-b-${suffix}@example.test`]);
    users.push(...insertedUsers.rows.map((row) => row.id));
    const insertedWorkspaces = await admin.query<{ id: string }>("INSERT INTO workspaces(name,is_demo) VALUES($1,true),($2,true) RETURNING id", [`DEMO · Isolation A ${suffix}`, `DEMO · Isolation B ${suffix}`]);
    workspaces.push(...insertedWorkspaces.rows.map((row) => row.id));
    const [workspaceA, workspaceB] = workspaces;
    await admin.query("INSERT INTO workspace_memberships(workspace_id,user_id,role) VALUES($1,$2,'owner'),($3,$4,'owner')", [workspaceA, users[0], workspaceB, users[1]]);
    const contextA = await authorizeWorkspaceMember(users[0], workspaceA);
    const contextB = await authorizeWorkspaceMember(users[1], workspaceB);
    await admin.query("INSERT INTO early_access_applications(name,email,developer_background,intended_use_case,status) VALUES('Demo applicant',$1,'Test developer background for demo access.','Test isolated synthetic demo workspace access.','approved')", applicantEmails);
    const session = await admin.query<{ id: string }>("INSERT INTO sessions(user_id,active_workspace_id,token_hash,expires_at) VALUES($1,$2,$3,now()+interval '1 day') RETURNING id", [users[0], workspaceA, `stage11-${suffix}`.padEnd(64,"x").slice(0,64)]);
    const demoWorkspace = await createDemoWorkspace(users[0], session.rows[0].id);
    assert.ok(demoWorkspace, "a signed-in trial user can create an isolated demo workspace");
    workspaces.push(demoWorkspace!);
    assert.equal((await admin.query<{ is_demo: boolean }>("SELECT is_demo FROM workspaces WHERE id=$1", [demoWorkspace])).rows[0].is_demo, true, "created workspace is explicitly identified as demo");
    assert.equal((await admin.query<{ active_workspace_id: string }>("SELECT active_workspace_id FROM sessions WHERE id=$1", [session.rows[0].id])).rows[0].active_workspace_id, demoWorkspace, "only the creating session switches to the new demo workspace");
    const agentId = await createAgent(contextA, { name: "DEMO · Policy walkthrough agent", description: "Synthetic test record", purpose: "Test policy isolation", instructions: "No external tools", status: "active" });
    const taskId = await createTask(contextA, { agentId, title: "DEMO · Isolation task", description: "Synthetic", instructions: "No execution", priority: "normal" });
    assert.ok(taskId);
    assert.equal(await getAgent(contextB, agentId), null, "cross-workspace agent read returns no record");
    assert.equal(await getTask(contextB, taskId!), null, "cross-workspace task read returns no record");
    await assert.rejects(() => getAgent({ ...contextA, userId: users[1] }, agentId), WorkspaceAccessDenied, "membership is rechecked server-side");
    const policyId = await createSecurityPolicy(contextA, { name: "DEMO · test rules", description: "policy integration regression", isActive: true, rules: [
      { action: "demo.allowed_action", decision: "allow" }, { action: "demo.blocked_action", decision: "block" },
      { action: "demo.approval_required", decision: "review" }, { action: "external.ping", decision: "allow" },
      { action: "external.share", decision: "allow" }, { action: "external.delete", decision: "allow" },
      { action: "external.read_status", decision: "allow" },
    ] });
    assert.equal(await setAgentPolicyAssignment(contextA, agentId, policyId, true), true);
    const baseline = await getBetaAnalytics(users[0]);
    const allow = await runDemoScenario(contextA, "demo.allowed_action");
    const block = await runDemoScenario(contextA, "demo.blocked_action");
    const review = await runDemoScenario(contextA, "demo.approval_required");
    assert.equal(allow.decision, "ALLOW");
    assert.equal(block.decision, "BLOCK");
    assert.equal(review.decision, "REVIEW");
    assert.ok(review.approvalRequestId, "review creates the real workspace approval record");
    assert.equal((await runDemoScenario(contextB, "demo.allowed_action").catch(() => null)), null, "demo scenario cannot cross workspace boundaries");
    await assert.rejects(() => runDemoScenario(contextA, "external.unregistered_action" as never), /Unknown demo scenario/);

    // Add a real non-owner workspace member to prove the approval is bound to
    // the owner, not merely any authenticated workspace member.
    await admin.query("INSERT INTO workspace_memberships(workspace_id,user_id,role) VALUES($1,$2,'member')", [workspaceA, users[1]]);
    const nonOwnerContext = await authorizeWorkspaceMember(users[1], workspaceA);
    const issued = await createExternalAgentCredential(contextA, agentId, "Developer test client");
    const malformed = await evaluateExternalAgentRequest(issued.token, { requestId: "not-a-uuid", action: "external.ping", toolName: "external.ping", arguments: {}, target: "agent:task-1" });
    assert.equal(malformed.ok, false, "malformed gateway input is rejected before authorization");
    if (!malformed.ok) assert.equal(malformed.status, 400);
    const listed = await listExternalAgentCredentials(contextA, agentId) as Array<Record<string, unknown>>;
    assert.equal(listed.length, 1);
    assert.equal("token" in listed[0] || "token_hash" in listed[0], false, "credential listing omits token and token hash");
    const requestId = randomUUID();
    const externalInput = { requestId, action: "external.ping", toolName: "external.ping", arguments: { query: "status" }, target: "workspace:status" };
    const external = await evaluateExternalAgentRequest(issued.token, externalInput);
    assert.equal(external.ok, true);
    if (external.ok) {
      assert.equal(external.decision, "REVIEW", "unregistered external.ping is held for owner approval");
      assert.ok(external.approval?.id, "unregistered external.ping creates an approval request");
      assert.equal(external.approval?.required_approver_id, users[0], "unregistered external.ping is bound to the named workspace owner");
    }
    const replay = await evaluateExternalAgentRequest(issued.token, externalInput);
    assert.equal(replay.ok && replay.duplicate, true, "gateway replay returns recorded decision");
    const mismatchedReplay = await evaluateExternalAgentRequest(issued.token, { ...externalInput, action: "external.other", toolName: "external.other" });
    assert.equal(mismatchedReplay.ok, false);
    if (!mismatchedReplay.ok) assert.equal(mismatchedReplay.status, 409);
    const deleteInput = {
      requestId: randomUUID(), action: "external.delete", toolName: "external.delete",
      arguments: { resourceId: "record-456" }, target: "workspace-record:record-456",
    };
    const pendingDelete = await evaluateExternalAgentRequest(issued.token, deleteInput);
    assert.equal(pendingDelete.ok, true);
    if (pendingDelete.ok) {
      assert.equal(pendingDelete.decision, "REVIEW", "unregistered delete tool is held for approval");
      assert.equal(pendingDelete.risk, "critical", "delete retains the original CRITICAL risk tier");
      assert.equal(pendingDelete.approval?.required_approver_id, users[0], "unregistered delete is bound to the named workspace owner");
      assert.equal(await resolveApprovalRequest(nonOwnerContext, pendingDelete.approval!.id, "approved"), false, "a non-owner cannot approve an unregistered delete tool");
      assert.equal(await resolveApprovalRequest(contextA, pendingDelete.approval!.id, "approved"), true, "the named workspace owner can approve the unregistered delete tool");
    }

    await registerGodReadTool(contextA, "external.read_status");
    const registeredRead = await evaluateExternalAgentRequest(issued.token, {
      requestId: randomUUID(), action: "external.read_status", toolName: "external.read_status",
      arguments: { resourceId: "record-456" }, target: "workspace-record:record-456",
    });
    assert.equal(registeredRead.ok, true);
    if (registeredRead.ok) {
      assert.equal(registeredRead.decision, "ALLOW", "owner-registered read tool can proceed when workspace policy allows it");
      assert.equal(registeredRead.risk, "low", "registered read tool is LOW risk");
      assert.equal(registeredRead.approval, null, "registered read tool does not require per-call owner approval");
    }

    const approvalRequestId = randomUUID();
    const approvalInput = {
      requestId: approvalRequestId, action: "external.share", toolName: "external.share",
      arguments: { fileId: "file-123", recipient: "reviewer@example.test" }, target: "workspace-file:file-123",
    };
    const pendingExternal = await evaluateExternalAgentRequest(issued.token, approvalInput);
    assert.equal(pendingExternal.ok, true);
    if (pendingExternal.ok) {
      assert.equal(pendingExternal.decision, "REVIEW", "critical external share requires human review");
      assert.ok(pendingExternal.approval?.id, "external review creates a bound approval request");
      const altered = await consumeExternalAgentApproval(issued.token, { ...approvalInput, arguments: { fileId: "file-123", recipient: "attacker@example.test" } });
      assert.equal(altered.ok, false, "changed arguments cannot consume the original approval");
      if (pendingExternal.approval?.id) {
        assert.equal(await resolveApprovalRequest(contextA, pendingExternal.approval.id, "approved"), true, "named workspace owner can approve the action");
        const permit = await consumeExternalAgentApproval(issued.token, approvalInput);
        assert.equal(permit.ok, true, "exact approved action receives a one-time execution authorization");
        if (permit.ok) assert.equal(permit.execution, "authorized_once");
        const replayedPermit = await consumeExternalAgentApproval(issued.token, approvalInput);
        assert.equal(replayedPermit.ok, false, "a consumed approval cannot be replayed");
      }
    }
    const { POST: gatewayPost } = await import("../app/api/agent-gateway/evaluate/route");
    const oversizedStream = new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(new Uint8Array(16_385)); controller.close(); } });
    const oversizedRequest = new Request("http://watchtower.test/api/agent-gateway/evaluate", { method: "POST", body: oversizedStream, duplex: "half" } as RequestInit & { duplex: "half" });
    assert.equal((await gatewayPost(oversizedRequest)).status, 413, "streamed oversized bodies are rejected before unbounded buffering");
    assert.deepEqual(await listExternalAgentCredentials(contextB, agentId), [], "other workspace cannot list credential records");
    assert.equal(await revokeExternalAgentCredential(contextB, issued.id), false, "other workspace cannot revoke credential");
    const revoked = await revokeExternalAgentCredential(contextA, issued.id);
    assert.equal(revoked, true);
    assert.equal((await evaluateExternalAgentRequest(issued.token, { requestId: randomUUID(), action: "external.ping", toolName: "external.ping", arguments: {}, target: "workspace:status" })).ok, false, "revoked credential stops working");
    const after = await getBetaAnalytics(users[0]);
    for (const key of ["active_workspaces", "agents_created", "tasks_created", "executions_started", "executions_completed"] as const) assert.equal(after[key], baseline[key], `demo records must be excluded from ${key}`);

    const tenantTables = ["workspaces","workspace_memberships","workspace_events","workspace_jobs","workspace_invitations","workspace_feedback","workspace_runtime_settings","agents","tasks","task_notes","security_policies","security_policy_versions","policy_agent_assignments","authorization_decisions","approval_requests","provider_connections","workspace_tools","agent_executions","execution_actions","workflows","automations","automation_runs","cloud_deployments","external_agent_credentials","agent_gateway_requests","god_workspace_settings","god_decisions"];
    const rls = await admin.query<{ relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }>("SELECT c.relname,c.relrowsecurity,c.relforcerowsecurity FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p') AND c.relname = ANY($1::text[]) ORDER BY c.relname", [tenantTables]);
    assert.equal(rls.rows.length, tenantTables.length, "RLS audit found every expected tenant table");
    for (const table of rls.rows) assert.ok(table.relrowsecurity && table.relforcerowsecurity, `${table.relname} must have RLS enabled and forced`);
    console.log("Stage 11–14 tests passed: app-level cross-workspace denial, demo policy decisions and approvals, analytics exclusion, credential secrecy/revocation, external-gateway idempotency, exact-action binding, named-owner approval for unregistered delete tools, non-owner rejection, registered read-tool allowance, and single-use consumption.");
    console.log(`RLS catalog: ${rls.rows.length}/${tenantTables.length} workspace tables have RLS ENABLE and FORCE (catalog check only; Stage 15 exercises policies under watchtower_app).`);
  } finally {
    if (workspaces.length) await admin.query("DELETE FROM workspaces WHERE id=ANY($1::uuid[])", [workspaces]);
    if (users.length) await admin.query("DELETE FROM users WHERE id=ANY($1::uuid[])", [users]);
    await admin.query("DELETE FROM early_access_applications WHERE email=ANY($1::text[])", [applicantEmails]);
    await admin.end();
    await db.end();
  }
}
void main();
