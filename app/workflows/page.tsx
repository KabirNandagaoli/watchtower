import Link from "next/link";
import { Icon } from "@/components/icon";
import { WorkspaceAppShell } from "@/components/workspace-app-shell";
import { requireWorkspaceContext } from "@/lib/workspace-context";
import { listWorkflows, listAutomations } from "@/lib/workflow-service";
import { starterWorkflowTemplates } from "@/lib/workflow-schema";
import { createWorkflowTemplateAction } from "@/app/workflows/actions";

export default async function WorkflowsPage({ searchParams }: { searchParams: Promise<{ error?: string; archived?: string }> }) {
  const [{ context, session }, query] = await Promise.all([requireWorkspaceContext(), searchParams]);
  const [workflows, automations] = await Promise.all([listWorkflows(context), listAutomations(context)]);
  return <WorkspaceAppShell context={context} session={session} activeSection="Workflows"><div className="management-page stage10-page">
    <div className="management-heading"><div><p className="eyebrow">VISUAL AGENT STUDIO</p><h1>Workflows</h1><p className="page-subtitle">Design reviewable paths that connect a manual trigger, conditions, approvals and an existing agent.</p></div><Link href="/workflows/new" className="button button-primary"><Icon name="plus" size={16}/> New workflow</Link></div>
    {query.archived && <p className="integration-notice">Workflow archived. Linked automations have been paused.</p>}{query.error && <p className="form-error inline-error">{query.error}</p>}
    {workflows.length ? <div className="record-grid">{workflows.map((workflow: { id: string; name: string; description: string; status: string; version: number; updated_at: Date; automation_count: number }) => <Link href={`/workflows/${workflow.id}`} className="record-card panel" key={workflow.id}><div className="record-card-top"><span className="record-avatar">◇</span><span className={`status-pill ${workflow.status}`}>{workflow.status}</span></div><h2>{workflow.name}</h2><p>{workflow.description || "No description yet."}</p><div className="record-card-meta"><span>Version {workflow.version}</span><span>{workflow.automation_count} automations · Updated {new Date(workflow.updated_at).toLocaleDateString()}</span></div></Link>)}</div> : <section className="empty-state panel"><span className="empty-icon">◇</span><h2>Start with a visual workflow</h2><p>Build a manual path from existing agents. Workflow definitions are saved inside this workspace.</p><Link className="button button-primary" href="/workflows/new"><Icon name="plus" size={16}/> Create a workflow</Link></section>}
    <section className="stage10-templates"><div className="panel-heading"><div><p className="eyebrow">STARTER TEMPLATES</p><h2>Choose a starting point</h2></div></div><div className="stage10-template-grid">{starterWorkflowTemplates().map((template) => <article className="stage10-template panel" key={template.id}><span className="stage10-template-glyph">{template.id === "approval" ? "✓" : template.id === "condition" ? "◇" : "↗"}</span><h3>{template.name}</h3><p>{template.description}</p><form action={createWorkflowTemplateAction}><input type="hidden" name="template" value={template.id}/><button className="text-link" type="submit">Use template <Icon name="arrow" size={14}/></button></form></article>)}</div></section>
    <section className="stage10-inline-note"><strong>{automations.length} manual automation{automations.length === 1 ? "" : "s"} in this workspace</strong><Link href="/automations">Open automations →</Link></section>
  </div></WorkspaceAppShell>;
}
