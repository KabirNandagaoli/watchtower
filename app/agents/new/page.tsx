import Link from "next/link";
import { AgentForm } from "@/components/agents/agent-form";
import { WorkspaceAppShell } from "@/components/workspace-app-shell";
import { requireWorkspaceContext } from "@/lib/workspace-context";

export default async function NewAgentPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const [{ context, session }, params] = await Promise.all([requireWorkspaceContext(), searchParams]);
  return <WorkspaceAppShell context={context} session={session} activeSection="Agents"><div className="management-page narrow-page">
    <Link href="/agents" className="back-link">← All agents</Link><div className="management-heading"><div><p className="eyebrow">AGENT STUDIO</p><h1>Create an agent</h1><p className="page-subtitle">Give your agent a clear role and working instructions.</p></div></div>
    <AgentForm error={params.error}/>
  </div></WorkspaceAppShell>;
}
