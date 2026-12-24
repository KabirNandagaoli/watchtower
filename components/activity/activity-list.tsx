type ActivityRecord = { id: string; event_type: string; entity_type: string | null; payload: Record<string, unknown>; created_at: Date; actor_name: string | null; agent_name: string | null; task_title: string | null };

const labels: Record<string, string> = {
  "agent.created": "Agent created", "agent.updated": "Agent updated", "agent.deleted": "Agent deleted",
  "task.created": "Task created", "task.updated": "Task updated", "task.status_changed": "Task status changed",
  "security.authorization_decided": "Authorization decision", "security.policy.created": "Policy created",
  "security.policy.updated": "Policy updated", "security.policy.deleted": "Policy deleted",
  "security.policy.assigned": "Policy assigned", "security.policy.unassigned": "Policy unassigned",
  "security.approval.approved": "Approval approved", "security.approval.rejected": "Approval rejected",
};

export function ActivityList({ events, emptyLabel = "No activity recorded yet." }: { events: ActivityRecord[]; emptyLabel?: string }) {
  if (!events.length) return <div className="activity-empty">{emptyLabel}</div>;
  return <div className="event-list">{events.map((event) => {
    const decision = typeof event.payload.decision === "string" ? event.payload.decision : null;
    const status = typeof event.payload.toStatus === "string" ? event.payload.toStatus.replaceAll("_", " ") : null;
    const subject = event.task_title ?? event.agent_name ?? (typeof event.payload.name === "string" ? event.payload.name : null);
    return <article className="event-row" key={event.id}><span className={`event-mark ${event.event_type.startsWith("security.") ? "security-mark" : event.entity_type === "task" ? "task-mark" : "agent-mark"}`}/><div className="event-copy"><strong>{labels[event.event_type] ?? event.event_type.replaceAll(".", " ").replaceAll("_", " ")}{subject ? <span> · {subject}</span> : null}</strong><small>{event.actor_name ?? "Workspace member"}{status ? ` · ${status}` : decision ? ` · ${decision}` : ""}</small></div><time dateTime={new Date(event.created_at).toISOString()}>{new Date(event.created_at).toLocaleString()}</time></article>;
  })}</div>;
}
