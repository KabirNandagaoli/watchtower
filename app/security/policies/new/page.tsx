import Link from "next/link";
import { PolicyForm } from "@/components/security/policy-form";
import { WorkspaceAppShell } from "@/components/workspace-app-shell";
import { requireWorkspaceContext } from "@/lib/workspace-context";

export default async function NewPolicyPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const [{ context, session }, query] = await Promise.all([requireWorkspaceContext(), searchParams]);
  return <WorkspaceAppShell context={context} session={session} activeSection="Security"><div className="management-page narrow-page">
    <Link className="back-link" href="/security">← Security</Link><div className="management-heading"><div><p className="eyebrow">SECURITY ENGINE</p><h1>Create a policy</h1><p className="page-subtitle">Define explicit rules for actions in this workspace.</p></div></div>
    <PolicyForm error={query.error}/>
  </div></WorkspaceAppShell>;
}
