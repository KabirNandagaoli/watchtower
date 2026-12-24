import { redirect } from "next/navigation";
import { createDemoWorkspaceAction, runDemoScenarioAction } from "@/app/beta/actions";
import { WorkspaceAppShell } from "@/components/workspace-app-shell";
import { getCurrentSession } from "@/lib/session";
import { requireWorkspaceContext } from "@/lib/workspace-context";
import { db } from "@/lib/db";
import { isBetaAdmin } from "@/lib/beta-admin";
import { withWorkspaceDatabaseScope } from "@/lib/db-scope";

const scenarios = [
  { action: "demo.allowed_action", title: "Allowed action", description: "The active demo policy permits this request." },
  { action: "demo.blocked_action", title: "Blocked action", description: "The active demo policy denies this request." },
  { action: "demo.approval_required", title: "Approval required", description: "The policy returns REVIEW and records an approval request." },
] as const;

export default async function TestLabPage({ searchParams }: { searchParams: Promise<{ error?: string; ran?: string }> }) {
  const session = await getCurrentSession();
  if (!session || !session.user.emailVerified) redirect("/login");
  const query = await searchParams;
  if (!session.workspace) return <main className="test-lab-public"><section className="panel test-lab-intro"><p className="eyebrow">PRIVATE BETA · TEST LAB</p><h1>Explore a separate demo workspace</h1><p className="page-subtitle">The Test Lab uses clearly labelled synthetic records. It does not add demo records to a customer workspace or run tools.</p>{query.error === "access" ? <p className="form-error">Test Lab access is limited to approved beta users and administrators.</p> : query.error ? <p className="form-error">The demo workspace could not be created. Please try again or contact support.</p> : null}<form action={createDemoWorkspaceAction}><button className="button button-primary">Create isolated demo workspace</button></form><p className="test-lab-note">Access requires an approved early-access application or a configured beta administrator account.</p></section></main>;

  const { context } = await requireWorkspaceContext();
  const demo = await withWorkspaceDatabaseScope(context, () => db.query<{ is_demo: boolean }>("SELECT is_demo FROM workspaces WHERE id=$1", [context.workspaceId]));
  if (!demo.rows[0]?.is_demo) return <WorkspaceAppShell context={context} session={session} activeSection="Test Lab"><div className="management-page"><p className="eyebrow">PRIVATE BETA · TEST LAB</p><h1>Use an isolated demo workspace</h1><p className="page-subtitle">For safety, demonstration data and policy scenarios only run in a separate workspace. Your active workspace remains untouched.</p><section className="panel test-lab-intro"><p>Switching to the Test Lab will change this session’s active workspace. You can switch back with the workspace selector.</p><form action={createDemoWorkspaceAction}><button className="button button-primary">Create and switch to demo workspace</button></form></section></div></WorkspaceAppShell>;

  const decisions = await withWorkspaceDatabaseScope(context, () => db.query<{ action: string; decision: string; reason: string; created_at: Date }>(
    `SELECT action,decision,reason,created_at FROM authorization_decisions
     WHERE workspace_id=$1 AND requested_agent_id IN (SELECT id FROM agents WHERE workspace_id=$1 AND name='DEMO · Policy walkthrough agent')
     ORDER BY created_at DESC LIMIT 12`, [context.workspaceId]));
  return <WorkspaceAppShell context={context} session={session} activeSection="Test Lab"><div className="management-page test-lab-page"><p className="eyebrow">SYNTHETIC DATA · SEPARATE WORKSPACE</p><h1>Policy Test Lab</h1><p className="page-subtitle">Request a policy decision for the labelled demo agent. These scenarios do not execute tools or create real customer activity.</p>{query.error && <p className="form-error inline-error">That scenario could not be evaluated. The request failed closed.</p>}{query.ran && <p className="test-lab-success" role="status">Scenario decision recorded in this demo workspace’s activity history.</p>}<div className="test-lab-scenarios">{scenarios.map((scenario) => <section className="panel test-lab-scenario" key={scenario.action}><span className="test-lab-scenario-code">{scenario.action}</span><h2>{scenario.title}</h2><p>{scenario.description}</p><form action={runDemoScenarioAction}><input type="hidden" name="scenario" value={scenario.action}/><button className="button button-secondary">Request decision</button></form></section>)}</div><section className="panel test-lab-history"><div className="panel-heading"><div><p className="eyebrow">REAL POLICY RECORDS</p><h2>Recent demo decisions</h2></div></div>{decisions.rows.length ? <div className="test-lab-decision-list">{decisions.rows.map((item, index) => <article key={`${item.action}-${item.created_at.toISOString()}-${index}`}><div><strong>{item.action}</strong><small>{item.reason}</small></div><span className={`status-pill ${item.decision.toLowerCase()}`}>{item.decision}</span></article>)}</div> : <p className="empty-state">No demo decisions yet. Run a scenario above to see the recorded policy outcome.</p>}</section><p className="test-lab-note">REVIEW creates a real approval record in this demo workspace. No adapter consumes it and no external action is executed. ALLOW is a policy decision only.</p><p className="test-lab-admin">{isBetaAdmin(session.user.email) ? "Beta administrator access is enabled for this account." : "This is an isolated demonstration workspace."}</p></div></WorkspaceAppShell>;
}
