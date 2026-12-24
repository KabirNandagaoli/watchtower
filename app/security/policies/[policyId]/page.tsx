import Link from "next/link";
import { notFound } from "next/navigation";
import { assignPolicyAction, deleteSecurityPolicyAction, unassignPolicyAction } from "@/app/security/actions";
import { WorkspaceAppShell } from "@/components/workspace-app-shell";
import { listAgents } from "@/lib/agent-service";
import { getSecurityPolicy, listPolicyVersions } from "@/lib/security-service";
import { requireWorkspaceContext } from "@/lib/workspace-context";

export default async function PolicyDetailPage({ params }: { params: Promise<{ policyId: string }> }) {
  const [{ context, session }, { policyId }] = await Promise.all([requireWorkspaceContext(), params]);
  const [policy, versions, agents] = await Promise.all([getSecurityPolicy(context, policyId), listPolicyVersions(context, policyId), listAgents(context)]);
  if (!policy) notFound();
  const assignedIds = new Set((policy.assigned_agents ?? []).map((agent) => agent.id));
  const availableAgents = agents.filter((agent) => !assignedIds.has(agent.id));
  const rules = policy.rules as { action: string; decision: string }[];
  return <WorkspaceAppShell context={context} session={session} activeSection="Security"><div className="management-page narrow-page">
    <Link className="back-link" href="/security">← Security</Link>
    <section className="profile-card panel"><div className="profile-heading"><span className="record-avatar large-avatar">{policy.name.slice(0, 1).toUpperCase()}</span><div><span className={`status-pill ${policy.isActive ? "active" : "paused"}`}>{policy.isActive ? "Active" : "Inactive"}</span><h1>{policy.name}</h1><p>{policy.description || "No description added."}</p></div><div className="profile-actions"><Link href={`/security/policies/${policy.id}/edit`} className="button button-secondary">Edit policy</Link><form action={deleteSecurityPolicyAction}><input type="hidden" name="id" value={policy.id}/><button className="button button-danger" type="submit">Delete</button></form></div></div>
      <div className="profile-meta"><span><strong>Current version</strong>Version {policy.version}</span><span><strong>Assigned agents</strong>{policy.assigned_agents?.length ?? 0}</span><span><strong>Updated</strong>{new Date(policy.updated_at).toLocaleDateString()}</span></div>
      <div className="detail-section"><p className="eyebrow">ACTION RULES</p><div className="policy-rule-summary">{rules.length ? rules.map((rule) => <div key={`${rule.action}-${rule.decision}`}><span className={`decision-pill ${rule.decision === "allow" ? "ALLOW" : rule.decision === "review" ? "REVIEW" : "BLOCK"}`}>{rule.decision}</span><code>{rule.action}</code></div>) : <p className="panel-empty">No explicit rules. Evaluations will default to BLOCK.</p>}</div></div>
    </section>
    <section className="panel related-panel"><div className="panel-heading"><div><p className="eyebrow">POLICY SCOPE</p><h2>Assigned agents</h2></div></div>
      {policy.assigned_agents?.length ? <div className="assigned-list">{policy.assigned_agents.map((agent) => <div className="assigned-row" key={agent.id}><span className="record-avatar">{agent.name.slice(0, 1).toUpperCase()}</span><Link href={`/agents/${agent.id}`}>{agent.name}</Link><form action={unassignPolicyAction}><input type="hidden" name="policyId" value={policy.id}/><input type="hidden" name="agentId" value={agent.id}/><button className="subtle-button" type="submit">Remove</button></form></div>)}</div> : <p className="panel-empty">This policy is not assigned to any agents.</p>}
      {availableAgents.length > 0 && <form action={assignPolicyAction} className="assign-form"><input type="hidden" name="policyId" value={policy.id}/><label>Assign to agent<select name="agentId" required defaultValue=""><option value="" disabled>Select an agent</option>{availableAgents.map((agent) => <option key={agent.id} value={agent.id}>{agent.name}</option>)}</select></label><button className="button button-secondary" type="submit">Assign policy</button></form>}
    </section>
    <section className="panel related-panel"><div className="panel-heading"><div><p className="eyebrow">AUDIT TRAIL</p><h2>Policy versions</h2></div></div><ol className="history-list">{versions.map((version: { version: number; name: string; isActive: boolean; created_at: Date; actor_name: string | null; rules: unknown }) => <li key={version.version}><span className="history-dot"/><div><strong>Version {version.version} · {version.name}{version.version === policy.version ? " · Current" : ""}</strong><small>{version.isActive ? "Active" : "Inactive"} · {version.actor_name ?? "Workspace member"} · {new Date(version.created_at).toLocaleString()}</small></div></li>)}</ol></section>
  </div></WorkspaceAppShell>;
}
