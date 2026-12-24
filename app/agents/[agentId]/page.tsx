import Link from "next/link";
import { notFound } from "next/navigation";
import { deleteAgentAction } from "@/app/agents/actions";
import { Icon } from "@/components/icon";
import { WorkspaceAppShell } from "@/components/workspace-app-shell";
import { ActivityList } from "@/components/activity/activity-list";
import { listAgentActivity } from "@/lib/activity-service";
import { getAgent } from "@/lib/agent-service";
import { requireWorkspaceContext } from "@/lib/workspace-context";

export default async function AgentProfilePage({ params, searchParams }: { params: Promise<{ agentId: string }>; searchParams: Promise<{ error?: string }> }) {
  const [{ context, session }, { agentId }, query] = await Promise.all([requireWorkspaceContext(), params, searchParams]);
  const [agent, activity] = await Promise.all([getAgent(context, agentId), listAgentActivity(context, agentId)]);
  if (!agent || !activity) notFound();
  return <WorkspaceAppShell context={context} session={session} activeSection="Agents"><div className="management-page narrow-page">
    <Link href="/agents" className="back-link">← All agents</Link>
    {query.error === "has-tasks" && <p className="form-error inline-error">This agent still has tasks assigned. Reassign or remove those tasks before deleting it.</p>}
    <section className="profile-card panel"><div className="profile-heading"><span className="record-avatar large-avatar">{agent.name.slice(0, 1).toUpperCase()}</span><div><span className={`status-pill ${agent.status}`}>{agent.status}</span><h1>{agent.name}</h1><p>{agent.description || "No description added."}</p></div><div className="profile-actions"><Link className="button button-secondary" href={`/agents/${agent.id}/external-access`}>External access</Link><Link className="button button-secondary" href={`/agents/${agent.id}/edit`}>Edit agent</Link><form action={deleteAgentAction}><input type="hidden" name="id" value={agent.id}/><button className="button button-danger" type="submit">Delete</button></form></div></div>
      <div className="profile-meta"><span><strong>Created</strong>{new Date(agent.created_at).toLocaleDateString()}</span><span><strong>Tasks</strong>{agent.task_count ?? 0} assigned</span><span><strong>Last updated</strong>{new Date(agent.updated_at).toLocaleDateString()}</span></div>
      <div className="detail-section"><p className="eyebrow">PURPOSE</p><p>{agent.purpose || "No purpose specified."}</p></div>
      <div className="detail-section"><p className="eyebrow">INSTRUCTIONS</p><p className="preserve-lines">{agent.instructions || "No instructions specified."}</p></div>
    </section>
    <section className="panel related-panel"><div className="panel-heading"><div><p className="eyebrow">ASSIGNED WORK</p><h2>Tasks for {agent.name}</h2></div><Link className="text-link" href={`/tasks/new?agentId=${agent.id}`}>Create task <Icon name="arrow" size={15}/></Link></div>
      <p className="page-subtitle">Tasks assigned to this agent appear in the workspace task list.</p>
    </section>
    <section className="panel related-panel"><div className="panel-heading"><div><p className="eyebrow">AGENT HISTORY</p><h2>Activity</h2></div><Link className="text-link" href={`/activity?agentId=${agent.id}`}>View in activity feed <Icon name="arrow" size={15}/></Link></div><ActivityList events={activity}/></section>
  </div></WorkspaceAppShell>;
}
