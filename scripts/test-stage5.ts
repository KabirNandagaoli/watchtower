import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

async function main() {
  try {
    const envText = await readFile(new URL("../.env.local", import.meta.url), "utf8");
    for (const line of envText.split(/\r?\n/)) {
      const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
      if (match && !process.env[match[1]]) process.env[match[1]] = match[2];
    }
  } catch {}
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL must be configured before running test:stage5.");
  const { db } = await import("../lib/db");
  const { authorizeWorkspaceMember, WorkspaceAccessDenied } = await import("../lib/workspace-access");
  const { createAgent, updateAgent } = await import("../lib/agent-service");
  const { createTask, updateTaskStatus, getTask } = await import("../lib/task-service");
  const { createSecurityPolicy, setAgentPolicyAssignment, evaluateAgentAction, resolveApprovalRequest } = await import("../lib/security-service");
  const { appendWorkspaceEvent } = await import("../lib/workspace-records");
  const { getActivityFilterOptions, getWorkspaceActivityAnalytics, listAgentActivity, listWorkspaceActivity } = await import("../lib/activity-service");

  const suffix = Date.now();
  const emails = [`stage5-member-${suffix}@example.test`, `stage5-other-${suffix}@example.test`];
  const userIds: string[] = [];
  const workspaceIds: string[] = [];
  try {
    const users = await db.query<{ id: string; email: string }>(
      "INSERT INTO users(name, email, password_hash, email_verified_at) VALUES ('Stage Five Member', $1, 'test', now()), ('Stage Five Other', $2, 'test', now()) RETURNING id, email", emails,
    );
    userIds.push(...users.rows.map((row) => row.id));
    const userA = users.rows.find((row) => row.email === emails[0])!.id;
    const userB = users.rows.find((row) => row.email === emails[1])!.id;
    const workspaces = await db.query<{ id: string; name: string }>("INSERT INTO workspaces(name) VALUES ('Stage Five Workspace A'), ('Stage Five Workspace B') RETURNING id, name");
    workspaceIds.push(...workspaces.rows.map((row) => row.id));
    const workspaceA = workspaces.rows.find((row) => row.name === "Stage Five Workspace A")!.id;
    const workspaceB = workspaces.rows.find((row) => row.name === "Stage Five Workspace B")!.id;
    await db.query("INSERT INTO workspace_memberships(workspace_id, user_id, role) VALUES ($1, $2, 'owner'), ($3, $4, 'owner')", [workspaceA, userA, workspaceB, userB]);
    const contextA = await authorizeWorkspaceMember(userA, workspaceA);
    const contextB = await authorizeWorkspaceMember(userB, workspaceB);
    await assert.rejects(() => listWorkspaceActivity({ ...contextB, workspaceId: workspaceA }), WorkspaceAccessDenied, "activity cannot be queried outside the member's workspace");

    const agentId = await createAgent(contextA, { name: "Activity Agent", description: "", purpose: "", instructions: "", status: "active" });
    assert.equal(await updateAgent(contextA, agentId, { name: "Activity Agent Updated", description: "", purpose: "", instructions: "", status: "active" }), true);
    const taskId = await createTask(contextA, { agentId, title: "Timeline task", description: "", instructions: "", priority: "normal" });
    assert.ok(taskId);
    await updateTaskStatus(contextA, taskId!, "in_progress");
    const policyId = await createSecurityPolicy(contextA, { name: "Activity review", description: "", isActive: true, rules: [{ action: "mail.send", decision: "review" }] });
    await setAgentPolicyAssignment(contextA, agentId, policyId, true);
    const review = await evaluateAgentAction(contextA, agentId, "mail.send");
    assert.equal(review.decision, "REVIEW");
    await resolveApprovalRequest(contextA, review.approvalRequestId!, "approved");
    await appendWorkspaceEvent(contextA, { eventType: "test.activity_note", entityType: "note", payload: { label: "accuracy" } });

    const all = await listWorkspaceActivity(contextA, {}, 100);
    const types = all.map((event: { event_type: string }) => event.event_type);
    for (const type of ["agent.created", "agent.updated", "task.created", "task.status_changed", "security.policy.created", "security.policy.assigned", "security.authorization_decided", "security.approval.approved", "test.activity_note"]) {
      assert.ok(types.includes(type), `activity contains ${type}`);
    }
    assert.equal(types.filter((type: string) => type === "task.status_changed").length, 1, "one status change creates one activity event");
    assert.equal((await getTask(contextA, taskId!))?.history.length, 2, "task timeline reads creation and status from the shared event stream");
    const rawTaskEvents = await db.query("SELECT 1 FROM workspace_events WHERE workspace_id = $1 AND entity_type = 'task' AND entity_id = $2", [workspaceA, taskId]);
    assert.equal(rawTaskEvents.rowCount, 2, "task timeline events are stored once in workspace_events");
    assert.equal((await db.query("SELECT to_regclass('task_history') IS NULL AS dropped")).rows[0].dropped, true, "duplicate task-history table was removed");

    const filteredTask = await listWorkspaceActivity(contextA, { taskId: taskId! }, 100);
    assert.deepEqual(filteredTask.map((event: { event_type: string }) => event.event_type).sort(), ["task.created", "task.status_changed"]);
    const filteredAgent = await listWorkspaceActivity(contextA, { agentId }, 100);
    assert.ok(filteredAgent.some((event: { event_type: string }) => event.event_type === "task.created"));
    assert.ok(filteredAgent.some((event: { event_type: string }) => event.event_type === "security.policy.assigned"));
    const agentActivity = await listAgentActivity(contextA, agentId);
    assert.ok(agentActivity);
    assert.equal(agentActivity.length, filteredAgent.length, "agent history includes agent and related task/security events");
    const filteredType = await listWorkspaceActivity(contextA, { eventType: "task.status_changed" }, 100);
    assert.equal(filteredType.length, 1);
    const options = await getActivityFilterOptions(contextA);
    assert.ok(options.eventTypes.includes("security.authorization_decided"));
    const yesterday = await db.query<{ day: string }>("SELECT (CURRENT_DATE - 1)::text AS day");
    assert.equal((await listWorkspaceActivity(contextA, { to: yesterday.rows[0].day }, 100)).length, 0, "date filter excludes newer events");
    const tomorrow = await db.query<{ day: string }>("SELECT (CURRENT_DATE + 1)::text AS day");
    assert.equal((await listWorkspaceActivity(contextA, { from: tomorrow.rows[0].day }, 100)).length, 0, "date filter excludes older events");

    const analytics = await getWorkspaceActivityAnalytics(contextA);
    assert.equal(analytics.length, 7);
    const today = await db.query<{ day: string }>("SELECT CURRENT_DATE::text AS day");
    const currentDay = analytics.find((day) => day.day === today.rows[0].day);
    assert.ok(currentDay);
    assert.equal(currentDay.total, 9, "analytics count matches nine real events");
    assert.equal(currentDay.agents, 2);
    assert.equal(currentDay.tasks, 2);
    assert.equal(currentDay.security, 4);
    assert.equal((await listWorkspaceActivity(contextB, {}, 100)).length, 0, "another workspace cannot see these activity records");
    assert.equal((await getWorkspaceActivityAnalytics(contextB)).reduce((sum, day) => sum + day.total, 0), 0, "analytics are workspace-scoped");

    console.log("Stage 5 integration passed: event accuracy and single-source task history, agent/task/type/date filters, seven-day analytics, security/approval events, and workspace isolation.");
  } finally {
    if (workspaceIds.length) await db.query("DELETE FROM workspaces WHERE id = ANY($1::uuid[])", [workspaceIds]);
    if (userIds.length) await db.query("DELETE FROM users WHERE id = ANY($1::uuid[])", [userIds]);
    await db.end();
  }
}

void main();
