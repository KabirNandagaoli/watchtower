import Link from "next/link";
import { WorkspaceAppShell } from "@/components/workspace-app-shell";
import { listExecutions } from "@/lib/execution-service";
import { requireWorkspaceContext } from "@/lib/workspace-context";

export default async function ExecutionsPage() {
  const { context, session } = await requireWorkspaceContext();
  const executions = await listExecutions(context);
  return <WorkspaceAppShell context={context} session={session} activeSection="Executions"><div className="management-page">
    <header className="management-heading"><div><p className="eyebrow">CONTROLLED OPERATIONS</p><h1>Executions</h1><p className="page-subtitle">Review agent runs, authorized actions and outcomes.</p></div></header>
    {executions.length ? <section className="panel execution-list">{executions.map((run: { id: string; status: string; created_at: Date; agent_name: string; task_title: string; model: string }) => <Link className="execution-row" href={`/executions/${run.id}`} key={run.id}><span className="execution-glyph">◉</span><span className="execution-row-copy"><strong>{run.task_title}</strong><small>{run.agent_name} <i>·</i> {run.model} <i>·</i> {new Date(run.created_at).toLocaleString()}</small></span><span className={`status-pill ${run.status}`}>{run.status.replaceAll("_", " ")}</span></Link>)}</section> : <section className="panel empty-state"><span className="empty-icon">◉</span><h2>No executions yet</h2><p>Start an execution from a pending task assigned to an active agent. A connected BYOK provider is required.</p><Link className="button button-primary" href="/tasks">View tasks</Link></section>}
  </div></WorkspaceAppShell>;
}
