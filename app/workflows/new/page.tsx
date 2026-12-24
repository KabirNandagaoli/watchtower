import { WorkflowBuilder } from "@/components/workflows/workflow-builder";
import { WorkspaceAppShell } from "@/components/workspace-app-shell";
import { listAgents } from "@/lib/agent-service";
import { listWorkspaceTools } from "@/lib/integrations/tool-service";
import { emptyWorkflowDefinition } from "@/lib/workflow-schema";
import { requireWorkspaceContext } from "@/lib/workspace-context";

export default async function NewWorkflowPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const [{ context, session }, query] = await Promise.all([requireWorkspaceContext(), searchParams]);
  const [agents, tools] = await Promise.all([listAgents(context), listWorkspaceTools(context)]);
  return <WorkspaceAppShell context={context} session={session} activeSection="Workflows"><div className="management-page"><WorkflowBuilder name="Untitled workflow" description="" definition={emptyWorkflowDefinition()} agents={agents.filter((agent) => agent.status === "active").map((agent) => ({ id: agent.id, name: agent.name }))} tools={tools.map((tool) => ({ id: tool.id, name: tool.name }))} error={query.error}/></div></WorkspaceAppShell>;
}
