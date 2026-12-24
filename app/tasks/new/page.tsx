import Link from "next/link";
import { TaskForm } from "@/components/tasks/task-form";
import { WorkspaceAppShell } from "@/components/workspace-app-shell";
import { listAgents } from "@/lib/agent-service";
import { requireWorkspaceContext } from "@/lib/workspace-context";

export default async function NewTaskPage({ searchParams }: { searchParams: Promise<{ error?: string; agentId?: string }> }) {
  const [{ context, session }, params] = await Promise.all([requireWorkspaceContext(), searchParams]);
  const agents = (await listAgents(context)).filter((agent) => agent.status !== "archived");
  return <WorkspaceAppShell context={context} session={session} activeSection="Tasks"><div className="management-page narrow-page">
    <Link href="/tasks" className="back-link">← All tasks</Link><div className="management-heading"><div><p className="eyebrow">TASK MANAGEMENT</p><h1>Create a task</h1><p className="page-subtitle">Assign a piece of work to an agent in this workspace.</p></div></div>
    {agents.length ? <TaskForm agents={agents} error={params.error} defaultAgentId={params.agentId}/> : <section className="empty-state panel"><span className="empty-icon">✦</span><h2>Create an agent first</h2><p>Tasks need an agent assigned before they can be created.</p><Link className="button button-primary" href="/agents/new">Create an agent</Link></section>}
  </div></WorkspaceAppShell>;
}
