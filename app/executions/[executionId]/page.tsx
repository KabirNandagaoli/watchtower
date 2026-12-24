import Link from "next/link";
import { notFound } from "next/navigation";
import { WorkspaceAppShell } from "@/components/workspace-app-shell";
import { cancelExecutionAction, resumeExecutionAction } from "@/app/executions/actions";
import { getExecution } from "@/lib/execution-service";
import { requireWorkspaceContext } from "@/lib/workspace-context";

const humanize = (value: string) => value.replaceAll("_", " ");

export default async function ExecutionDetailPage({ params }: { params: Promise<{ executionId: string }> }) {
  const [{ context, session }, { executionId }] = await Promise.all([requireWorkspaceContext(), params]);
  const result = await getExecution(context, executionId);
  if (!result) notFound();
  const { execution, actions } = result as { execution: { id: string; status: string; error: string | null; result: string | null; provider: string; model: string; created_at: Date; started_at: Date; finished_at: Date | null; agent_id: string; agent_name: string; task_id: string; task_title: string }; actions: { id: string; sequence: number; tool_name: string; action: string; arguments: unknown; status: string; result: unknown; created_at: Date; decision: string | null; reason: string | null; approval_id: string | null; approval_status: string | null; approval_comment: string | null; resolved_at: Date | null; resolver_name: string | null }[] };
  const latest = actions.at(-1);
  return <WorkspaceAppShell context={context} session={session} activeSection="Executions"><div className="management-page narrow-page">
    <Link href="/executions" className="back-link">← All executions</Link>
    <section className="panel profile-card execution-detail"><div className="profile-heading"><div><p className="eyebrow">AGENT EXECUTION</p><h1>{execution.task_title}</h1><p>Run by <Link className="inline-link" href={`/agents/${execution.agent_id}`}>{execution.agent_name}</Link></p></div><span className={`status-pill ${execution.status}`}>{humanize(execution.status)}</span></div>
      <div className="profile-meta"><span><strong>Task</strong><Link className="inline-link" href={`/tasks/${execution.task_id}`}>{execution.task_title}</Link></span><span><strong>Model</strong>{execution.provider} · {execution.model}</span><span><strong>Started</strong>{new Date(execution.started_at).toLocaleString()}</span></div>
      {execution.error && <p className="form-error execution-error">{execution.error}</p>}
      {execution.status === "awaiting_approval" && latest?.approval_status === "approved" && <form action={resumeExecutionAction} className="execution-controls"><input type="hidden" name="id" value={execution.id}/><p className="page-subtitle">Approved. Resume to re-check the latest workspace policy before the action runs.</p><button className="button button-primary" type="submit">Resume execution</button></form>}
      {(["running", "awaiting_approval"].includes(execution.status)) && <form action={cancelExecutionAction} className="execution-controls"><input type="hidden" name="id" value={execution.id}/><button className="button button-danger" type="submit">Cancel execution</button></form>}
    </section>
    <section className="panel related-panel"><div className="panel-heading"><div><p className="eyebrow">PROPOSED ACTIONS</p><h2>Authorization and approvals</h2></div></div>
      {actions.length ? <ol className="history-list">{actions.map((action) => <li key={action.id}><span className="history-dot"/><div className="execution-action"><strong>{action.tool_name} <span className={`status-pill ${action.status}`}>{humanize(action.status)}</span></strong><small>Policy action: {action.action} · Decision: {action.decision ?? "pending"}{action.reason ? ` (${action.reason.replaceAll("_", " ")})` : ""}</small><pre>{JSON.stringify(action.arguments, null, 2)}</pre>{action.approval_id && <small>Approval: {action.approval_status ?? "pending"}{action.resolver_name ? ` by ${action.resolver_name}` : ""}{action.resolved_at ? ` · ${new Date(action.resolved_at).toLocaleString()}` : ""}{action.approval_comment ? ` · ${action.approval_comment}` : ""}</small>}{action.result ? <small>Result: {JSON.stringify(action.result)}</small> : null}</div></li>)}</ol> : <p className="panel-empty">This run did not request a tool action.</p>}
    </section>
    <section className="panel related-panel"><div className="panel-heading"><div><p className="eyebrow">FINAL RESULT</p><h2>{execution.status === "succeeded" ? "Task summary" : "Run status"}</h2></div></div>{execution.result ? <p className="execution-result preserve-lines">{execution.result}</p> : <p className="panel-empty">The agent has not produced a final result.</p>}</section>
  </div></WorkspaceAppShell>;
}
