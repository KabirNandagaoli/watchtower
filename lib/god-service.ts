import "server-only";
import { db } from "@/lib/db";
import type { WorkspaceContext } from "@/lib/workspace-access";
import { authorizeWorkspaceMember } from "@/lib/workspace-access";
import { workspaceScopedService } from "@/lib/db-scope";

export type GodMode = "supervised" | "autonomous";
export type GodRisk = "low" | "medium" | "high" | "critical";

/**
 * Names never establish safety. A tool is LOW only when the workspace's
 * owner-reviewed server registry contains that exact tool name.
 */
export function classifyRisk(action: string, registeredReadTools: ReadonlySet<string> = new Set()): GodRisk {
  const value = action.trim().toLowerCase();
  // Registration is the only path to LOW. Keep the established impact tiers
  // for every unregistered tool so destructive actions remain CRITICAL.
  if (registeredReadTools.has(value)) return "low";
  if (/(delete|destroy|transfer|payment|charge|refund|credential|secret|admin|permission|external\.share|data\.export|send\.email)/.test(value)) return "critical";
  if (/(write|update|modify|publish|deploy|execute|file\.share|customer\.update|user\.create)/.test(value)) return "high";
  return "medium";
}

export function requiresHumanApproval(risk: GodRisk): boolean {
  return risk !== "low";
}

async function registerGodReadToolImpl(context: WorkspaceContext, toolName: string) {
  await authorizeWorkspaceMember(context.userId, context.workspaceId);
  if (context.role !== "owner") throw new Error("Only workspace owners may review and register low-risk read tools.");
  const cleanName = toolName.trim().toLowerCase();
  if (!/^[a-z][a-z0-9_.:-]{0,119}$/.test(cleanName)) throw new Error("Tool name is invalid.");
  await db.query(
    `INSERT INTO god_registered_read_tools(workspace_id,tool_name,reviewed_by)
     VALUES($1,$2,$3)
     ON CONFLICT(workspace_id,tool_name)
     DO UPDATE SET reviewed_by=EXCLUDED.reviewed_by,reviewed_at=now(),revoked_at=NULL`,
    [context.workspaceId, cleanName, context.userId],
  );
  await db.query(
    "INSERT INTO workspace_events(workspace_id,actor_user_id,event_type,entity_type,entity_id,payload) VALUES($1,$2,'god.read_tool.registered','god_registered_read_tool',NULL,$3::jsonb)",
    [context.workspaceId, context.userId, JSON.stringify({ toolName: cleanName, review: "owner_confirmed_read_only" })],
  );
}

async function revokeGodReadToolImpl(context: WorkspaceContext, toolName: string) {
  await authorizeWorkspaceMember(context.userId, context.workspaceId);
  if (context.role !== "owner") throw new Error("Only workspace owners may revoke registered tools.");
  const cleanName = toolName.trim().toLowerCase();
  const result = await db.query(
    "UPDATE god_registered_read_tools SET revoked_at=now() WHERE workspace_id=$1 AND tool_name=$2 AND revoked_at IS NULL RETURNING tool_name",
    [context.workspaceId, cleanName],
  );
  if (result.rowCount) {
    await db.query(
      "INSERT INTO workspace_events(workspace_id,actor_user_id,event_type,entity_type,entity_id,payload) VALUES($1,$2,'god.read_tool.revoked','god_registered_read_tool',NULL,$3::jsonb)",
      [context.workspaceId, context.userId, JSON.stringify({ toolName: cleanName })],
    );
  }
  return result.rowCount === 1;
}

async function listGodReadToolsImpl(context: WorkspaceContext) {
  await authorizeWorkspaceMember(context.userId, context.workspaceId);
  const result = await db.query(
    "SELECT tool_name,reviewed_by,reviewed_at FROM god_registered_read_tools WHERE workspace_id=$1 AND revoked_at IS NULL ORDER BY tool_name",
    [context.workspaceId],
  );
  return result.rows;
}

export async function recordGodDecision(input: {
  workspaceId: string;
  actorUserId: string;
  agentId: string;
  action: string;
  toolName: string;
  authorizationDecisionId: string;
  authorizationDecision: "ALLOW" | "BLOCK" | "REVIEW";
  reason: string;
}) {
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      "INSERT INTO god_workspace_settings(workspace_id) VALUES($1) ON CONFLICT(workspace_id) DO NOTHING",
      [input.workspaceId],
    );
    const settings = await client.query<{ operating_mode: GodMode; trial_credits: number }>(
      "SELECT operating_mode, trial_credits FROM god_workspace_settings WHERE workspace_id=$1 FOR UPDATE",
      [input.workspaceId],
    );
    const mode = settings.rows[0].operating_mode;
    const credits = settings.rows[0].trial_credits;
    const registered = await client.query<{ tool_name: string }>(
      "SELECT tool_name FROM god_registered_read_tools WHERE workspace_id=$1 AND tool_name=$2 AND revoked_at IS NULL",
      [input.workspaceId, input.toolName.trim().toLowerCase()],
    );
    const isRegistered = registered.rowCount === 1;
    const risk = classifyRisk(input.toolName, new Set(registered.rows.map((row) => row.tool_name)));
    let outcome = input.authorizationDecision.toLowerCase() as "allow" | "review" | "block";
    let rationale = input.reason;
    if (credits <= 0) {
      outcome = "block";
      rationale = "god_trial_credits_exhausted";
    } else if (outcome === "allow" && requiresHumanApproval(risk)) {
      outcome = "review";
      rationale = "god_owner_registration_required";
    }
    const charged = credits > 0 ? 1 : 0;
    await client.query("UPDATE god_workspace_settings SET trial_credits=trial_credits-$2, updated_at=now() WHERE workspace_id=$1", [input.workspaceId, charged]);
    if (outcome !== input.authorizationDecision.toLowerCase()) {
      await client.query("UPDATE authorization_decisions SET decision=$3, reason=$4 WHERE workspace_id=$1 AND id=$2", [input.workspaceId, input.authorizationDecisionId, outcome.toUpperCase(), rationale]);
    }
    let approvalId: string | null = null;
    if (outcome === "review" && input.authorizationDecision !== "REVIEW") {
      const approval = await client.query<{ id: string }>(
        "INSERT INTO approval_requests(workspace_id, decision_id, requested_by) VALUES($1,$2,$3) ON CONFLICT DO NOTHING RETURNING id",
        [input.workspaceId, input.authorizationDecisionId, input.actorUserId],
      );
      approvalId = approval.rows[0]?.id ?? null;
    } else if (outcome === "review") {
      const approval = await client.query<{ id: string }>(
        "SELECT id FROM approval_requests WHERE workspace_id=$1 AND decision_id=$2 AND status='pending' LIMIT 1",
        [input.workspaceId, input.authorizationDecisionId],
      );
      approvalId = approval.rows[0]?.id ?? null;
    }
    await client.query(
      "INSERT INTO god_decisions(workspace_id,actor_user_id,agent_id,action,risk_level,outcome,rationale,credits_charged) VALUES($1,$2,$3,$4,$5,$6,$7,$8)",
      [input.workspaceId,input.actorUserId,input.agentId,input.action,risk,outcome,rationale,charged],
    );
    await client.query("COMMIT");
    return { outcome: outcome.toUpperCase() as "ALLOW" | "REVIEW" | "BLOCK", reason: rationale, risk, registered: isRegistered, approvalId, creditsRemaining: credits - charged, mode };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function getGodWorkspaceStatusImpl(context: WorkspaceContext) {
  await authorizeWorkspaceMember(context.userId, context.workspaceId);
  await db.query("INSERT INTO god_workspace_settings(workspace_id) VALUES($1) ON CONFLICT(workspace_id) DO NOTHING", [context.workspaceId]);
  const [settings, decisions] = await Promise.all([
    db.query("SELECT operating_mode,trial_credits,updated_at FROM god_workspace_settings WHERE workspace_id=$1", [context.workspaceId]),
    db.query("SELECT id,agent_id,action,risk_level,outcome,rationale,credits_charged,created_at FROM god_decisions WHERE workspace_id=$1 ORDER BY created_at DESC,id DESC LIMIT 30", [context.workspaceId]),
  ]);
  return { settings: settings.rows[0], decisions: decisions.rows };
}

async function setGodOperatingModeImpl(context: WorkspaceContext, mode: GodMode) {
  await authorizeWorkspaceMember(context.userId, context.workspaceId);
  if (context.role !== "owner") throw new Error("Only workspace owners may change G.O.D. operating mode.");
  if (mode !== "supervised" && mode !== "autonomous") throw new Error("Invalid G.O.D. operating mode.");
  await db.query("INSERT INTO god_workspace_settings(workspace_id,operating_mode) VALUES($1,$2) ON CONFLICT(workspace_id) DO UPDATE SET operating_mode=EXCLUDED.operating_mode,updated_at=now()", [context.workspaceId, mode]);
  await db.query("INSERT INTO workspace_events(workspace_id,actor_user_id,event_type,entity_type,entity_id,payload) VALUES($1,$2,$3,$4,$1,$5::jsonb)", [context.workspaceId, context.userId, "god.mode.updated", "god_workspace_settings", JSON.stringify({ operatingMode: mode })]);
}

export const registerGodReadTool = workspaceScopedService(registerGodReadToolImpl);
export const revokeGodReadTool = workspaceScopedService(revokeGodReadToolImpl);
export const listGodReadTools = workspaceScopedService(listGodReadToolsImpl);
export const getGodWorkspaceStatus = workspaceScopedService(getGodWorkspaceStatusImpl);
export const setGodOperatingMode = workspaceScopedService(setGodOperatingModeImpl);
