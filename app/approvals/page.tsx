import Link from "next/link";
import { resolveApprovalAction } from "@/app/security/actions";
import { WorkspaceAppShell } from "@/components/workspace-app-shell";
import { listApprovalRequests } from "@/lib/security-service";
import { requireWorkspaceContext } from "@/lib/workspace-context";

export default async function ApprovalsPage({ searchParams }: { searchParams: Promise<{ error?: string; notice?: string }> }) {
  const [{ context, session }, query] = await Promise.all([requireWorkspaceContext(), searchParams]);
  const [pending, approved, rejected] = await Promise.all([
    listApprovalRequests(context, "pending"), listApprovalRequests(context, "approved"), listApprovalRequests(context, "rejected"),
  ]);
  const resolved = [...approved, ...rejected].sort((a: { resolved_at: Date }, b: { resolved_at: Date }) => new Date(b.resolved_at).getTime() - new Date(a.resolved_at).getTime()).slice(0, 12);
  return <WorkspaceAppShell context={context} session={session} activeSection="Approvals"><div className="management-page">
    <div className="management-heading"><div><p className="eyebrow">HUMAN REVIEW</p><h1>Approvals</h1><p className="page-subtitle">Review actions that workspace policies require a person to approve.</p></div></div>
    {query.error && <p className="form-error inline-error">This request has already been resolved or is not available in this workspace.</p>}
    {query.notice && <p className="success-message inline-error">Your decision has been recorded.</p>}
    <section className="approval-section"><div className="section-title"><div><p className="eyebrow">NEEDS YOUR REVIEW</p><h2>Pending <span>{pending.length}</span></h2></div></div>
      {pending.length ? <div className="approval-request-grid">{pending.map((request: { id: string; action: string; reason: string; agent_name: string | null; requester_name: string | null; created_at: Date; execution_tool?: string | null; execution_arguments?: unknown; execution_id?: string | null }) => <article className="panel approval-request" key={request.id}><div className="approval-request-heading"><span className="approval-icon">↗</span><span className="decision-pill REVIEW">REVIEW</span></div><h3>{request.action}</h3><p>{request.reason.replaceAll("_", " ")}</p>{request.execution_tool && <div className="approval-action-preview"><strong>Proposed action: {request.execution_tool}</strong><pre>{JSON.stringify(request.execution_arguments, null, 2)}</pre><Link href={`/executions/${request.execution_id}`} className="text-link">View execution details →</Link></div>}<div className="approval-request-meta"><span>Agent</span><strong>{request.agent_name ?? "Unknown agent"}</strong><span>Requested by</span><strong>{request.requester_name ?? "Workspace member"}</strong><span>Requested</span><strong>{new Date(request.created_at).toLocaleString()}</strong></div><form action={resolveApprovalAction} className="approval-decision-form"><input type="hidden" name="id" value={request.id}/><input name="comment" maxLength={1000} placeholder="Optional note" aria-label="Optional decision note"/><div><button className="button button-secondary reject-button" name="outcome" value="rejected" type="submit">Reject</button><button className="button button-primary" name="outcome" value="approved" type="submit">Approve</button></div></form></article>)}</div> : <section className="empty-state panel"><span className="empty-icon">✓</span><h2>All caught up</h2><p>Requests that require human review will appear here.</p><Link href="/security" className="text-link">Review security policies →</Link></section>}
    </section>
    <section className="panel resolved-approvals"><div className="panel-heading"><div><p className="eyebrow">DECISION HISTORY</p><h2>Recently resolved</h2></div></div>
      {resolved.length ? <div className="decision-list">{resolved.map((request: { id: string; action: string; agent_name: string | null; resolver_name: string | null; status: string; resolved_at: Date }) => <div className="decision-row" key={request.id}><span className={`decision-pill ${request.status === "approved" ? "ALLOW" : "BLOCK"}`}>{request.status}</span><div><strong>{request.action}</strong><small>{request.agent_name ?? "Unknown agent"} · decided by {request.resolver_name ?? "Workspace member"}</small></div><time>{new Date(request.resolved_at).toLocaleString()}</time></div>)}</div> : <p className="panel-empty">No approval decisions have been recorded yet.</p>}
    </section>
  </div></WorkspaceAppShell>;
}
