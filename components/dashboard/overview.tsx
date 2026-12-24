import Link from "next/link";
import { Icon } from "@/components/icon";
import type { Agent } from "@/lib/agent-service";
import type { Task } from "@/lib/task-service";
import type { getSecuritySummary } from "@/lib/security-service";
import type { getWorkspaceActivityAnalytics, listWorkspaceActivity } from "@/lib/activity-service";
import { ActivityList } from "@/components/activity/activity-list";

type Counts = { agents: number; activeAgents: number; tasks: number; openTasks: number; inProgress: number };
const readable = (value: string) => value.replaceAll("_", " ");

type SecuritySummary = Awaited<ReturnType<typeof getSecuritySummary>>;
type DailyActivity = Awaited<ReturnType<typeof getWorkspaceActivityAnalytics>>;
type RecentActivity = Awaited<ReturnType<typeof listWorkspaceActivity>>;
type PendingApproval = { id: string; action: string; agent_name: string | null; created_at: Date };

export function Overview({ firstName, workspaceName, counts, agents, tasks, securitySummary, approvals, dailyActivity, recentActivity }: { firstName: string; workspaceName: string; counts: Counts; agents: Agent[]; tasks: Task[]; securitySummary: SecuritySummary; approvals: PendingApproval[]; dailyActivity: DailyActivity; recentActivity: RecentActivity }) {
  const today = new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" }).toUpperCase();
  const metrics = [
    { label: "Active agents", value: counts.activeAgents, note: `${counts.agents} total in this workspace`, icon: "agents" as const, tone: "blue" },
    { label: "Open tasks", value: counts.openTasks, note: `${counts.tasks} total tasks`, icon: "tasks" as const, tone: "violet" },
    { label: "Pending approvals", value: securitySummary.pendingApprovals, note: "Requests that need your review", icon: "approvals" as const, tone: "amber" },
  ];
  return <div id="overview" className="overview-page">
    <div className="welcome-row">
      <div><p className="eyebrow">{today} <span className="eyebrow-dot">·</span> {workspaceName.toUpperCase()}</p><h1>Good morning, {firstName}<span className="wave">.</span></h1><p className="page-subtitle">Here’s what’s happening across your AI operations.</p></div>
      <Link className="button button-primary" href="/agents/new"><Icon name="plus" size={17}/> Create an agent</Link>
    </div>

    <section className="metric-grid" aria-label="Workspace summary">
      {metrics.map((metric) => <article className="metric-card" key={metric.label}>
        <div className="metric-top"><span className="metric-label">{metric.label}</span><span className={`metric-icon ${metric.tone}`}><Icon name={metric.icon} size={17}/></span></div>
        <div className="metric-value">{String(metric.value).padStart(2, "0")}</div><div className="metric-note">{metric.note}</div>
      </article>)}
    </section>

    <section className="content-grid">
      <article className="panel activity-panel" id="activity">
        <div className="panel-heading"><div><p className="eyebrow">WORKSPACE AUDIT TRAIL</p><h2>Recent activity</h2></div><Link className="text-link" href="/activity">View all <Icon name="arrow" size={15}/></Link></div>
        <ActivityList events={recentActivity} emptyLabel="Workspace changes will appear here as they are recorded."/>
      </article>
      <article className="panel attention-panel" id="approvals">
        <div className="panel-heading"><div><p className="eyebrow">A MOMENT FOR YOU</p><h2>Needs your attention</h2></div><span className="attention-count">{securitySummary.pendingApprovals}</span></div>
        {approvals.length ? approvals.map((approval) => <Link className="approval-card" href="/approvals" key={approval.id}><span className="approval-icon"><Icon name="approvals" size={17}/></span><div className="approval-copy"><strong>{approval.action}</strong><span>{approval.agent_name ?? "Agent"} · <i>{new Date(approval.created_at).toLocaleDateString()}</i></span></div><span className="approval-arrow"><Icon name="arrow" size={16}/></span></Link>) : <div className="approval-empty"><span className="approval-icon"><Icon name="check" size={17}/></span><div className="approval-copy"><strong>No pending approvals</strong><span>Requests requiring review appear here.</span></div></div>}
        <Link className="panel-footer-link" href="/approvals">Open approval center <Icon name="arrow" size={14}/></Link>
      </article>
    </section>

    <section className="panel analytics-panel"><div className="panel-heading"><div><p className="eyebrow">WORKSPACE ANALYTICS</p><h2>Recorded activity · last 7 days</h2></div><Link className="text-link" href="/activity">Explore activity <Icon name="arrow" size={15}/></Link></div>
      {dailyActivity.some((day) => day.total > 0) ? <div className="analytics-chart" role="img" aria-label="Daily workspace event totals over the last seven days">{dailyActivity.map((day) => {
        const max = Math.max(1, ...dailyActivity.map((item) => item.total));
        const dayDate = new Date(`${day.day}T12:00:00`);
        return <div className="analytics-day" key={day.day}><strong>{day.total}</strong><div className="analytics-track"><span style={{ height: `${Math.max(day.total ? 5 : 0, day.total / max * 100)}%` }}/></div><small>{dayDate.toLocaleDateString("en-US", { weekday: "short" })}</small><span className="analytics-breakdown">{day.tasks} tasks · {day.agents} agents · {day.security} security</span></div>;
      })}</div> : <p className="panel-empty">No workspace events were recorded in the last seven days.</p>}
    </section>

    <section className="bottom-grid">
      <article className="panel getting-started" id="workspaces">
        <div className="getting-copy"><span className="sparkle-orb"><Icon name="spark" size={20}/></span><div><p className="eyebrow">A THOUGHTFUL FIRST STEP</p><h2>{counts.agents ? "Build a little more momentum." : "Make your first agent yours."}</h2><p>{counts.agents ? "Create a task to give your agents a clear next step." : "Give an agent a purpose and clear instructions."}</p></div></div>
        <Link className="button button-secondary" href={counts.agents ? "/tasks/new" : "/agents/new"}>{counts.agents ? "Create a task" : "Create an agent"} <Icon name="arrow" size={15}/></Link>
      </article>
      <article className="panel security-summary" id="security">
        <div className="security-heading"><span className="security-icon"><Icon name="security" size={18}/></span><div><p className="eyebrow">WORKSPACE SECURITY</p><h2>{securitySummary.policies} policies configured</h2></div></div>
        <div className="security-status"><span className="status-check"><Icon name="check" size={13}/></span>{securitySummary.count} authorization decisions<span className="security-link"><Link href="/security">Open security <Icon name="arrow" size={14}/></Link></span></div>
      </article>
    </section>
    <section className="preview-grid">
      <article className="panel preview-panel" id="agents"><div className="panel-heading"><div><p className="eyebrow">YOUR TEAM, AT A GLANCE</p><h2>Agents</h2></div><Link className="text-link" href="/agents">View all <Icon name="arrow" size={15}/></Link></div>
        {agents.length ? agents.slice(0, 3).map((agent) => <Link className="preview-row" href={`/agents/${agent.id}`} key={agent.id}><span className="agent-avatar lavender">{agent.name.slice(0, 2).toUpperCase()}</span><span className="preview-name">{agent.name}</span><span className={`status-pill ${agent.status}`}>{agent.status}</span></Link>) : <p className="panel-empty">No agents in this workspace yet. <Link href="/agents/new">Create one</Link>.</p>}
      </article>
      <article className="panel preview-panel" id="tasks"><div className="panel-heading"><div><p className="eyebrow">WORK IN MOTION</p><h2>Tasks</h2></div><Link className="text-link" href="/tasks">View all <Icon name="arrow" size={15}/></Link></div>
        {tasks.length ? tasks.slice(0, 3).map((task) => <Link className="preview-row" href={`/tasks/${task.id}`} key={task.id}><span className={`task-marker ${task.status === "completed" ? "blue-marker" : "amber-marker"}`}><Icon name={task.status === "completed" ? "check" : "tasks"} size={15}/></span><span className="preview-task"><strong>{task.title}</strong><small>{task.agent_name} <i>·</i> {readable(task.status)}</small></span></Link>) : <p className="panel-empty">No tasks yet. <Link href="/tasks/new">Create a task</Link>.</p>}
      </article>
    </section>
  </div>;
}
