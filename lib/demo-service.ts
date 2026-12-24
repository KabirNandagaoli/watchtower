import { workspaceScopedService } from "@/lib/db-scope";
import "server-only";
import { randomUUID } from "node:crypto";
import { db } from "@/lib/db";
import { isBetaAdmin } from "@/lib/beta-admin-policy";
import { createAgent } from "@/lib/agent-service";
import { createSecurityPolicy, setAgentPolicyAssignment, evaluateAgentAction, type SecurityDecision } from "@/lib/security-service";
import { createTask } from "@/lib/task-service";
import { authorizeWorkspaceMember, type WorkspaceContext } from "@/lib/workspace-access";
import { withDatabaseScope } from "@/lib/db-scope";

const DEMO_ACTIONS = ["demo.allowed_action", "demo.blocked_action", "demo.approval_required"] as const;
export type DemoScenario = (typeof DEMO_ACTIONS)[number];

export async function createDemoWorkspace(userId: string, sessionId: string, email: string) {
  const workspaceId = randomUUID();
  const result = await withDatabaseScope({ userId, workspaceId, provisioningUserId: userId }, () => db.query<{ id: string }>(
    `WITH eligible AS (
       SELECT id FROM users WHERE id=$1 AND email=$3 AND email_verified_at IS NOT NULL
         AND ($4::boolean OR EXISTS (SELECT 1 FROM early_access_applications WHERE email=$3 AND status='approved'))
         AND EXISTS (SELECT 1 FROM sessions WHERE id=$2 AND user_id=$1 AND expires_at>now())
     ), created AS (
       INSERT INTO workspaces(id,name,is_demo)
       SELECT $5,'DEMO · Watchtower Test Lab',true FROM eligible
       RETURNING id
     ), membership AS (
       INSERT INTO workspace_memberships(workspace_id,user_id,role)
       SELECT id,$1,'owner' FROM created RETURNING workspace_id
     )
     UPDATE sessions SET active_workspace_id=(SELECT workspace_id FROM membership)
     WHERE id=$2 AND user_id=$1 AND expires_at>now() AND EXISTS(SELECT 1 FROM membership)
     RETURNING active_workspace_id AS id`,
    [userId, sessionId, email.toLowerCase(), isBetaAdmin(email), workspaceId],
  ));
  if (!result.rows[0]) return null;
  const context = await authorizeWorkspaceMember(userId, result.rows[0].id);
  try {
    const agentId = await createAgent(context, {
      name: "DEMO · Policy walkthrough agent", description: "Synthetic agent used only in this isolated Test Lab workspace.",
      purpose: "Demonstrate policy outcomes without executing external actions.",
      instructions: "This demonstration agent does not execute tools. It is used to request policy decisions only.", status: "active",
    });
    const policyId = await createSecurityPolicy(context, {
      name: "DEMO · Three decision outcomes", description: "Synthetic rules for the Test Lab walkthrough.", isActive: true,
      rules: [
        { action: DEMO_ACTIONS[0], decision: "allow" },
        { action: DEMO_ACTIONS[1], decision: "block" },
        { action: DEMO_ACTIONS[2], decision: "review" },
      ],
    });
    await setAgentPolicyAssignment(context, agentId, policyId, true);
    await createTask(context, { agentId, title: "DEMO · Review policy outcomes", description: "Synthetic Test Lab task; no external execution is performed.", instructions: "Use the Test Lab controls to request each policy outcome.", priority: "normal" });
    return result.rows[0].id;
  } catch (error) {
    // Keep the explicit demo workspace available for repair; never seed the user's real workspace.
    throw error;
  }
}

async function runDemoScenarioImpl(context: WorkspaceContext, scenario: DemoScenario): Promise<{ decision: SecurityDecision; reason: string; approvalRequestId: string | null }> {
  await authorizeWorkspaceMember(context.userId, context.workspaceId);
  if (!DEMO_ACTIONS.includes(scenario)) throw new Error("Unknown demo scenario.");
  const workspace = await db.query<{ is_demo: boolean }>("SELECT is_demo FROM workspaces WHERE id=$1", [context.workspaceId]);
  if (!workspace.rows[0]?.is_demo) throw new Error("Test Lab actions require a demo workspace.");
  const agent = await db.query<{ id: string }>("SELECT id FROM agents WHERE workspace_id=$1 AND name='DEMO · Policy walkthrough agent' AND status='active'", [context.workspaceId]);
  if (!agent.rows[0]) throw new Error("Demo agent is unavailable.");
  return evaluateAgentAction(context, agent.rows[0].id, scenario, randomUUID());
}

export const runDemoScenario = workspaceScopedService(runDemoScenarioImpl);
