import { workspaceScopedService } from "@/lib/db-scope";
import "server-only";
import { randomUUID } from "node:crypto";
import { db } from "@/lib/db";
import { authorizeWorkspaceMember, WorkspaceAccessDenied, type WorkspaceContext } from "@/lib/workspace-access";
import { writeWorkspaceEvent } from "@/lib/workspace-records";

export type SecurityDecision = "ALLOW" | "BLOCK" | "REVIEW";
export type RuleDecision = "allow" | "block" | "review";
export type PolicyRule = { action: string; decision: RuleDecision };
export type PolicyDraft = { name: string; description: string; isActive: boolean; rules: PolicyRule[] };
export type SecurityPolicy = PolicyDraft & { id: string; workspace_id: string; version: number; created_at: Date; updated_at: Date; assigned_count?: number; assigned_agents?: { id: string; name: string }[] };

const actionPattern = /^[a-z][a-z0-9_.:-]{0,119}$/;
const isUuid = (value: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);

function validateDraft(draft: PolicyDraft) {
  const name = draft.name.trim();
  if (!name || name.length > 100 || draft.description.length > 2000 || !Array.isArray(draft.rules) || draft.rules.length > 300) throw new Error("Invalid security policy.");
  const rules = draft.rules.map(({ action, decision }) => ({ action: action.trim().toLowerCase(), decision }));
  if (rules.some((rule) => !actionPattern.test(rule.action) || !["allow", "block", "review"].includes(rule.decision))) throw new Error("Invalid security policy rule.");
  if (new Set(rules.map((rule) => rule.action)).size !== rules.length) throw new Error("Each action can have only one decision in a policy.");
  return { ...draft, name, rules };
}

async function listSecurityPoliciesImpl(context: WorkspaceContext): Promise<SecurityPolicy[]> {
  await authorizeWorkspaceMember(context.userId, context.workspaceId);
  const result = await db.query<SecurityPolicy>(
    `SELECT p.id, p.workspace_id, v.name, v.description, v.is_active AS "isActive", v.rules,
            p.current_version AS version, p.created_at, p.updated_at,
            (SELECT count(*)::int FROM policy_agent_assignments a WHERE a.workspace_id = p.workspace_id AND a.policy_id = p.id) AS assigned_count
     FROM security_policies p
     JOIN security_policy_versions v ON v.workspace_id = p.workspace_id AND v.policy_id = p.id AND v.version = p.current_version
     WHERE p.workspace_id = $1 ORDER BY p.updated_at DESC`,
    [context.workspaceId],
  );
  return result.rows;
}

async function getSecurityPolicyImpl(context: WorkspaceContext, policyId: string) {
  await authorizeWorkspaceMember(context.userId, context.workspaceId);
  const result = await db.query<SecurityPolicy>(
    `SELECT p.id, p.workspace_id, v.name, v.description, v.is_active AS "isActive", v.rules,
            p.current_version AS version, p.created_at, p.updated_at
     FROM security_policies p JOIN security_policy_versions v
       ON v.workspace_id = p.workspace_id AND v.policy_id = p.id AND v.version = p.current_version
     WHERE p.workspace_id = $1 AND p.id = $2`,
    [context.workspaceId, policyId],
  );
  const policy = result.rows[0];
  if (!policy) return null;
  const assigned = await db.query<{ id: string; name: string }>(
    `SELECT a.id, a.name FROM policy_agent_assignments x JOIN agents a
       ON a.workspace_id = x.workspace_id AND a.id = x.agent_id
     WHERE x.workspace_id = $1 AND x.policy_id = $2 ORDER BY a.name`,
    [context.workspaceId, policyId],
  );
  return { ...policy, assigned_agents: assigned.rows };
}

async function listPolicyVersionsImpl(context: WorkspaceContext, policyId: string) {
  await authorizeWorkspaceMember(context.userId, context.workspaceId);
  const result = await db.query(
    `SELECT v.version, v.name, v.description, v.is_active AS "isActive", v.rules, v.created_at, u.name AS actor_name
     FROM security_policy_versions v LEFT JOIN users u ON u.id = v.created_by
     WHERE v.workspace_id = $1 AND v.policy_id = $2 ORDER BY v.version DESC`,
    [context.workspaceId, policyId],
  );
  return result.rows;
}

async function createSecurityPolicyImpl(context: WorkspaceContext, input: PolicyDraft) {
  await authorizeWorkspaceMember(context.userId, context.workspaceId);
  const draft = validateDraft(input);
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const policy = await client.query<{ id: string }>("INSERT INTO security_policies(workspace_id) VALUES ($1) RETURNING id", [context.workspaceId]);
    const policyId = policy.rows[0].id;
    await client.query(
      `INSERT INTO security_policy_versions(workspace_id, policy_id, version, name, description, is_active, rules, created_by)
       VALUES ($1, $2, 1, $3, $4, $5, $6::jsonb, $7)`,
      [context.workspaceId, policyId, draft.name, draft.description, draft.isActive, JSON.stringify(draft.rules), context.userId],
    );
    await writeWorkspaceEvent(client, context, { eventType: "security.policy.created", entityType: "security_policy", entityId: policyId, payload: { version: 1, name: draft.name } });
    await client.query("COMMIT");
    return policyId;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function updateSecurityPolicyImpl(context: WorkspaceContext, policyId: string, input: PolicyDraft) {
  await authorizeWorkspaceMember(context.userId, context.workspaceId);
  const draft = validateDraft(input);
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const current = await client.query<{ current_version: number }>(
      "SELECT current_version FROM security_policies WHERE workspace_id = $1 AND id = $2 FOR UPDATE",
      [context.workspaceId, policyId],
    );
    if (!current.rows[0]) { await client.query("ROLLBACK"); return false; }
    const version = current.rows[0].current_version + 1;
    await client.query(
      `INSERT INTO security_policy_versions(workspace_id, policy_id, version, name, description, is_active, rules, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8)`,
      [context.workspaceId, policyId, version, draft.name, draft.description, draft.isActive, JSON.stringify(draft.rules), context.userId],
    );
    await client.query("UPDATE security_policies SET current_version = $3, updated_at = now() WHERE workspace_id = $1 AND id = $2", [context.workspaceId, policyId, version]);
    await writeWorkspaceEvent(client, context, { eventType: "security.policy.updated", entityType: "security_policy", entityId: policyId, payload: { version, name: draft.name, isActive: draft.isActive } });
    await client.query("COMMIT");
    return true;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function deleteSecurityPolicyImpl(context: WorkspaceContext, policyId: string) {
  await authorizeWorkspaceMember(context.userId, context.workspaceId);
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const policy = await client.query<{ name: string }>(
      `SELECT v.name FROM security_policies p JOIN security_policy_versions v
       ON v.workspace_id = p.workspace_id AND v.policy_id = p.id AND v.version = p.current_version
       WHERE p.workspace_id = $1 AND p.id = $2 FOR UPDATE OF p`,
      [context.workspaceId, policyId],
    );
    if (!policy.rows[0]) { await client.query("ROLLBACK"); return false; }
    await writeWorkspaceEvent(client, context, { eventType: "security.policy.deleted", entityType: "security_policy", entityId: policyId, payload: { name: policy.rows[0].name } });
    await client.query("DELETE FROM security_policies WHERE workspace_id = $1 AND id = $2", [context.workspaceId, policyId]);
    await client.query("COMMIT");
    return true;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function setAgentPolicyAssignmentImpl(context: WorkspaceContext, agentId: string, policyId: string, assigned: boolean) {
  await authorizeWorkspaceMember(context.userId, context.workspaceId);
  if (!isUuid(agentId) || !isUuid(policyId)) return false;
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const agent = await client.query("SELECT 1 FROM agents WHERE workspace_id = $1 AND id = $2", [context.workspaceId, agentId]);
    const policy = await client.query("SELECT 1 FROM security_policies WHERE workspace_id = $1 AND id = $2", [context.workspaceId, policyId]);
    if (!agent.rowCount || !policy.rowCount) { await client.query("ROLLBACK"); return false; }
    if (assigned) {
      await client.query(
        "INSERT INTO policy_agent_assignments(workspace_id, agent_id, policy_id, assigned_by) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING",
        [context.workspaceId, agentId, policyId, context.userId],
      );
    } else {
      await client.query("DELETE FROM policy_agent_assignments WHERE workspace_id = $1 AND agent_id = $2 AND policy_id = $3", [context.workspaceId, agentId, policyId]);
    }
    await writeWorkspaceEvent(client, context, { eventType: assigned ? "security.policy.assigned" : "security.policy.unassigned", entityType: "security_policy", entityId: policyId, payload: { agentId } });
    await client.query("COMMIT");
    return true;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function evaluateAgentActionImpl(context: WorkspaceContext, agentId: string, requestedAction: string, requestId?: string, options: { createApproval?: boolean } = {}) {
  const requestUuid = requestId && isUuid(requestId) ? requestId : randomUUID();
  try {
    await authorizeWorkspaceMember(context.userId, context.workspaceId);
  } catch (error) {
    if (error instanceof WorkspaceAccessDenied) {
      const action = actionPattern.test(requestedAction.trim().toLowerCase()) ? requestedAction.trim().toLowerCase() : "invalid_action";
      const client = await db.connect();
      try {
        await client.query("BEGIN");
        const target = await client.query(
          "SELECT 1 FROM workspaces WHERE id = $1", [context.workspaceId],
        );
        const actor = await client.query("SELECT 1 FROM users WHERE id = $1", [context.userId]);
        let id: string | null = null;
        if (target.rowCount && actor.rowCount) {
          const logged = await client.query<{ id: string }>(
            `INSERT INTO authorization_decisions(workspace_id, requested_agent_id, actor_user_id, request_id, action, decision, reason)
             VALUES ($1, $2, $3, $4, $5, 'BLOCK', 'workspace_membership_required')
             ON CONFLICT (workspace_id, request_id) WHERE request_id IS NOT NULL DO NOTHING RETURNING id`,
            [context.workspaceId, agentId.slice(0, 120) || "(missing)", context.userId, requestUuid, action],
          );
          if (logged.rows[0]) {
            id = logged.rows[0].id;
            await writeWorkspaceEvent(client, context, { eventType: "security.authorization_decided", entityType: "authorization_decision", entityId: id, payload: { agentId: agentId.slice(0, 120), action, decision: "BLOCK", reason: "workspace_membership_required" }, requestId: requestUuid });
          } else {
            const existing = await client.query<{ id: string }>("SELECT id FROM authorization_decisions WHERE workspace_id = $1 AND request_id = $2", [context.workspaceId, requestUuid]);
            id = existing.rows[0]?.id ?? null;
          }
        }
        await client.query("COMMIT");
        return { decision: "BLOCK" as const, reason: "workspace_membership_required", id, approvalRequestId: null };
      } catch (logError) {
        await client.query("ROLLBACK");
        throw logError;
      } finally {
        client.release();
      }
    }
    throw error;
  }
  const normalizedAction = requestedAction.trim().toLowerCase();
  const actionIsValid = actionPattern.test(normalizedAction);
  let decision: SecurityDecision = "BLOCK";
  let reason = "policy_missing_or_ambiguous";
  let policyVersions: { policyId: string; version: number; decision: RuleDecision | "missing" | "ambiguous" }[] = [];
  let canonicalAgentId: string | null = null;

  if (!actionIsValid) {
    reason = "invalid_action";
  } else if (!isUuid(agentId)) {
    reason = "agent_identity_invalid";
  } else {
    const agent = await db.query<{ id: string; status: string }>(
      "SELECT id, status FROM agents WHERE workspace_id = $1 AND id = $2",
      [context.workspaceId, agentId],
    );
    if (!agent.rows[0]) {
      reason = "agent_not_in_workspace";
    } else {
      canonicalAgentId = agentId;
      if (agent.rows[0].status !== "active") {
        reason = "agent_not_active";
      } else {
        const assigned = await db.query<{ policy_id: string; version: number; is_active: boolean; rules: unknown }>(
          `SELECT p.id AS policy_id, p.current_version AS version, v.is_active, v.rules
           FROM policy_agent_assignments x JOIN security_policies p
             ON p.workspace_id = x.workspace_id AND p.id = x.policy_id
           JOIN security_policy_versions v
             ON v.workspace_id = p.workspace_id AND v.policy_id = p.id AND v.version = p.current_version
           WHERE x.workspace_id = $1 AND x.agent_id = $2 ORDER BY p.id`,
          [context.workspaceId, agentId],
        );
        const activePolicies = assigned.rows.filter((row) => row.is_active);
        if (activePolicies.length) {
          policyVersions = activePolicies.map((policy) => {
            if (!Array.isArray(policy.rules)) return { policyId: policy.policy_id, version: policy.version, decision: "ambiguous" as const };
            const matches = (policy.rules as PolicyRule[]).filter((rule) => typeof rule?.action === "string" && rule.action.toLowerCase() === normalizedAction);
            if (matches.length !== 1 || !["allow", "block", "review"].includes(matches[0]?.decision)) return { policyId: policy.policy_id, version: policy.version, decision: matches.length ? "ambiguous" as const : "missing" as const };
            return { policyId: policy.policy_id, version: policy.version, decision: matches[0].decision };
          });
          if (policyVersions.some((item) => item.decision === "block")) { decision = "BLOCK"; reason = "policy_blocked_action"; }
          else if (policyVersions.some((item) => item.decision === "missing" || item.decision === "ambiguous")) { decision = "BLOCK"; reason = "policy_missing_or_ambiguous"; }
          else if (policyVersions.some((item) => item.decision === "review")) { decision = "REVIEW"; reason = "approval_required"; }
          else { decision = "ALLOW"; reason = "all_assigned_policies_allow"; }
        }
      }
    }
  }

  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const logged = await client.query<{ id: string }>(
      `INSERT INTO authorization_decisions(workspace_id, agent_id, requested_agent_id, actor_user_id, request_id, action, decision, reason, policy_versions)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb)
       ON CONFLICT (workspace_id, request_id) WHERE request_id IS NOT NULL DO NOTHING RETURNING id`,
      [context.workspaceId, canonicalAgentId, agentId.slice(0, 120) || "(missing)", context.userId, requestUuid, actionIsValid ? normalizedAction : "invalid_action", decision, reason, JSON.stringify(policyVersions)],
    );
    if (!logged.rows[0]) {
      const existing = await client.query<{ id: string; decision: SecurityDecision; reason: string }>(
        "SELECT id, decision, reason FROM authorization_decisions WHERE workspace_id = $1 AND request_id = $2",
        [context.workspaceId, requestUuid],
      );
      const approval = await client.query<{ id: string }>("SELECT id FROM approval_requests WHERE workspace_id = $1 AND decision_id = $2", [context.workspaceId, existing.rows[0].id]);
      await client.query("COMMIT");
      return { id: existing.rows[0].id, decision: existing.rows[0].decision, reason: existing.rows[0].reason, approvalRequestId: approval.rows[0]?.id ?? null };
    }
    const decisionId = logged.rows[0].id;
    let approvalRequestId: string | null = null;
    if (decision === "REVIEW" && options.createApproval !== false) {
      const approval = await client.query<{ id: string }>(
        "INSERT INTO approval_requests(workspace_id, decision_id, requested_by) VALUES ($1, $2, $3) RETURNING id",
        [context.workspaceId, decisionId, context.userId],
      );
      approvalRequestId = approval.rows[0].id;
    }
    await writeWorkspaceEvent(client, context, { eventType: "security.authorization_decided", entityType: "authorization_decision", entityId: decisionId, payload: { agentId: canonicalAgentId ?? agentId, action: actionIsValid ? normalizedAction : "invalid_action", decision, reason, policyVersions }, requestId: requestUuid });
    await client.query("COMMIT");
    return { id: decisionId, decision, reason, approvalRequestId };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function listAuthorizationDecisionsImpl(context: WorkspaceContext, limit = 50) {
  await authorizeWorkspaceMember(context.userId, context.workspaceId);
  const result = await db.query(
    `SELECT d.id, d.requested_agent_id, d.action, d.decision, d.reason, d.policy_versions, d.created_at,
            a.name AS agent_name, u.name AS actor_name
     FROM authorization_decisions d LEFT JOIN agents a ON a.workspace_id = d.workspace_id AND a.id = d.agent_id
     LEFT JOIN users u ON u.id = d.actor_user_id
     WHERE d.workspace_id = $1 ORDER BY d.created_at DESC, d.id DESC LIMIT $2`,
    [context.workspaceId, Math.max(1, Math.min(limit, 100))],
  );
  return result.rows;
}

async function listApprovalRequestsImpl(context: WorkspaceContext, status: "pending" | "approved" | "rejected" = "pending") {
  await authorizeWorkspaceMember(context.userId, context.workspaceId);
  const result = await db.query(
    `SELECT r.id, r.status, r.comment, r.created_at, r.resolved_at,
            d.action, d.reason, d.decision, d.requested_agent_id, a.name AS agent_name,
            requester.name AS requester_name, resolver.name AS resolver_name,
            x.tool_name AS execution_tool, x.arguments AS execution_arguments, x.execution_id,
            g.tool_name AS external_tool, g.action_arguments AS external_arguments, g.target AS external_target,
            r.expires_at, r.required_approver_id, approver.name AS required_approver_name
     FROM approval_requests r JOIN authorization_decisions d
       ON d.workspace_id = r.workspace_id AND d.id = r.decision_id
     LEFT JOIN execution_actions x ON x.workspace_id = r.workspace_id AND x.approval_request_id = r.id
     LEFT JOIN agent_gateway_requests g ON g.workspace_id = d.workspace_id AND g.decision_id = d.id
     LEFT JOIN agents a ON a.workspace_id = d.workspace_id AND a.id = d.agent_id
     LEFT JOIN users requester ON requester.id = r.requested_by
     LEFT JOIN users resolver ON resolver.id = r.resolved_by
     LEFT JOIN users approver ON approver.id = r.required_approver_id
     WHERE r.workspace_id = $1 AND r.status = $2 ORDER BY r.created_at DESC, r.id DESC`,
    [context.workspaceId, status],
  );
  return result.rows;
}

async function resolveApprovalRequestImpl(context: WorkspaceContext, approvalId: string, outcome: "approved" | "rejected", comment = "") {
  await authorizeWorkspaceMember(context.userId, context.workspaceId);
  if (!isUuid(approvalId) || !["approved", "rejected"].includes(outcome) || comment.length > 1000) return false;
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const resolved = await client.query<{ id: string; decision_id: string }>(
      `UPDATE approval_requests SET status = $3, resolved_by = $4, resolved_at = now(), comment = $5
       WHERE workspace_id = $1 AND id = $2 AND status = 'pending'
         AND (required_approver_id IS NULL OR required_approver_id = $4)
       RETURNING id, decision_id`,
      [context.workspaceId, approvalId, outcome, context.userId, comment.trim() || null],
    );
    if (!resolved.rows[0]) { await client.query("ROLLBACK"); return false; }
    await writeWorkspaceEvent(client, context, { eventType: `security.approval.${outcome}`, entityType: "approval_request", entityId: approvalId, payload: { decisionId: resolved.rows[0].decision_id, outcome, comment: comment.trim() } });
    if (outcome === "rejected") {
      const action = await client.query<{ execution_id: string }>(
        `UPDATE execution_actions SET status = 'rejected', updated_at = now()
         WHERE workspace_id = $1 AND approval_request_id = $2 AND status = 'awaiting_approval'
         RETURNING execution_id`, [context.workspaceId, approvalId]);
      for (const { execution_id: executionId } of action.rows) {
        const execution = await client.query<{ task_id: string; task_status: string; task_title: string }>(
          `UPDATE agent_executions e SET status = 'failed', error = 'Approval rejected', finished_at = now()
           FROM tasks t WHERE e.workspace_id = $1 AND e.id = $2 AND e.status = 'awaiting_approval'
             AND t.workspace_id = e.workspace_id AND t.id = e.task_id RETURNING e.task_id, t.status AS task_status, t.title AS task_title`,
          [context.workspaceId, executionId]);
        if (execution.rows[0]) {
          await client.query("UPDATE tasks SET status = 'failed', updated_at = now() WHERE workspace_id = $1 AND id = $2", [context.workspaceId, execution.rows[0].task_id]);
          await writeWorkspaceEvent(client, context, { eventType: "execution.failed", entityType: "agent_execution", entityId: executionId, payload: { reason: "approval_rejected" } });
          await writeWorkspaceEvent(client, context, { eventType: "task.status_changed", entityType: "task", entityId: execution.rows[0].task_id, payload: { fromStatus: execution.rows[0].task_status, toStatus: "failed", title: execution.rows[0].task_title } });
          const linked = await client.query<{ id: string }>("UPDATE automation_runs SET status='failed',error='Approval rejected',finished_at=now() WHERE workspace_id=$1 AND execution_id=$2 AND status IN ('running','awaiting_approval') RETURNING id", [context.workspaceId, executionId]);
          for (const run of linked.rows) await writeWorkspaceEvent(client, context, { eventType: "automation.run.failed", entityType: "automation_run", entityId: run.id, payload: { reason: "approval_rejected", executionId } });
        }
      }
      const workflowRuns = await client.query<{ id: string }>("UPDATE automation_runs SET status='failed',error='Workflow approval rejected',finished_at=now() WHERE workspace_id=$1 AND approval_request_id=$2 AND execution_id IS NULL AND status='awaiting_approval' RETURNING id", [context.workspaceId, approvalId]);
      for (const run of workflowRuns.rows) await writeWorkspaceEvent(client, context, { eventType: "automation.run.failed", entityType: "automation_run", entityId: run.id, payload: { reason: "workflow_approval_rejected", approvalRequestId: approvalId } });
    }
    await client.query("COMMIT");
    return true;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function getSecuritySummaryImpl(context: WorkspaceContext) {
  await authorizeWorkspaceMember(context.userId, context.workspaceId);
  const [policies, pending, decisions] = await Promise.all([
    db.query<{ count: number }>("SELECT count(*)::int AS count FROM security_policies WHERE workspace_id = $1", [context.workspaceId]),
    db.query<{ count: number }>("SELECT count(*)::int AS count FROM approval_requests WHERE workspace_id = $1 AND status = 'pending'", [context.workspaceId]),
    db.query<{ count: number; allowed: number; blocked: number; review: number }>(
      `SELECT count(*)::int AS count, count(*) FILTER (WHERE decision = 'ALLOW')::int AS allowed,
              count(*) FILTER (WHERE decision = 'BLOCK')::int AS blocked,
              count(*) FILTER (WHERE decision = 'REVIEW')::int AS review
       FROM authorization_decisions WHERE workspace_id = $1`, [context.workspaceId]),
  ]);
  return { policies: policies.rows[0].count, pendingApprovals: pending.rows[0].count, ...decisions.rows[0] };
}

export const listSecurityPolicies = workspaceScopedService(listSecurityPoliciesImpl);
export const getSecurityPolicy = workspaceScopedService(getSecurityPolicyImpl);
export const listPolicyVersions = workspaceScopedService(listPolicyVersionsImpl);
export const createSecurityPolicy = workspaceScopedService(createSecurityPolicyImpl);
export const updateSecurityPolicy = workspaceScopedService(updateSecurityPolicyImpl);
export const deleteSecurityPolicy = workspaceScopedService(deleteSecurityPolicyImpl);
export const setAgentPolicyAssignment = workspaceScopedService(setAgentPolicyAssignmentImpl);
export const evaluateAgentAction = workspaceScopedService(evaluateAgentActionImpl);
export const listAuthorizationDecisions = workspaceScopedService(listAuthorizationDecisionsImpl);
export const listApprovalRequests = workspaceScopedService(listApprovalRequestsImpl);
export const resolveApprovalRequest = workspaceScopedService(resolveApprovalRequestImpl);
export const getSecuritySummary = workspaceScopedService(getSecuritySummaryImpl);
