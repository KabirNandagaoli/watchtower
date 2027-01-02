import { workspaceScopedService } from "@/lib/db-scope";
import "server-only";
import { createOpaqueToken, hashToken } from "@/lib/security";
import { db } from "@/lib/db";
import { authorizeWorkspaceMember, type WorkspaceContext } from "@/lib/workspace-access";
import { withDatabaseScope, withWorkspaceDatabaseScope } from "@/lib/db-scope";
import { evaluateAgentAction } from "@/lib/security-service";
import { recordGodDecision } from "@/lib/god-service";
import { randomUUID } from "node:crypto";
import { ACTION_APPROVAL_TTL_MS, ACTION_FINGERPRINT_VERSION, actionFingerprintMatches, fingerprintAction } from "@/lib/action-fingerprint";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const actionPattern = /^[a-z][a-z0-9_.:-]{0,119}$/;

async function createExternalAgentCredentialImpl(context: WorkspaceContext, agentId: string, label: string) {
  await authorizeWorkspaceMember(context.userId, context.workspaceId);
  if (context.role !== "owner") throw new Error("Only workspace owners may issue external agent credentials.");
  const cleanLabel = label.trim();
  if (!uuid.test(agentId) || !cleanLabel || cleanLabel.length > 100) throw new Error("Credential details are invalid.");
  const agent = await db.query("SELECT 1 FROM agents WHERE workspace_id=$1 AND id=$2 AND status='active'", [context.workspaceId, agentId]);
  if (!agent.rowCount) throw new Error("An active agent in this workspace is required.");
  const token = `wta_${createOpaqueToken()}`;
  const saved = await db.query<{ id: string }>("INSERT INTO external_agent_credentials(workspace_id,agent_id,label,token_hash,created_by) VALUES($1,$2,$3,$4,$5) RETURNING id", [context.workspaceId, agentId, cleanLabel, hashToken(token), context.userId]);
  await db.query("INSERT INTO workspace_events(workspace_id,actor_user_id,event_type,entity_type,entity_id,payload) VALUES($1,$2,'agent.credential.created','external_agent_credential',$3,$4::jsonb)", [context.workspaceId, context.userId, saved.rows[0].id, JSON.stringify({ agentId, label: cleanLabel })]);
  return { id: saved.rows[0].id, token };
}

async function listExternalAgentCredentialsImpl(context: WorkspaceContext, agentId: string) {
  await authorizeWorkspaceMember(context.userId, context.workspaceId);
  const result = await db.query("SELECT id,label,last_used_at,revoked_at,created_at FROM external_agent_credentials WHERE workspace_id=$1 AND agent_id=$2 ORDER BY created_at DESC", [context.workspaceId, agentId]);
  return result.rows;
}

async function revokeExternalAgentCredentialImpl(context: WorkspaceContext, credentialId: string) {
  await authorizeWorkspaceMember(context.userId, context.workspaceId);
  if (context.role !== "owner") throw new Error("Only workspace owners may revoke external agent credentials.");
  const result = await db.query("UPDATE external_agent_credentials SET revoked_at=COALESCE(revoked_at,now()) WHERE workspace_id=$1 AND id=$2 RETURNING agent_id,label", [context.workspaceId, credentialId]);
  if (!result.rows[0]) return false;
  await db.query("INSERT INTO workspace_events(workspace_id,actor_user_id,event_type,entity_type,entity_id,payload) VALUES($1,$2,'agent.credential.revoked','external_agent_credential',$3,$4::jsonb)", [context.workspaceId, context.userId, credentialId, JSON.stringify({ agentId: result.rows[0].agent_id, label: result.rows[0].label })]);
  return true;
}

export type ExternalAgentActionInput = {
  requestId: string;
  action: string;
  toolName: string;
  arguments: Record<string, unknown>;
  target: string;
};

function validActionInput(input: ExternalAgentActionInput) {
  return uuid.test(input.requestId) &&
    actionPattern.test(input.action) &&
    actionPattern.test(input.toolName) && input.action.trim().toLowerCase() === input.toolName.trim().toLowerCase() &&
    typeof input.target === "string" && input.target.trim().length > 0 && input.target.length <= 512 &&
    Boolean(input.arguments) && typeof input.arguments === "object" && !Array.isArray(input.arguments);
}

function externalActionFingerprint(workspaceId: string, agentId: string, input: ExternalAgentActionInput) {
  return fingerprintAction({
    workspaceId, agentId, toolName: input.toolName.trim(), arguments: input.arguments,
    target: input.target.trim(), action: input.action.trim().toLowerCase(),
  });
}

export async function evaluateExternalAgentRequest(token: string, input: ExternalAgentActionInput) {
  if (!/^wta_[A-Za-z0-9_-]{40,100}$/.test(token) || !validActionInput(input)) {
    return { ok: false as const, status: 400, message: "Request is invalid." };
  }
  const tokenHash = hashToken(token);
  const credential = await withDatabaseScope({ externalTokenHash: tokenHash }, () =>
    db.query<{ id: string; workspace_id: string; agent_id: string; created_by: string | null }>(
      "SELECT id,workspace_id,agent_id,created_by FROM external_agent_credentials WHERE token_hash=$1 AND revoked_at IS NULL", [tokenHash]));
  const row = credential.rows[0];
  if (!row?.created_by) return { ok: false as const, status: 401, message: "Credential is invalid or inactive." };
  let context: WorkspaceContext;
  try {
    context = await withWorkspaceDatabaseScope(
      { userId: row.created_by, workspaceId: row.workspace_id, role: "member" },
      () => authorizeWorkspaceMember(row.created_by!, row.workspace_id),
    );
  } catch {
    return { ok: false as const, status: 401, message: "Credential is invalid or inactive." };
  }
  return withWorkspaceDatabaseScope(context, async () => {
    const agent = await db.query("SELECT 1 FROM agents WHERE workspace_id=$1 AND id=$2 AND status='active'", [row.workspace_id, row.agent_id]);
    if (!agent.rowCount) return { ok: false as const, status: 401, message: "Credential is invalid or inactive." };
    await db.query("UPDATE external_agent_credentials SET last_used_at=now() WHERE workspace_id=$1 AND id=$2 AND revoked_at IS NULL", [row.workspace_id, row.id]);
    const fingerprint = externalActionFingerprint(row.workspace_id, row.agent_id, input);
    const client = await db.connect();
    let gatewayRequestId = "";
    let authRequestId = "";
    try {
      await client.query("BEGIN");
      const inserted = await client.query<{ id: string; authorization_request_id: string; action_fingerprint: string }>(
        `INSERT INTO agent_gateway_requests
          (workspace_id,credential_id,agent_id,client_request_id,action,tool_name,action_arguments,target,action_fingerprint,fingerprint_version)
         VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$10)
         ON CONFLICT(workspace_id,credential_id,client_request_id) DO NOTHING
         RETURNING id,authorization_request_id,action_fingerprint`,
        [row.workspace_id,row.id,row.agent_id,input.requestId,input.action.trim().toLowerCase(),input.toolName.trim(),
          JSON.stringify(input.arguments),input.target.trim(),fingerprint,ACTION_FINGERPRINT_VERSION]);
      if (inserted.rows[0]) {
        gatewayRequestId = inserted.rows[0].id;
        authRequestId = (await client.query<{ authorization_request_id: string }>(
          "SELECT authorization_request_id FROM agent_gateway_requests WHERE workspace_id=$1 AND id=$2",
          [row.workspace_id,gatewayRequestId])).rows[0].authorization_request_id;
      } else {
        const existing = await client.query<{ id: string; authorization_request_id: string; action: string; action_fingerprint: string | null; decision_id: string | null }>(
          "SELECT id,authorization_request_id,action,action_fingerprint,decision_id FROM agent_gateway_requests WHERE workspace_id=$1 AND credential_id=$2 AND client_request_id=$3 FOR UPDATE",
          [row.workspace_id,row.id,input.requestId]);
        const duplicate = existing.rows[0];
        if (!duplicate || duplicate.action !== input.action.trim().toLowerCase() ||
            !actionFingerprintMatches(duplicate.action_fingerprint, fingerprint)) {
          await client.query("ROLLBACK");
          return { ok: false as const, status: 409, message: "Request ID was already used for a different action or payload." };
        }
        if (duplicate.decision_id) {
          const decision = await client.query<{ id: string; decision: string; reason: string }>(
            "SELECT id,decision,reason FROM authorization_decisions WHERE workspace_id=$1 AND id=$2",
            [row.workspace_id,duplicate.decision_id]);
          const approval = await client.query(
            "SELECT id,status,expires_at,required_approver_id,consumed_at FROM approval_requests WHERE workspace_id=$1 AND decision_id=$2",
            [row.workspace_id,duplicate.decision_id]);
          await client.query("COMMIT");
          const state = decision.rows[0]?.decision;
          return { ok: true as const, status: state === "REVIEW" ? 202 : state === "BLOCK" ? 403 : 200,
            requestId: duplicate.id, ...decision.rows[0], approval: approval.rows[0] ?? null, duplicate: true,
            execution: state === "REVIEW" ? "awaiting_approval" as const : state === "BLOCK" ? "blocked" as const : "authorized" as const };
        }
        gatewayRequestId = duplicate.id;
        authRequestId = duplicate.authorization_request_id;
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }

    const policyDecision = await evaluateAgentAction(context, row.agent_id, input.action, authRequestId);
    if (!policyDecision.id) throw new Error("Authorization decision could not be recorded.");
    const god = await recordGodDecision({
      workspaceId: row.workspace_id, actorUserId: row.created_by!, agentId: row.agent_id,
      action: input.action.trim().toLowerCase(), toolName: input.toolName.trim().toLowerCase(), authorizationDecisionId: policyDecision.id,
      authorizationDecision: policyDecision.decision, reason: policyDecision.reason,
    });
    await db.query("UPDATE agent_gateway_requests SET decision_id=$3 WHERE workspace_id=$1 AND id=$2 AND decision_id IS NULL",
      [row.workspace_id,gatewayRequestId,policyDecision.id]);
    const approvalId = god.approvalId ?? policyDecision.approvalRequestId;
    let approval = null;
    if (god.outcome === "REVIEW" && approvalId) {
      let requiredApproverId: string | null = null;
      // Every unregistered tool requires a named workspace-owner approval,
      // regardless of its impact tier or operating mode.
      if (!god.registered) {
        const owner = await db.query<{ user_id: string }>(
          "SELECT user_id FROM workspace_memberships WHERE workspace_id=$1 AND role='owner' ORDER BY created_at LIMIT 1",
          [row.workspace_id]);
        requiredApproverId = owner.rows[0]?.user_id ?? null;
        if (!requiredApproverId) throw new Error("A named workspace owner is required for unregistered-tool approvals.");
      }
      const bound = await db.query(
        `UPDATE approval_requests
         SET action_fingerprint=$3,fingerprint_version=$6,expires_at=now()+($4::int * interval '1 millisecond'),
             required_approver_id=$5
         WHERE workspace_id=$1 AND id=$2 AND status='pending'`,
        [row.workspace_id,approvalId,fingerprint,ACTION_APPROVAL_TTL_MS,requiredApproverId,ACTION_FINGERPRINT_VERSION]);
      if (bound.rowCount !== 1) throw new Error("Approval could not be bound to the exact external action.");
      approval = (await db.query(
        "SELECT id,status,expires_at,required_approver_id,consumed_at FROM approval_requests WHERE workspace_id=$1 AND id=$2",
        [row.workspace_id,approvalId])).rows[0] ?? null;
    }
    return {
      ok: true as const,
      status: god.outcome === "REVIEW" ? 202 : god.outcome === "BLOCK" ? 403 : 200,
      requestId: gatewayRequestId, id: policyDecision.id, decision: god.outcome, reason: god.reason,
      risk: god.risk, operatingMode: god.mode, creditsRemaining: god.creditsRemaining,
      approval, duplicate: false,
      execution: god.outcome === "REVIEW" ? "awaiting_approval" as const : god.outcome === "BLOCK" ? "blocked" as const : "authorized" as const,
    };
  });
}

export async function consumeExternalAgentApproval(token: string, input: ExternalAgentActionInput) {
  if (!/^wta_[A-Za-z0-9_-]{40,100}$/.test(token) || !validActionInput(input)) {
    return { ok: false as const, status: 400, message: "Request is invalid." };
  }
  const tokenHash = hashToken(token);
  const credential = await withDatabaseScope({ externalTokenHash: tokenHash }, () =>
    db.query<{ id: string; workspace_id: string; agent_id: string; created_by: string | null }>(
      "SELECT id,workspace_id,agent_id,created_by FROM external_agent_credentials WHERE token_hash=$1 AND revoked_at IS NULL", [tokenHash]));
  const row = credential.rows[0];
  if (!row?.created_by) return { ok: false as const, status: 401, message: "Credential is invalid or inactive." };
  let context: WorkspaceContext;
  try {
    context = await withWorkspaceDatabaseScope(
      { userId: row.created_by, workspaceId: row.workspace_id, role: "member" },
      () => authorizeWorkspaceMember(row.created_by!, row.workspace_id),
    );
  } catch {
    return { ok: false as const, status: 401, message: "Credential is invalid or inactive." };
  }
  return withWorkspaceDatabaseScope(context, async () => {
    const fingerprint = externalActionFingerprint(row.workspace_id, row.agent_id, input);
    const request = await db.query<{
      id: string; action: string; tool_name: string; action_fingerprint: string | null;
      approval_id: string | null; approval_status: string | null; approval_fingerprint: string | null;
      expires_at: Date | null; consumed_at: Date | null; required_approver_id: string | null; resolved_by: string | null;
    }>(
      `SELECT g.id,g.action,g.tool_name,g.action_fingerprint,r.id AS approval_id,r.status AS approval_status,
              r.action_fingerprint AS approval_fingerprint,r.expires_at,r.consumed_at,
              r.required_approver_id,r.resolved_by
       FROM agent_gateway_requests g
       LEFT JOIN authorization_decisions d ON d.workspace_id=g.workspace_id AND d.id=g.decision_id
       LEFT JOIN approval_requests r ON r.workspace_id=d.workspace_id AND r.decision_id=d.id
       WHERE g.workspace_id=$1 AND g.credential_id=$2 AND g.client_request_id=$3`,
      [row.workspace_id,row.id,input.requestId]);
    const saved = request.rows[0];
    if (!saved || saved.action !== input.action.trim().toLowerCase() || saved.tool_name !== input.toolName.trim() ||
        !actionFingerprintMatches(saved.action_fingerprint, fingerprint) ||
        !actionFingerprintMatches(saved.approval_fingerprint, fingerprint)) {
      return { ok: false as const, status: 409, message: "The execution payload does not match the action that was submitted for approval." };
    }
    if (saved.approval_status !== "approved" || !saved.approval_id || !saved.expires_at ||
        saved.expires_at.getTime() <= Date.now() || saved.consumed_at ||
        (saved.required_approver_id && saved.required_approver_id !== saved.resolved_by)) {
      return { ok: false as const, status: 403, message: "The approval is missing, expired, already consumed, or was not resolved by its named approver." };
    }
    // Re-evaluate current workspace policy immediately before issuing the one-time execution authorization.
    const currentPolicy = await evaluateAgentAction(context, row.agent_id, input.action, randomUUID());
    if (currentPolicy.decision !== "ALLOW") {
      return { ok: false as const, status: 403, message: "Current policy no longer permits this action. A new approval may be required." };
    }
    const consumed = await db.query<{ id: string; resolved_by: string | null }>(
      `UPDATE approval_requests SET consumed_at=now()
       WHERE workspace_id=$1 AND id=$2 AND status='approved' AND consumed_at IS NULL
         AND expires_at > now() AND action_fingerprint=$3
         AND (required_approver_id IS NULL OR required_approver_id=resolved_by)
       RETURNING id,resolved_by`,
      [row.workspace_id,saved.approval_id,fingerprint]);
    if (consumed.rowCount !== 1) {
      return { ok: false as const, status: 409, message: "Approval could not be consumed safely. The action was blocked." };
    }
    return {
      ok: true as const, status: 200, execution: "authorized_once" as const,
      executionPermit: {
        requestId: input.requestId, approvalId: consumed.rows[0].id, approvedBy: consumed.rows[0].resolved_by,
        toolName: input.toolName.trim(), arguments: input.arguments, target: input.target.trim(),
        actionFingerprint: fingerprint, consumedAt: new Date().toISOString(),
      },
      instruction: "Execute only this exact tool call immediately. Do not substitute or modify its tool, arguments, or target.",
    };
  });
}

export const createExternalAgentCredential = workspaceScopedService(createExternalAgentCredentialImpl);
export const listExternalAgentCredentials = workspaceScopedService(listExternalAgentCredentialsImpl);
export const revokeExternalAgentCredential = workspaceScopedService(revokeExternalAgentCredentialImpl);
