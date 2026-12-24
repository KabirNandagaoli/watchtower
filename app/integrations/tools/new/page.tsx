import Link from "next/link";
import { ToolForm } from "@/components/integrations/tool-form";
import { WorkspaceAppShell } from "@/components/workspace-app-shell";
import { requireWorkspaceContext } from "@/lib/workspace-context";

export default async function NewToolPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const [{ context, session }, query] = await Promise.all([requireWorkspaceContext(), searchParams]);
  return <WorkspaceAppShell context={context} session={session} activeSection="Integrations"><div className="management-page narrow-page">
    <Link className="back-link" href="/integrations">← Integrations</Link><div className="management-heading"><div><p className="eyebrow">WORKSPACE TOOLS</p><h1>Register a tool</h1><p className="page-subtitle">Save a scoped tool definition for a future connector.</p></div></div>
    <ToolForm error={query.error}/>
  </div></WorkspaceAppShell>;
}
