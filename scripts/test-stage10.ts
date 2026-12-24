import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";

async function main() {
  try {
    const envText = await readFile(new URL("../.env.local", import.meta.url), "utf8");
    for (const line of envText.split(/\r?\n/)) {
      const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
      if (match && !process.env[match[1]]) process.env[match[1]] = match[2];
    }
  } catch {}
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL must be configured before running test:stage10.");

  const { db } = await import("../lib/db");
  const { authorizeWorkspaceMember, WorkspaceAccessDenied } = await import("../lib/workspace-access");
  const { createAgent } = await import("../lib/agent-service");
  const { createTask } = await import("../lib/task-service");
  const { createSecurityPolicy, updateSecurityPolicy, setAgentPolicyAssignment, listApprovalRequests, resolveApprovalRequest } = await import("../lib/security-service");
  const { createWorkspaceTool } = await import("../lib/integrations/tool-service");
  const { cancelAutomationRun, createAutomation, createCloudDeploymentDraft, getAutomation, getWorkflow, getWorkspaceHostedPreference, listAutomations, listCloudDeployments, listWorkflows, publishWorkflow, resumeAutomationRun, saveWorkflow, setAutomationStatus, startAutomationRun, validateCloudResourceConfig, WorkflowValidationError } = await import("../lib/workflow-service");
  const { emptyWorkflowDefinition, starterWorkflowTemplates, traverseWorkflow, validateWorkflowDefinition } = await import("../lib/workflow-schema");
  const { hostedRuntimeAvailable, listRuntimeAdapters } = await import("../lib/cloud-runtime");

  const manual = emptyWorkflowDefinition();
  assert.equal(validateWorkflowDefinition(manual, false).errors.length, 0, "starter manual graph is structurally valid");
  assert.ok(validateWorkflowDefinition(manual, true).errors.length, "workflow without an agent cannot publish");
  const condition = starterWorkflowTemplates().find((template) => template.id === "condition")!.definition;
  assert.equal(validateWorkflowDefinition(condition, false).errors.length, 0, "condition template has labeled yes/no paths");
  const route = traverseWorkflow(condition, { priority: "normal", status: "pending", title: "Example" });
  assert.equal(route.ok && route.path.some((node) => node.id === "finish"), true, "condition chooses its actual no branch");
  const duplicateEdge = { ...manual, edges: [...manual.edges, { ...manual.edges[0], id: manual.edges[1].id }] };
  assert.ok(validateWorkflowDefinition(duplicateEdge).errors.some((error) => error.includes("duplicate")), "duplicate edge ids are rejected");
  assert.deepEqual(validateCloudResourceConfig({ cpuMilli: 251, memoryMb: 256, storageMb: 100, maxExecutionSeconds: 120 }).valid, true);
  assert.equal(validateCloudResourceConfig({ cpuMilli: 99999, memoryMb: 256, storageMb: 100, maxExecutionSeconds: 120 }).valid, false);
  assert.equal(hostedRuntimeAvailable(), false);
  assert.deepEqual(listRuntimeAdapters(), []);

  const suffix = Date.now();
  const emails = [`stage10-owner-${suffix}@example.test`, `stage10-outside-${suffix}@example.test`];
  const userIds: string[] = [];
  const workspaceIds: string[] = [];
  try {
    const users = await db.query<{ id: string; email: string }>("INSERT INTO users(name,email,password_hash,email_verified_at) VALUES('Stage Ten Owner',$1,'test',now()),('Stage Ten Outside',$2,'test',now()) RETURNING id,email", emails);
    userIds.push(...users.rows.map((row) => row.id));
    const ownerId = users.rows.find((row) => row.email === emails[0])!.id;
    const outsideId = users.rows.find((row) => row.email === emails[1])!.id;
    const workspaces = await db.query<{ id: string; name: string }>("INSERT INTO workspaces(name) VALUES('Stage Ten Workspace A'),('Stage Ten Workspace B') RETURNING id,name");
    workspaceIds.push(...workspaces.rows.map((row) => row.id));
    const workspaceA = workspaces.rows.find((row) => row.name === "Stage Ten Workspace A")!.id;
    const workspaceB = workspaces.rows.find((row) => row.name === "Stage Ten Workspace B")!.id;
    await db.query("INSERT INTO workspace_memberships(workspace_id,user_id,role) VALUES($1,$2,'owner'),($3,$4,'owner')", [workspaceA, ownerId, workspaceB, outsideId]);
    const contextA = await authorizeWorkspaceMember(ownerId, workspaceA);
    const contextB = await authorizeWorkspaceMember(outsideId, workspaceB);
    await assert.rejects(() => listWorkflows({ ...contextB, workspaceId: workspaceA }), WorkspaceAccessDenied, "workspace context cannot be forged across membership");

    const agentId = await createAgent(contextA, { name: "Stage Ten Agent", description: "", purpose: "Test workflow", instructions: "Complete the assigned task", status: "active" });
    const otherAgentId = await createAgent(contextB, { name: "Private Stage Ten Agent", description: "", purpose: "", instructions: "", status: "active" });
    const workflowDefinition = emptyWorkflowDefinition();
    workflowDefinition.nodes.find((node) => node.type === "agent")!.config.agentId = agentId;
    const workflowId = await saveWorkflow(contextA, { name: "Manual test path", description: "Stage 10 test", definition: workflowDefinition });
    assert.ok(workflowId);
    assert.equal((await getWorkflow(contextB, workflowId!)), null, "workflow lookup is workspace scoped");
    assert.equal((await listWorkflows(contextA)).length, 1);
    assert.equal((await listWorkflows(contextB)).length, 0);
    assert.equal(await publishWorkflow(contextB, workflowId!), false, "other workspace cannot publish workflow");
    assert.equal(await publishWorkflow(contextA, workflowId!), true, "valid workspace workflow publishes");
    const automationId = await createAutomation(contextA, workflowId!, "Manual run test");
    assert.equal((await listAutomations(contextA)).length, 1);
    assert.equal((await listAutomations(contextB)).length, 0);
    assert.equal(await setAutomationStatus(contextB, automationId, "paused"), false, "automation status cannot be changed across workspaces");

    const taskId = await createTask(contextA, { agentId, title: "Run through workflow", description: "", instructions: "", priority: "normal" });
    assert.ok(taskId);
    let runnerCalls = 0;
    const testRunner = async (ctx: typeof contextA, requestedAgent: string, requestedTask: string) => {
      runnerCalls += 1;
      const inserted = await db.query<{ id: string }>("INSERT INTO agent_executions(workspace_id,agent_id,task_id,started_by,status,provider,model,result,finished_at) VALUES($1,$2,$3,$4,'succeeded','test-provider','test-model','Stage 10 test result',now()) RETURNING id", [ctx.workspaceId, requestedAgent, requestedTask, ctx.userId]);
      return { ok: true, executionId: inserted.rows[0].id };
    };
    const key = randomUUID();
    const started = await startAutomationRun(contextA, automationId, taskId!, key, testRunner);
    assert.equal(started.status, "succeeded", "manual automation uses its execution runner and stores outcome");
    assert.equal(runnerCalls, 1);
    const duplicate = await startAutomationRun(contextA, automationId, taskId!, key, testRunner);
    assert.equal(duplicate.runId, started.runId, "duplicate idempotency key returns existing run");
    assert.equal(runnerCalls, 1, "duplicate run does not execute twice");
    assert.equal(await startAutomationRun(contextB, automationId, taskId!, randomUUID(), testRunner).then((result) => result.ok), false, "cross-workspace run is denied");
    const detail = await getAutomation(contextA, automationId);
    assert.equal(detail?.runs[0].status, "succeeded");
    assert.equal((await getAutomation(contextB, automationId)), null);
    const runEvent = await db.query("SELECT id FROM workspace_events WHERE workspace_id=$1 AND entity_type='automation_run' AND entity_id=$2 AND event_type='automation.run.succeeded'", [workspaceA, started.runId]);
    assert.equal(runEvent.rowCount, 1, "automation outcome is recorded in workspace activity");

    const policyId = await createSecurityPolicy(contextA, { name: "Workflow review", description: "", isActive: true, rules: [{ action: "automation.approve", decision: "review" }] });
    assert.equal(await setAgentPolicyAssignment(contextA, agentId, policyId, true), true);
    const approvalDefinition = starterWorkflowTemplates().find((template) => template.id === "approval")!.definition;
    approvalDefinition.nodes.find((node) => node.type === "agent")!.config.agentId = agentId;
    const approvalWorkflowId = await saveWorkflow(contextA, { name: "Approval workflow", description: "", definition: approvalDefinition });
    assert.ok(approvalWorkflowId);
    assert.equal(await publishWorkflow(contextA, approvalWorkflowId!), true);
    const approvalAutomationId = await createAutomation(contextA, approvalWorkflowId!, "Approval test");
    const approvalTaskId = await createTask(contextA, { agentId, title: "Wait for approval", description: "", instructions: "", priority: "normal" });
    const held = await startAutomationRun(contextA, approvalAutomationId, approvalTaskId!, randomUUID(), testRunner);
    assert.equal(held.status, "awaiting_approval", "REVIEW pauses workflow before agent execution");
    assert.equal(held.approvalRequestId ? true : false, true);
    assert.equal(runnerCalls, 1, "review step does not start agent execution before approval");
    assert.equal(await resolveApprovalRequest(contextB, held.approvalRequestId!, "approved"), false, "other workspace cannot approve a workflow run");
    assert.equal(await resolveApprovalRequest(contextA, held.approvalRequestId!, "approved"), true);
    assert.equal(await resolveApprovalRequest(contextA, held.approvalRequestId!, "rejected"), false, "approval is single use");
    const resumed = await resumeAutomationRun(contextA, held.runId!, testRunner);
    assert.equal(resumed.ok, true);
    assert.equal(runnerCalls, 2, "agent execution begins only after approval");
    assert.equal((await getAutomation(contextA, approvalAutomationId))?.runs[0].status, "succeeded");
    assert.equal((await listApprovalRequests(contextA, "approved")).length, 1);

    const staleApprovalTask = await createTask(contextA, { agentId, title: "Recheck changed policy", description: "", instructions: "", priority: "normal" });
    const staleApproval = await startAutomationRun(contextA, approvalAutomationId, staleApprovalTask!, randomUUID(), testRunner);
    assert.equal(staleApproval.status, "awaiting_approval");
    assert.equal(await resolveApprovalRequest(contextA, staleApproval.approvalRequestId!, "approved"), true);
    assert.equal(await updateSecurityPolicy(contextA, policyId, { name: "Workflow review", description: "", isActive: true, rules: [{ action: "automation.approve", decision: "block" }] }), true);
    const staleResume = await resumeAutomationRun(contextA, staleApproval.runId!, testRunner);
    assert.equal(staleResume.ok, false, "a policy change to BLOCK prevents execution after approval");
    assert.equal((await getAutomation(contextA, approvalAutomationId))?.runs[0].status, "failed");
    assert.equal(runnerCalls, 2, "changed policy is checked before calling the agent execution service");
    assert.equal(await updateSecurityPolicy(contextA, policyId, { name: "Workflow review", description: "", isActive: true, rules: [{ action: "automation.approve", decision: "review" }] }), true);

    const cancelTask = await createTask(contextA, { agentId, title: "Cancel held workflow", description: "", instructions: "", priority: "normal" });
    const cancelledReview = await startAutomationRun(contextA, approvalAutomationId, cancelTask!, randomUUID(), testRunner);
    assert.equal(cancelledReview.status, "awaiting_approval");
    assert.equal(await cancelAutomationRun(contextA, cancelledReview.runId!), true, "workspace member can cancel a held run");
    assert.equal(await cancelAutomationRun(contextA, cancelledReview.runId!), false, "finished cancellation cannot be duplicated");
    assert.equal((await getAutomation(contextA, approvalAutomationId))?.runs[0].status, "cancelled");

    const failedTask = await createTask(contextA, { agentId, title: "Fail workflow safely", description: "", instructions: "", priority: "normal" });
    const failingRunner = async () => { throw new Error("private provider detail"); };
    const failedRun = await startAutomationRun(contextA, automationId, failedTask!, randomUUID(), failingRunner);
    assert.equal(failedRun.status, "failed", "execution exceptions become a recorded failed run");
    assert.doesNotMatch((await getAutomation(contextA, automationId))?.runs[0].error ?? "", /private provider detail/, "provider exceptions are not copied into workflow error details");

    const toolId = await createWorkspaceTool(contextA, { name: "Registered but inactive", description: "Test safe adapter gate", adapterId: "custom", configuration: {} });
    const toolDefinition = { version: 1 as const, nodes: [{ id: "trigger", type: "trigger" as const, title: "Manual trigger", x: 20, y: 20, config: { trigger: "manual" } }, { id: "tool", type: "tool" as const, title: "Registered tool", x: 200, y: 20, config: { toolId, action: "tool.invoke" } }, { id: "agent", type: "agent" as const, title: "Agent", x: 400, y: 20, config: { agentId } }, { id: "end", type: "end" as const, title: "Finish", x: 600, y: 20, config: {} }], edges: [{ id: "a", from: "trigger", to: "tool" }, { id: "b", from: "tool", to: "agent" }, { id: "c", from: "agent", to: "end" }] };
    const toolWorkflow = await saveWorkflow(contextA, { name: "Tool reference", description: "", definition: toolDefinition });
    assert.equal(await publishWorkflow(contextA, toolWorkflow!), true, "registered workspace tool may be referenced in a visual workflow");
    await assert.rejects(() => createAutomation(contextA, toolWorkflow!, "Unsafe tool run"), WorkflowValidationError, "external tool does not run without a safe executable adapter");
    assert.equal((await listAutomations(contextA)).length, 2, "no automation was created for unsupported tool execution");
    assert.equal(await getWorkflow(contextB, toolWorkflow!), null, "tool workflow remains private to its workspace");

    const deploymentId = await createCloudDeploymentDraft(contextA, { name: "Future runtime draft", workflowId, resources: { cpuMilli: 250, memoryMb: 256, storageMb: 100, maxExecutionSeconds: 120 } });
    assert.equal((await listCloudDeployments(contextA)).length, 1);
    assert.equal((await listCloudDeployments(contextB)).length, 0, "deployment record is workspace scoped");
    assert.equal((await listCloudDeployments(contextA))[0].state, "draft", "configuration is never marked as deployed");
    const preference = await getWorkspaceHostedPreference(contextA);
    assert.equal(preference.effective, false);
    assert.equal(preference.requested, false);
    await assert.rejects(() => createCloudDeploymentDraft(contextB, { name: "Cross workspace", workflowId, resources: { cpuMilli: 250, memoryMb: 256, storageMb: 100, maxExecutionSeconds: 120 } }), /workspace|published/i);
    await assert.rejects(() => createCloudDeploymentDraft(contextA, { name: "Out of bounds", workflowId, resources: { cpuMilli: 2500, memoryMb: 256, storageMb: 100, maxExecutionSeconds: 120 } }), WorkflowValidationError);
    assert.ok(deploymentId);
    assert.equal(otherAgentId.length > 0, true);

    console.log("Stage 10 integration passed: workflow validation and CRUD, publication, manual automation, idempotency, policy approval, execution routing, tool fail-closed behavior, deployment drafts, runtime disabled state, activity events, and tenant isolation.");
  } finally {
    if (workspaceIds.length) await db.query("DELETE FROM workspaces WHERE id = ANY($1::uuid[])", [workspaceIds]);
    if (userIds.length) await db.query("DELETE FROM users WHERE id = ANY($1::uuid[])", [userIds]);
    await db.end();
  }
}

void main();
