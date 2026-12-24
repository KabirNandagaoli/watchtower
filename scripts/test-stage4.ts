import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";

async function main() {
  try {
    const envText = await readFile(new URL("../.env.local", import.meta.url), "utf8");
    for (const line of envText.split(/\r?\n/)) {
      const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
      if (match && !process.env[match[1]]) process.env[match[1]] = match[2];
    }
  } catch {}
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL must be configured before running test:stage4.");
  const { db } = await import("../lib/db");
  const { authorizeWorkspaceMember, WorkspaceAccessDenied } = await import("../lib/workspace-access");
  const { createAgent } = await import("../lib/agent-service");
  const {
    createSecurityPolicy, updateSecurityPolicy, getSecurityPolicy, listSecurityPolicies, listPolicyVersions,
    setAgentPolicyAssignment, deleteSecurityPolicy, evaluateAgentAction, listAuthorizationDecisions,
    listApprovalRequests, resolveApprovalRequest,
  } = await import("../lib/security-service");

  const suffix = Date.now();
  const emails = [`stage4-owner-${suffix}@example.test`, `stage4-member-${suffix}@example.test`, `stage4-outsider-${suffix}@example.test`];
  const userIds: string[] = [];
  const workspaceIds: string[] = [];
  try {
    const users = await db.query<{ id: string; email: string }>(
      "INSERT INTO users(name, email, password_hash, email_verified_at) VALUES ('Stage Four Owner', $1, 'test', now()), ('Stage Four Reviewer', $2, 'test', now()), ('Stage Four Outsider', $3, 'test', now()) RETURNING id, email",
      emails,
    );
    userIds.push(...users.rows.map((row) => row.id));
    const ownerId = users.rows.find((row) => row.email === emails[0])!.id;
    const reviewerId = users.rows.find((row) => row.email === emails[1])!.id;
    const outsiderId = users.rows.find((row) => row.email === emails[2])!.id;
    const workspaces = await db.query<{ id: string; name: string }>("INSERT INTO workspaces(name) VALUES ('Stage Four Workspace A'), ('Stage Four Workspace B') RETURNING id, name");
    workspaceIds.push(...workspaces.rows.map((row) => row.id));
    const workspaceA = workspaces.rows.find((row) => row.name === "Stage Four Workspace A")!.id;
    const workspaceB = workspaces.rows.find((row) => row.name === "Stage Four Workspace B")!.id;
    await db.query("INSERT INTO workspace_memberships(workspace_id, user_id, role) VALUES ($1, $2, 'owner'), ($1, $3, 'member'), ($4, $2, 'owner'), ($4, $5, 'member')", [workspaceA, ownerId, reviewerId, workspaceB, outsiderId]);
    const ownerA = await authorizeWorkspaceMember(ownerId, workspaceA);
    const reviewerA = await authorizeWorkspaceMember(reviewerId, workspaceA);
    const outsiderB = await authorizeWorkspaceMember(outsiderId, workspaceB);
    const ownerB = await authorizeWorkspaceMember(ownerId, workspaceB);

    const agentA = await createAgent(ownerA, { name: "Policy Test Agent", description: "", purpose: "", instructions: "", status: "active" });
    const agentB = await createAgent(ownerB, { name: "Private Agent", description: "", purpose: "", instructions: "", status: "active" });
    const policyId = await createSecurityPolicy(ownerA, {
      name: "Customer guardrails", description: "Stage 4 integration policy", isActive: true,
      rules: [
        { action: "customer.read", decision: "allow" },
        { action: "customer.delete", decision: "block" },
        { action: "email.send", decision: "review" },
      ],
    });
    assert.equal((await listPolicyVersions(ownerA, policyId)).length, 1, "policy begins at version one");
    assert.equal(await getSecurityPolicy(ownerB, policyId), null, "policy detail is not visible in another workspace");
    assert.equal(await setAgentPolicyAssignment(ownerA, agentA, policyId, true), true);
    assert.equal(await setAgentPolicyAssignment(ownerA, agentB, policyId, true), false, "cross-workspace assignment is denied");

    const allowed = await evaluateAgentAction(ownerA, agentA, "customer.read");
    assert.equal(allowed.decision, "ALLOW");
    assert.equal((await evaluateAgentAction(ownerA, agentA, "customer.delete")).decision, "BLOCK", "blocked rule returns BLOCK");
    assert.equal((await evaluateAgentAction(ownerA, agentA, "unknown.action")).decision, "BLOCK", "missing policy rule defaults to BLOCK");
    assert.equal((await evaluateAgentAction(ownerA, agentB, "customer.read")).reason, "agent_not_in_workspace", "agent identity is workspace-scoped");

    const dedupeRequest = randomUUID();
    const review = await evaluateAgentAction(ownerA, agentA, "email.send", dedupeRequest);
    assert.equal(review.decision, "REVIEW");
    assert.ok(review.approvalRequestId);
    const duplicateReview = await evaluateAgentAction(ownerA, agentA, "email.send", dedupeRequest);
    assert.equal(duplicateReview.id, review.id, "same request ID is idempotent");
    assert.equal((await listApprovalRequests(ownerA)).length, 1, "only one approval is created for a request");
    assert.equal(await resolveApprovalRequest(outsiderB, review.approvalRequestId!, "approved"), false, "another workspace cannot resolve this approval");
    await assert.rejects(() => resolveApprovalRequest({ ...outsiderB, workspaceId: workspaceA }, review.approvalRequestId!, "approved"), WorkspaceAccessDenied, "non-member cannot resolve workspace approvals");
    assert.equal((await listApprovalRequests(ownerA)).length, 1, "a denied approval attempt leaves the request pending");
    assert.equal(await resolveApprovalRequest(reviewerA, review.approvalRequestId!, "approved", "Reviewed by a workspace member"), true);
    assert.equal(await resolveApprovalRequest(ownerA, review.approvalRequestId!, "rejected"), false, "an approval cannot be resolved twice");
    const resolved = await listApprovalRequests(ownerA, "approved");
    assert.equal(resolved[0].resolver_name, "Stage Four Reviewer", "approval records who made the decision");
    assert.ok(resolved[0].resolved_at, "approval records when it was resolved");

    const rejectedReview = await evaluateAgentAction(ownerA, agentA, "email.send");
    assert.ok(rejectedReview.approvalRequestId);
    assert.equal(await resolveApprovalRequest(ownerA, rejectedReview.approvalRequestId!, "rejected", "Not approved"), true, "requests may be rejected");
    assert.equal((await listApprovalRequests(ownerA, "rejected")).length, 1);
    assert.equal((await listApprovalRequests(ownerB)).length, 0, "approval queue is workspace-isolated");

    const versioned = await updateSecurityPolicy(ownerA, policyId, {
      name: "Customer guardrails", description: "Updated rule set", isActive: true,
      rules: [
        { action: "customer.read", decision: "allow" },
        { action: "customer.delete", decision: "block" },
        { action: "email.send", decision: "review" },
        { action: "report.create", decision: "allow" },
      ],
    });
    assert.equal(versioned, true);
    assert.equal((await listPolicyVersions(ownerA, policyId)).length, 2, "policy edits preserve prior versions");
    assert.equal((await evaluateAgentAction(ownerA, agentA, "report.create")).decision, "ALLOW");
    assert.equal(await updateSecurityPolicy(ownerB, policyId, { name: "No", description: "", isActive: true, rules: [] }), false, "other workspace cannot edit policy");
    const inactive = await updateSecurityPolicy(ownerA, policyId, { name: "Customer guardrails", description: "Paused", isActive: false, rules: [{ action: "customer.read", decision: "allow" }] });
    assert.equal(inactive, true);
    assert.equal((await evaluateAgentAction(ownerA, agentA, "customer.read")).decision, "BLOCK", "inactive policies do not grant access");

    const deniedNonmember = await evaluateAgentAction({ userId: outsiderId, workspaceId: workspaceA, role: "member" }, agentA, "customer.read");
    assert.equal(deniedNonmember.decision, "BLOCK", "workspace non-member is denied by the authorization engine");
    assert.equal(deniedNonmember.reason, "workspace_membership_required");
    const decisions = await listAuthorizationDecisions(ownerA, 100);
    assert.ok(decisions.some((item: { decision: string; reason: string }) => item.decision === "BLOCK" && item.reason === "workspace_membership_required"), "denied membership attempt is recorded");
    const events = await db.query<{ event_type: string }>("SELECT event_type FROM workspace_events WHERE workspace_id = $1", [workspaceA]);
    assert.ok(events.rows.some((event) => event.event_type === "security.authorization_decided"), "authorization decisions use workspace event infrastructure");
    assert.ok(events.rows.some((event) => event.event_type === "security.approval.approved"));
    assert.equal((await listSecurityPolicies(ownerA)).length, 1);
    assert.equal(await deleteSecurityPolicy(ownerA, policyId), true);
    assert.equal((await listSecurityPolicies(ownerA)).length, 0);

    console.log("Stage 4 integration passed: policy versions and assignment, ALLOW/BLOCK/REVIEW, fail-closed evaluation, approval approve/reject and duplicate prevention, event logging, and workspace isolation.");
  } finally {
    if (workspaceIds.length) await db.query("DELETE FROM workspaces WHERE id = ANY($1::uuid[])", [workspaceIds]);
    if (userIds.length) await db.query("DELETE FROM users WHERE id = ANY($1::uuid[])", [userIds]);
    await db.end();
  }
}

void main();
