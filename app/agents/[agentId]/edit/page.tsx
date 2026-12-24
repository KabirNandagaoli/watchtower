import Link from "next/link";
import { notFound } from "next/navigation";
import { AgentForm } from "@/components/agents/agent-form";
import { WorkspaceAppShell } from "@/components/workspace-app-shell";
import { getAgent } from "@/lib/agent-service";
import { requireWorkspaceContext } from "@/lib/workspace-context";

export default async function EditAgentPage({ params, searchParams }: { params: Promise<{ agentId: string }>; searchParams: Promise<{ error?: string }> }) {
  const [{ context, session }, { agentId }, query] = await Promise.all([requireWorkspaceContext(), params, searchParams]);
  const agent = await getAgent(context, agentId);
  if (!agent) notFound();
  return <WorkspaceAppShell context={context} session={session} activeSection="Agents"><div className="management-page narrow-page">
    <Link href={`/agents/${agent.id}`} className="back-link">← Agent profile</Link><div className="management-heading"><div><p className="eyebrow">AGENT STUDIO</p><h1>Edit agent</h1><p className="page-subtitle">Update the agent profile and status.</p></div></div>
    <AgentForm agent={agent} error={query.error}/>
  </div></WorkspaceAppShell>;
}
