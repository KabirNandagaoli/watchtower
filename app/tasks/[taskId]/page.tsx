import Link from "next/link";
import { notFound } from "next/navigation";
import { updateTaskStatusAction } from "@/app/agents/actions";
import { WorkspaceAppShell } from "@/components/workspace-app-shell";
import { getTask } from "@/lib/task-service";
import { requireWorkspaceContext } from "@/lib/workspace-context";
import { startExecutionAction } from "@/app/executions/actions";

const readable = (value: string) => value.replaceAll("_", " ");

export default async function TaskDetailPage({ params, searchParams }: { params: Promise<{ taskId: string }>; searchParams: Promise<{ executionError?: string }> }) {
  const [{ context, session }, { taskId }, query] = await Promise.all([requireWorkspaceContext(), params, searchParams]);
  const result = await getTask(context, taskId);
  if (!result) notFound();
  const { task, history } = result;
  return <WorkspaceAppShell context={context} session={session} activeSection="Tasks"><div className="management-page narrow-page">
    <Link href="/tasks" className="back-link">← All tasks</Link>
    <section className="profile-card panel task-detail"><div className="profile-heading"><div><p className="eyebrow">TASK DETAILS</p><h1>{task.title}</h1><p className="page-subtitle">Assigned to <Link className="inline-link" href={`/agents/${task.agentId}`}>{task.agent_name}</Link></p></div><span className={`status-pill ${task.status}`}>{readable(task.status)}</span></div>
      <div className="profile-meta"><span><strong>Priority</strong><span className={`priority-pill ${task.priority}`}>{task.priority}</span></span><span><strong>Created</strong>{new Date(task.created_at).toLocaleString()}</span><span><strong>Updated</strong>{new Date(task.updated_at).toLocaleString()}</span></div>
      <div className="detail-section"><p className="eyebrow">DESCRIPTION</p><p>{task.description || "No description added."}</p></div>
      <div className="detail-section"><p className="eyebrow">INSTRUCTIONS</p><p className="preserve-lines">{task.instructions || "No instructions added."}</p></div>
      {query.executionError && <p className="form-error execution-error">{query.executionError}</p>}
      {task.status === "pending" && <form action={startExecutionAction} className="execution-start"><input type="hidden" name="agentId" value={task.agentId}/><input type="hidden" name="taskId" value={task.id}/><button className="button button-primary" type="submit">Start controlled execution <span>→</span></button><small>Uses the active agent policy and connected BYOK provider.</small></form>}
      <form action={updateTaskStatusAction} className="status-update-form"><input type="hidden" name="id" value={task.id}/><label>Update status<select name="status" defaultValue={task.status}><option value="draft">Draft</option><option value="pending">Pending</option><option value="in_progress">In progress</option><option value="completed">Completed</option><option value="failed">Failed</option></select></label><button className="button button-secondary" type="submit">Save status</button></form>
    </section>
    <section className="panel related-panel"><div className="panel-heading"><div><p className="eyebrow">TASK HISTORY</p><h2>Updates</h2></div></div>
      {history.length ? <ol className="history-list">{history.map((entry: { change_type: string; from_status: string | null; to_status: string | null; actor_name: string | null; created_at: Date; details: unknown }, index: number) => <li key={`${entry.created_at}-${index}`}><span className="history-dot"/><div><strong>{entry.change_type === "created" ? "Task created" : entry.change_type === "status_changed" ? `Status changed from ${readable(entry.from_status ?? "")} to ${readable(entry.to_status ?? "")}` : "Task updated"}</strong><small>{entry.actor_name ?? "Workspace member"} · {new Date(entry.created_at).toLocaleString()}</small></div></li>)}</ol> : <p className="page-subtitle">No updates have been recorded.</p>}
    </section>
  </div></WorkspaceAppShell>;
}
