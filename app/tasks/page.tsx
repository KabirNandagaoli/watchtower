import Link from "next/link";
import { Icon } from "@/components/icon";
import { WorkspaceAppShell } from "@/components/workspace-app-shell";
import { listTasks } from "@/lib/task-service";
import { requireWorkspaceContext } from "@/lib/workspace-context";

const readable = (value: string) => value.replaceAll("_", " ");

export default async function TasksPage() {
  const { context, session } = await requireWorkspaceContext();
  const tasks = await listTasks(context);
  return <WorkspaceAppShell context={context} session={session} activeSection="Tasks"><div className="management-page">
    <div className="management-heading"><div><p className="eyebrow">WORKSPACE OPERATIONS</p><h1>Tasks</h1><p className="page-subtitle">Plan work and track its status across your agents.</p></div><Link href="/tasks/new" className="button button-primary"><Icon name="plus" size={16}/> New task</Link></div>
    {tasks.length ? <div className="task-list panel">{tasks.map((task) => <Link className="task-row" href={`/tasks/${task.id}`} key={task.id}>
      <span className={`task-marker ${task.status === "completed" ? "blue-marker" : task.status === "failed" ? "red-marker" : "amber-marker"}`}><Icon name={task.status === "completed" ? "check" : "tasks"} size={15}/></span>
      <span className="task-row-copy"><strong>{task.title}</strong><small>{task.agent_name} <i>·</i> {new Date(task.updated_at).toLocaleDateString()}</small></span>
      <span className={`status-pill ${task.status}`}>{readable(task.status)}</span><span className={`priority-pill ${task.priority}`}>{task.priority}</span>
    </Link>)}</div> : <section className="empty-state panel"><span className="empty-icon"><Icon name="tasks" size={20}/></span><h2>No tasks yet</h2><p>Create a task and assign it to an agent in this workspace.</p><Link className="button button-primary" href="/tasks/new"><Icon name="plus" size={16}/> Create a task</Link></section>}
  </div></WorkspaceAppShell>;
}
