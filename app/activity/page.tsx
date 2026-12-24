import Link from "next/link";
import { ActivityList } from "@/components/activity/activity-list";
import { WorkspaceAppShell } from "@/components/workspace-app-shell";
import { getActivityFilterOptions, listWorkspaceActivity } from "@/lib/activity-service";
import { requireWorkspaceContext } from "@/lib/workspace-context";

type Query = { from?: string; to?: string; agentId?: string; taskId?: string; eventType?: string };

export default async function ActivityPage({ searchParams }: { searchParams: Promise<Query> }) {
  const [{ context, session }, filters] = await Promise.all([requireWorkspaceContext(), searchParams]);
  const [options, events] = await Promise.all([getActivityFilterOptions(context), listWorkspaceActivity(context, filters)]);
  const hasFilters = Object.values(filters).some(Boolean);
  return <WorkspaceAppShell context={context} session={session} activeSection="Activity"><div className="management-page activity-page">
    <div className="management-heading"><div><p className="eyebrow">WORKSPACE AUDIT TRAIL</p><h1>Activity</h1><p className="page-subtitle">A timeline of recorded agent, task, security, and approval events.</p></div><span className="activity-count">{events.length}{events.length === 100 ? "+" : ""} events</span></div>
    <form className="activity-filters panel" method="get" action="/activity">
      <label>From<input type="date" name="from" defaultValue={filters.from}/></label>
      <label>To<input type="date" name="to" defaultValue={filters.to}/></label>
      <label>Agent<select name="agentId" defaultValue={filters.agentId ?? ""}><option value="">All agents</option>{options.agents.map((agent) => <option key={agent.id} value={agent.id}>{agent.name}</option>)}</select></label>
      <label>Task<select name="taskId" defaultValue={filters.taskId ?? ""}><option value="">All tasks</option>{options.tasks.map((task) => <option key={task.id} value={task.id}>{task.title} · {task.agent_name}</option>)}</select></label>
      <label>Event type<select name="eventType" defaultValue={filters.eventType ?? ""}><option value="">All event types</option>{options.eventTypes.map((eventType) => <option key={eventType} value={eventType}>{eventType.replaceAll(".", " · ")}</option>)}</select></label>
      <div className="activity-filter-actions"><button className="button button-primary" type="submit">Filter activity</button>{hasFilters && <Link href="/activity" className="filter-reset">Clear</Link>}</div>
    </form>
    <section className="panel activity-feed-panel"><div className="panel-heading"><div><p className="eyebrow">RECENT EVENTS</p><h2>{hasFilters ? "Filtered activity" : "All workspace activity"}</h2></div></div><ActivityList events={events} emptyLabel={hasFilters ? "No recorded events match these filters." : "No activity yet. Agent, task, security, and approval events will appear here."}/></section>
    {events.length >= 100 && <p className="activity-limit-note">Showing the latest 100 matches. Narrow the date range to explore older activity.</p>}
  </div></WorkspaceAppShell>;
}
