import { notFound } from "next/navigation";
import { WorkflowBuilder } from "@/components/workflows/workflow-builder";
import { WorkspaceAppShell } from "@/components/workspace-app-shell";
import { listAgents } from "@/lib/agent-service";
import { listWorkspaceTools } from "@/lib/integrations/tool-service";
import { requireWorkspaceContext } from "@/lib/workspace-context";
import { getWorkflow } from "@/lib/workflow-service";
import { createAutomationAction } from "@/app/workflows/actions";
import Link from "next/link";

export default async function WorkflowDetailPage({ params, searchParams }: { params: Promise<{ workflowId: string }>; searchParams: Promise<{ error?: string; saved?: string; published?: string }> }) {
  const [{ context, session }, route, query] = await Promise.all([requireWorkspaceContext(), params, searchParams]);
  const [workflow, agents, tools] = await Promise.all([getWorkflow(context, route.workflowId), listAgents(context), listWorkspaceTools(context)]);
  if (!workflow) notFound();
  return <WorkspaceAppShell context={context} session={session} activeSection="Workflows"><div className="management-page">
    {query.saved && <p className="integration-notice">Draft saved. Any active automations linked to this workflow are paused.</p>}{query.published && <p className="integration-notice">Workflow published. You can now create a manual automation.</p>}
    <WorkflowBuilder workflowId={workflow.id} name={workflow.name} description={workflow.description} definition={workflow.definition} status={workflow.status} error={query.error} agents={agents.filter((agent) => agent.status === "active").map((agent) => ({ id: agent.id, name: agent.name }))} tools={tools.map((tool) => ({ id: tool.id, name: tool.name }))}/>
    {workflow.status === "published" && <section className="stage10-create-automation panel"><div><p className="eyebrow">BUSINESS AUTOMATION</p><h2>Make this workflow manually runnable</h2><p>Each run selects a pending task assigned to the workflow agent and uses the existing Stage 7 execution and security services.</p></div><form action={createAutomationAction}><input type="hidden" name="workflowId" value={workflow.id}/><label className="field-label">Automation name<input className="text-input" name="name" defaultValue={`${workflow.name} automation`} maxLength={120} required/></label><button className="button button-primary" type="submit">Create manual automation</button></form><Link href="/automations">View automation history →</Link></section>}
  </div></WorkspaceAppShell>;
}
