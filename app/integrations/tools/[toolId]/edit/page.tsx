import Link from "next/link";
import { notFound } from "next/navigation";
import { ToolForm } from "@/components/integrations/tool-form";
import { WorkspaceAppShell } from "@/components/workspace-app-shell";
import { listWorkspaceTools } from "@/lib/integrations/tool-service";
import { requireWorkspaceContext } from "@/lib/workspace-context";

export default async function EditToolPage({ params, searchParams }: { params: Promise<{ toolId: string }>; searchParams: Promise<{ error?: string }> }) {
  const [{ context, session }, { toolId }, query] = await Promise.all([requireWorkspaceContext(), params, searchParams]);
  const tools = await listWorkspaceTools(context);
  const tool = tools.find((item) => item.id === toolId);
  if (!tool) notFound();
  return <WorkspaceAppShell context={context} session={session} activeSection="Integrations"><div className="management-page narrow-page">
    <Link className="back-link" href="/integrations">← Integrations</Link><div className="management-heading"><div><p className="eyebrow">WORKSPACE TOOLS</p><h1>Edit tool</h1><p className="page-subtitle">Update this workspace tool definition.</p></div></div>
    <ToolForm tool={tool} error={query.error}/>
  </div></WorkspaceAppShell>;
}
