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
if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL must be configured before running test:stage3.");

const { db } = await import("../lib/db");
const { authorizeWorkspaceMember, WorkspaceAccessDenied } = await import("../lib/workspace-access");
const { createAgent, deleteAgent, getAgent, listAgents, updateAgent } = await import("../lib/agent-service");
const { createTask, getTask, listTasks, updateTaskStatus } = await import("../lib/task-service");
const suffix = Date.now();
const emails = [`stage3-owner-${suffix}@example.test`, `stage3-outsider-${suffix}@example.test`];
const userIds: string[] = [];
const workspaceIds: string[] = [];

try {
  const users = await db.query<{ id: string; email: string }>(
    "INSERT INTO users(name, email, password_hash, email_verified_at) VALUES ('Stage Three Owner', $1, 'test', now()), ('Stage Three Outsider', $2, 'test', now()) RETURNING id, email",
    emails,
  );
  userIds.push(...users.rows.map((row) => row.id));
  const ownerId = users.rows.find((row) => row.email === emails[0])!.id;
  const outsiderId = users.rows.find((row) => row.email === emails[1])!.id;
  const workspaces = await db.query<{ id: string; name: string }>("INSERT INTO workspaces(name) VALUES ('Stage Three Workspace A'), ('Stage Three Workspace B') RETURNING id, name");
  workspaceIds.push(...workspaces.rows.map((row) => row.id));
  const workspaceAId = workspaces.rows.find((row) => row.name === "Stage Three Workspace A")!.id;
  const workspaceBId = workspaces.rows.find((row) => row.name === "Stage Three Workspace B")!.id;
  await db.query("INSERT INTO workspace_memberships(workspace_id, user_id, role) VALUES ($1, $2, 'owner'), ($3, $2, 'owner')", [workspaceAId, ownerId, workspaceBId]);
  await db.query("INSERT INTO workspace_memberships(workspace_id, user_id, role) VALUES ($1, $2, 'member')", [workspaceBId, outsiderId]);
  const firstContext = await authorizeWorkspaceMember(ownerId, workspaceAId);
  const secondContext = await authorizeWorkspaceMember(ownerId, workspaceBId);
  const outsiderContext = await authorizeWorkspaceMember(outsiderId, workspaceBId);

  const agentId = await createAgent(firstContext, { name: "Workspace A Agent", description: "A scoped agent", purpose: "Testing", instructions: "Be careful", status: "active" });
  const agentBId = await createAgent(secondContext, { name: "Workspace B Agent", description: "Private to B", purpose: "Testing", instructions: "Be careful", status: "active" });
  assert.equal((await listAgents(firstContext)).length, 1, "agent list is scoped to its workspace");
  assert.equal(await getAgent(firstContext, agentBId), null, "cross-workspace agent lookup returns no record");
  await assert.rejects(() => listAgents({ ...outsiderContext, workspaceId: workspaceAId }), WorkspaceAccessDenied, "non-member cannot list workspace agents");
  assert.equal(await updateAgent(firstContext, agentId, { name: "Renamed Agent", description: "Updated", purpose: "Testing", instructions: "Updated instructions", status: "paused" }), true);
  assert.equal((await getAgent(firstContext, agentId))?.status, "paused", "agent fields and status can be updated");

  const taskId = await createTask(firstContext, { agentId, title: "Stage Three Task", description: "Task details", instructions: "Task instructions", priority: "high" });
  assert.ok(taskId, "task is created for an agent in the same workspace");
  assert.equal(await createTask(firstContext, { agentId: agentBId, title: "Invalid assignment", description: "", instructions: "", priority: "normal" }), null, "cross-workspace agent assignment is denied");
  assert.equal((await listTasks(firstContext)).length, 1, "task list is scoped to its workspace");
  assert.equal((await listTasks(secondContext)).length, 0, "other workspace cannot see the task");
  assert.equal(await updateTaskStatus(firstContext, taskId!, "pending"), true);
  assert.equal(await updateTaskStatus(firstContext, taskId!, "in_progress"), true);
  assert.equal(await updateTaskStatus(secondContext, taskId!, "completed"), false, "other workspace cannot update task status");
  const detail = await getTask(firstContext, taskId!);
  assert.equal(detail?.task.status, "in_progress");
  assert.deepEqual(detail?.history.map((row: { change_type: string }) => row.change_type).reverse(), ["created", "status_changed", "status_changed"]);
  assert.equal(await getTask(secondContext, taskId!), null, "other workspace cannot read task details or history");
  assert.deepEqual(await deleteAgent(firstContext, agentId), { deleted: false, hasTasks: true }, "assigned agent cannot be deleted");
  assert.deepEqual(await deleteAgent(firstContext, "00000000-0000-4000-8000-000000000001"), { deleted: false, hasTasks: false });
  const disposableAgentId = await createAgent(firstContext, { name: "Disposable", description: "", purpose: "", instructions: "", status: "active" });
  assert.deepEqual(await deleteAgent(firstContext, disposableAgentId), { deleted: true, hasTasks: false }, "agent without tasks can be deleted");

  console.log("Stage 3 integration passed: agent CRUD/status, task create/status/history, assignment integrity, workspace isolation, and guarded deletion.");
} finally {
  if (workspaceIds.length) await db.query("DELETE FROM workspaces WHERE id = ANY($1::uuid[])", [workspaceIds]);
  if (userIds.length) await db.query("DELETE FROM users WHERE id = ANY($1::uuid[])", [userIds]);
  await db.end();
}
}

void main();
