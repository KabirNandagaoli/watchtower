import "server-only";
import { db } from "@/lib/db";
import type { WorkspaceContext } from "@/lib/workspace-access";
import { authorizeWorkspaceMember } from "@/lib/workspace-access";
import { workspaceScopedService } from "@/lib/db-scope";

export type GodMode = "supervised" | "autonomous";
export type GodRisk = "low" | "medium" | "high" | "critical";

function classifyRisk(action: string): GodRisk {
  const value = action.toLowerCase();
  if (/(delete|destroy|transfer|payment|charge|refund|credential|secret|admin|permission|external\.share|data\.export|send\.email)/.test(value)) return "critical";
  if (/(write|update|modify|publish|deploy|execute|file\.share|customer\.update|user\.create)/.test(value)) return "high";
  if (/(read|list|search|view|status|health)/.test(value)) return "low";
  return "medium";
}

export async function recordGodDecision(input: {
  workspaceId: string;
  actorUserId: string;
  agentId: string;
  action: string;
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
    const risk = classifyRisk(input.action);
    let outcome = input.authorizationDecision.toLowerCase() as "allow" | "review" | "block";
    let rationale = input.reason;
    if (credits <= 0) {
      outcome = "block";
      rationale = "god_trial_credits_exhausted";
    } else if (outcome === "allow" && (risk === "high" || risk === "critical" || (mode === "supervised" && risk === "medium"))) {
      outcome = "review";
      rationale = mode === "supervised" ? "god_supervised_review_required" : "god_autonomous_high_impact_review_required";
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
    return { outcome: outcome.toUpperCase() as "ALLOW" | "REVIEW" | "BLOCK", reason: rationale, risk, approvalId, creditsRemaining: credits - charged, mode };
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


export const getGodWorkspaceStatus = workspaceScopedService(getGodWorkspaceStatusImpl);
export const setGodOperatingMode = workspaceScopedService(setGodOperatingModeImpl);
