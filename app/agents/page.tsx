import Link from "next/link";
import { Icon } from "@/components/icon";
import { WorkspaceAppShell } from "@/components/workspace-app-shell";
import { requireWorkspaceContext } from "@/lib/workspace-context";
import { listAgents } from "@/lib/agent-service";

export default async function AgentsPage() {
  const { context, session } = await requireWorkspaceContext();
  const agents = await listAgents(context);
  return <WorkspaceAppShell context={context} session={session} activeSection="Agents"><div className="management-page">
    <div className="management-heading"><div><p className="eyebrow">YOUR WORKSPACE</p><h1>Agents</h1><p className="page-subtitle">Create and manage the agents your team works with.</p></div><Link href="/agents/new" className="button button-primary"><Icon name="plus" size={16}/> New agent</Link></div>
    {agents.length ? <div className="record-grid">{agents.map((agent) => <Link href={`/agents/${agent.id}`} className="record-card panel" key={agent.id}>
      <div className="record-card-top"><span className="record-avatar">{agent.name.slice(0, 1).toUpperCase()}</span><span className={`status-pill ${agent.status}`}>{agent.status}</span></div>
      <h2>{agent.name}</h2><p>{agent.description || agent.purpose || "No description yet."}</p>
      <div className="record-card-meta"><span>{agent.task_count ?? 0} tasks</span><span>Created {new Date(agent.created_at).toLocaleDateString()}</span></div>
    </Link>)}</div> : <section className="empty-state panel"><span className="empty-icon"><Icon name="agents" size={20}/></span><h2>Create your first agent</h2><p>Set its purpose and instructions, then assign workspace tasks to it.</p><Link className="button button-primary" href="/agents/new"><Icon name="plus" size={16}/> Create an agent</Link></section>}
  </div></WorkspaceAppShell>;
}
