import { notFound } from "next/navigation";
import Link from "next/link";
import { ExternalAgentCredentials } from "@/components/external-agent-credentials";
import { WorkspaceAppShell } from "@/components/workspace-app-shell";
import { getAgent } from "@/lib/agent-service";
import { listExternalAgentCredentials } from "@/lib/external-agent-service";
import { requireWorkspaceContext } from "@/lib/workspace-context";

export default async function ExternalAgentAccessPage({ params }: { params: Promise<{ agentId: string }> }) {
  const [{ context, session }, { agentId }] = await Promise.all([requireWorkspaceContext(), params]);
  const agent = await getAgent(context, agentId);
  if (!agent) notFound();
  const credentials = await listExternalAgentCredentials(context, agentId);
  return <WorkspaceAppShell context={context} session={session} activeSection="Agents"><div className="management-page"><div className="management-heading"><div><p className="eyebrow">AGENT CONNECTIONS</p><h1>{agent.name}</h1><p className="page-subtitle">Issue and revoke credentials for policy-decision requests.</p></div><Link href={`/agents/${agent.id}`} className="button button-secondary">Back to agent</Link></div><ExternalAgentCredentials agentId={agent.id} credentials={credentials} canManage={context.role === "owner"}/></div></WorkspaceAppShell>;
}
