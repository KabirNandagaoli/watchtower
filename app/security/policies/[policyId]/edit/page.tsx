import Link from "next/link";
import { notFound } from "next/navigation";
import { PolicyForm } from "@/components/security/policy-form";
import { WorkspaceAppShell } from "@/components/workspace-app-shell";
import { getSecurityPolicy } from "@/lib/security-service";
import { requireWorkspaceContext } from "@/lib/workspace-context";

export default async function EditPolicyPage({ params, searchParams }: { params: Promise<{ policyId: string }>; searchParams: Promise<{ error?: string }> }) {
  const [{ context, session }, { policyId }, query] = await Promise.all([requireWorkspaceContext(), params, searchParams]);
  const policy = await getSecurityPolicy(context, policyId);
  if (!policy) notFound();
  return <WorkspaceAppShell context={context} session={session} activeSection="Security"><div className="management-page narrow-page">
    <Link className="back-link" href={`/security/policies/${policy.id}`}>← Policy details</Link><div className="management-heading"><div><p className="eyebrow">POLICY VERSION {policy.version}</p><h1>Edit policy</h1><p className="page-subtitle">Saving changes creates a new immutable policy version.</p></div></div>
    <PolicyForm policy={policy} error={query.error}/>
  </div></WorkspaceAppShell>;
}
