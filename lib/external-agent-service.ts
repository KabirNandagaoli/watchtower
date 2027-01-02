import { workspaceScopedService } from "@/lib/db-scope";
import "server-only";
import { createOpaqueToken, hashToken } from "@/lib/security";
import { db } from "@/lib/db";
import { authorizeWorkspaceMember, type WorkspaceContext } from "@/lib/workspace-access";
import { withDatabaseScope, withWorkspaceDatabaseScope } from "@/lib/db-scope";
import { evaluateAgentAction } from "@/lib/security-service";
import { recordGodDecision } from "@/lib/god-service";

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

export async function evaluateExternalAgentRequest(token: string, input: { requestId: string; action: string }) {
  if (!/^wta_[A-Za-z0-9_-]{40,100}$/.test(token) || !uuid.test(input.requestId) || !actionPattern.test(input.action)) return { ok: false as const, status: 400, message: "Request is invalid." };
  const tokenHash = hashToken(token);
  const credential = await withDatabaseScope({ externalTokenHash: tokenHash }, () => db.query<{ id: string; workspace_id: string; agent_id: string; created_by: string | null }>("SELECT id,workspace_id,agent_id,created_by FROM external_agent_credentials WHERE token_hash=$1 AND revoked_at IS NULL", [tokenHash]));
  const row = credential.rows[0];
  if (!row?.created_by) return { ok: false as const, status: 401, message: "Credential is invalid or inactive." };
  let context: WorkspaceContext;
  try { context = await withWorkspaceDatabaseScope({ userId: row.created_by, workspaceId: row.workspace_id, role: "member" }, () => authorizeWorkspaceMember(row.created_by!, row.workspace_id)); }
  catch { return { ok: false as const, status: 401, message: "Credential is invalid or inactive." }; }
  return withWorkspaceDatabaseScope(context, async () => {
  const agent = await db.query("SELECT 1 FROM agents WHERE workspace_id=$1 AND id=$2 AND status='active'", [row.workspace_id,row.agent_id]);
  if (!agent.rowCount) return { ok: false as const, status: 401, message: "Credential is invalid or inactive." };
  await db.query("UPDATE external_agent_credentials SET last_used_at=now() WHERE workspace_id=$1 AND id=$2 AND revoked_at IS NULL", [row.workspace_id, row.id]);
  const client = await db.connect();
  let gatewayRequestId: string;
  let authRequestId: string;
  try {
    await client.query("BEGIN");
    const inserted = await client.query<{ id: string; authorization_request_id: string; action: string; decision_id: string | null }>(`INSERT INTO agent_gateway_requests(workspace_id,credential_id,agent_id,client_request_id,action)
      VALUES($1,$2,$3,$4,$5) ON CONFLICT(workspace_id,credential_id,client_request_id) DO NOTHING RETURNING id,authorization_request_id,action,decision_id`, [row.workspace_id,row.id,row.agent_id,input.requestId,input.action.trim().toLowerCase()]);
    if (inserted.rows[0]) {
      gatewayRequestId = inserted.rows[0].id;
      authRequestId = inserted.rows[0].authorization_request_id;
    } else {
      const existing = await client.query<{ id: string; authorization_request_id: string; action: string; decision_id: string | null }>("SELECT id,authorization_request_id,action,decision_id FROM agent_gateway_requests WHERE workspace_id=$1 AND credential_id=$2 AND client_request_id=$3 FOR UPDATE", [row.workspace_id,row.id,input.requestId]);
      const duplicate = existing.rows[0];
      if (duplicate.action !== input.action.trim().toLowerCase()) { await client.query("ROLLBACK"); return { ok: false as const, status: 409, message: "Request ID was already used for a different action." }; }
      if (duplicate.decision_id) {
        const decision = await client.query("SELECT id,decision,reason FROM authorization_decisions WHERE workspace_id=$1 AND id=$2", [row.workspace_id,duplicate.decision_id]);
        const approval = await client.query("SELECT id,status FROM approval_requests WHERE workspace_id=$1 AND decision_id=$2", [row.workspace_id,duplicate.decision_id]);
        await client.query("COMMIT");
        return { ok: true as const, status: decision.rows[0].decision === "REVIEW" ? 202 : decision.rows[0].decision === "BLOCK" ? 403 : 200, requestId: duplicate.id, ...decision.rows[0], approval: approval.rows[0] ?? null, duplicate: true };
      }
      gatewayRequestId = duplicate.id;
      authRequestId = duplicate.authorization_request_id;
    }
    await client.query("COMMIT");
  } catch (error) { await client.query("ROLLBACK"); throw error; }
  finally { client.release(); }
  const policyDecision = await evaluateAgentAction(context, row.agent_id, input.action, authRequestId!);
  if (!policyDecision.id) throw new Error("Authorization decision could not be recorded.");
  const god = await recordGodDecision({ workspaceId: row.workspace_id, actorUserId: row.created_by!, agentId: row.agent_id, action: input.action.trim().toLowerCase(), authorizationDecisionId: policyDecision.id, authorizationDecision: policyDecision.decision, reason: policyDecision.reason });
  await db.query("UPDATE agent_gateway_requests SET decision_id=$3 WHERE workspace_id=$1 AND id=$2 AND decision_id IS NULL", [row.workspace_id,gatewayRequestId!,policyDecision.id]);
  const approvalId = god.approvalId ?? policyDecision.approvalRequestId;
  const approval = approvalId ? (await db.query("SELECT id,status FROM approval_requests WHERE workspace_id=$1 AND id=$2", [row.workspace_id,approvalId])).rows[0] : null;
  return { ok: true as const, status: god.outcome === "REVIEW" ? 202 : god.outcome === "BLOCK" ? 403 : 200, requestId: gatewayRequestId!, id: policyDecision.id, decision: god.outcome, reason: god.reason, risk: god.risk, operatingMode: god.mode, creditsRemaining: god.creditsRemaining, approval: approval ?? null, duplicate: false, execution: "not_requested" as const };
  });
}

export const createExternalAgentCredential = workspaceScopedService(createExternalAgentCredentialImpl);
export const listExternalAgentCredentials = workspaceScopedService(listExternalAgentCredentialsImpl);
export const revokeExternalAgentCredential = workspaceScopedService(revokeExternalAgentCredentialImpl);
