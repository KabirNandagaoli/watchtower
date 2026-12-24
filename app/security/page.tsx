import Link from "next/link";
import { notFound } from "next/navigation";
import { evaluateActionRequestAction } from "@/app/security/actions";
import { Icon } from "@/components/icon";
import { WorkspaceAppShell } from "@/components/workspace-app-shell";
import { listAgents } from "@/lib/agent-service";
import { requireWorkspaceContext } from "@/lib/workspace-context";
import { getSecuritySummary, listAuthorizationDecisions, listSecurityPolicies } from "@/lib/security-service";

export default async function SecurityPage({ searchParams }: { searchParams: Promise<{ decisionId?: string; decision?: string; error?: string }> }) {
  const [{ context, session }, query] = await Promise.all([requireWorkspaceContext(), searchParams]);
  const [summary, policies, decisions, agents] = await Promise.all([
    getSecuritySummary(context), listSecurityPolicies(context), listAuthorizationDecisions(context, 20), listAgents(context),
  ]);
  const latest = query.decisionId ? decisions.find((decision: { id: string }) => decision.id === query.decisionId) : null;
  if (query.decisionId && !latest) notFound();
  const activeAgents = agents.filter((agent) => agent.status === "active");
  return <WorkspaceAppShell context={context} session={session} activeSection="Security"><div className="management-page security-page">
    <div className="management-heading"><div><p className="eyebrow">WORKSPACE CONTROLS</p><h1>Security</h1><p className="page-subtitle">Policy-based authorization and human review, scoped to this workspace.</p></div><Link href="/security/policies/new" className="button button-primary"><Icon name="plus" size={16}/> New policy</Link></div>
    {query.decision === "BLOCK" && <p className="form-error inline-error">The request was denied. It could not be associated with this workspace.</p>}
    {latest && <section className="decision-result panel"><div><p className="eyebrow">SIMULATION RESULT · NO ACTION WAS EXECUTED</p><h2><span className={`decision-pill ${latest.decision}`}>{latest.decision}</span> {latest.action}</h2><p>{latest.reason.replaceAll("_", " ")}</p></div><Link href="/security" className="text-link">Dismiss</Link></section>}
    <section className="security-metrics">
      <article className="metric-card"><span className="metric-label">Policies</span><strong>{String(summary.policies).padStart(2, "0")}</strong><small>{policies.filter((policy) => policy.isActive).length} active</small></article>
      <article className="metric-card"><span className="metric-label">Authorization decisions</span><strong>{String(summary.count).padStart(2, "0")}</strong><small>{summary.allowed} allow · {summary.blocked} block · {summary.review} review</small></article>
      <article className="metric-card"><span className="metric-label">Pending approvals</span><strong>{String(summary.pendingApprovals).padStart(2, "0")}</strong><small><Link href="/approvals">Open approval center →</Link></small></article>
    </section>
    <section className="panel security-simulate"><div className="panel-heading"><div><p className="eyebrow">AUTHORIZATION ENGINE</p><h2>Evaluate an action request</h2></div><span className="simulation-tag">Simulation only</span></div>
      <p className="page-subtitle">This checks workspace membership, agent status, and all assigned active policies. It never executes the action.</p>
      {activeAgents.length ? <form action={evaluateActionRequestAction} className="evaluate-form"><label>Agent<select name="agentId" required defaultValue=""><option value="" disabled>Choose an active agent</option>{activeAgents.map((agent) => <option key={agent.id} value={agent.id}>{agent.name}</option>)}</select></label><label>Requested action<input name="action" required maxLength={120} placeholder="e.g. customer.read"/></label><button className="button button-primary" type="submit">Evaluate request</button></form> : <p className="panel-empty">Create an active agent to evaluate workspace actions.</p>}
    </section>
    <div className="security-content-grid">
      <section className="panel"><div className="panel-heading"><div><p className="eyebrow">POLICY LIBRARY</p><h2>Security policies</h2></div><Link className="text-link" href="/security/policies/new">Create <Icon name="arrow" size={15}/></Link></div>
        {policies.length ? <div className="security-policy-list">{policies.map((policy) => <Link className="security-policy-row" href={`/security/policies/${policy.id}`} key={policy.id}><span className="policy-mark"><Icon name="security" size={16}/></span><span><strong>{policy.name}</strong><small>Version {policy.version} · {policy.assigned_count ?? 0} agents</small></span><span className={`status-pill ${policy.isActive ? "active" : "paused"}`}>{policy.isActive ? "Active" : "Inactive"}</span></Link>)}</div> : <div className="compact-empty"><p>No policies yet. Policies define what agents can do and what needs review.</p><Link href="/security/policies/new">Create your first policy →</Link></div>}
      </section>
      <section className="panel"><div className="panel-heading"><div><p className="eyebrow">RECENT DECISIONS</p><h2>Authorization activity</h2></div></div>
        {decisions.length ? <div className="decision-list">{decisions.slice(0, 8).map((decision: { id: string; decision: string; action: string; reason: string; agent_name: string | null; created_at: Date }) => <div className="decision-row" key={decision.id}><span className={`decision-pill ${decision.decision}`}>{decision.decision}</span><div><strong>{decision.action}</strong><small>{decision.agent_name ?? "Unknown agent"} · {decision.reason.replaceAll("_", " ")}</small></div><time>{new Date(decision.created_at).toLocaleDateString()}</time></div>)}</div> : <div className="compact-empty"><p>Authorization decisions will be recorded here.</p></div>}
      </section>
    </div>
  </div></WorkspaceAppShell>;
}
