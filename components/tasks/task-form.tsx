import { createTaskAction } from "@/app/agents/actions";
import type { Agent } from "@/lib/agent-service";

export function TaskForm({ agents, error, defaultAgentId }: { agents: Agent[]; error?: string; defaultAgentId?: string }) {
  return <form action={createTaskAction} className="record-form panel">
    {error && <p className="form-error">Choose an available agent and check the task fields.</p>}
    <label>Task title<input name="title" required maxLength={180} placeholder="e.g. Summarize customer feedback"/></label>
    <label>Assign to<select name="agentId" required defaultValue={defaultAgentId ?? ""}><option value="" disabled>Select an agent</option>{agents.map((agent) => <option key={agent.id} value={agent.id}>{agent.name} · {agent.status}</option>)}</select></label>
    <label>Description <span>Optional</span><textarea name="description" rows={3} maxLength={4000} placeholder="Add context for this task."/></label>
    <label>Instructions <span>Optional</span><textarea name="instructions" rows={5} maxLength={12000} placeholder="Specific steps or requirements for the assigned agent."/></label>
    <label>Priority<select name="priority" defaultValue="normal"><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option><option value="urgent">Urgent</option></select></label>
    <div className="form-actions"><a className="button button-secondary" href="/tasks">Cancel</a><button className="button button-primary" type="submit">Create task</button></div>
  </form>;
}
