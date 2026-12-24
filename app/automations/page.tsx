import Link from "next/link";
import { WorkspaceAppShell } from "@/components/workspace-app-shell";
import { requireWorkspaceContext } from "@/lib/workspace-context";
import { listAutomations } from "@/lib/workflow-service";

export default async function AutomationsPage() {
  const { context, session } = await requireWorkspaceContext();
  const automations = await listAutomations(context);
  return <WorkspaceAppShell context={context} session={session} activeSection="Automations"><div className="management-page stage10-page">
    <header className="management-heading"><div><p className="eyebrow">BUSINESS AUTOMATION</p><h1>Automations</h1><p className="page-subtitle">Run published workflows manually against existing tasks and review each recorded outcome.</p></div><Link className="button button-secondary" href="/workflows">Browse workflows</Link></header>
    {automations.length ? <section className="panel stage10-automation-list">{automations.map((automation: { id: string; name: string; workflow_id: string; workflow_name: string; status: string; trigger_type: string; run_count: number; updated_at: Date }) => <Link className="stage10-automation-row" href={`/automations/${automation.id}`} key={automation.id}><span className="stage10-automation-icon">↻</span><span className="stage10-automation-copy"><strong>{automation.name}</strong><small>{automation.workflow_name} · {automation.trigger_type} trigger · {automation.run_count} runs</small></span><span className={`status-pill ${automation.status}`}>{automation.status}</span><span className="stage10-date">Updated {new Date(automation.updated_at).toLocaleDateString()}</span></Link>)}</section> : <section className="empty-state panel"><span className="empty-icon">↻</span><h2>No automations yet</h2><p>Publish a workflow, then create a manual automation from that workflow.</p><Link className="button button-primary" href="/workflows">Open workflows</Link></section>}
    <p className="stage10-limit-note">Event and scheduled triggers are reserved in the data model but have no dispatcher yet. No background or hosted runs are claimed.</p>
  </div></WorkspaceAppShell>;
}
