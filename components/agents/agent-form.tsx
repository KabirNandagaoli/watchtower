import { createAgentAction, updateAgentAction } from "@/app/agents/actions";
import type { Agent } from "@/lib/agent-service";

export function AgentForm({ agent, error }: { agent?: Agent; error?: string }) {
  const action = agent ? updateAgentAction : createAgentAction;
  return <form action={action} className="record-form panel">
    {agent && <input type="hidden" name="id" value={agent.id}/>}
    {error && <p className="form-error">Please check the fields and try again.</p>}
    <label>Agent name<input name="name" required maxLength={100} defaultValue={agent?.name} placeholder="e.g. Research assistant"/></label>
    <label>Description <span>Optional</span><textarea name="description" rows={3} maxLength={1000} defaultValue={agent?.description} placeholder="A short summary of what this agent does."/></label>
    <label>Purpose <span>Optional</span><textarea name="purpose" rows={3} maxLength={2000} defaultValue={agent?.purpose} placeholder="The outcome this agent is designed to support."/></label>
    <label>Instructions <span>Optional</span><textarea name="instructions" rows={6} maxLength={12000} defaultValue={agent?.instructions} placeholder="Guidance for how this agent should approach future tasks."/></label>
    <label>Status<select name="status" defaultValue={agent?.status ?? "active"}><option value="active">Active</option><option value="paused">Paused</option><option value="archived">Archived</option></select></label>
    <div className="form-actions"><a className="button button-secondary" href={agent ? `/agents/${agent.id}` : "/agents"}>Cancel</a><button className="button button-primary" type="submit">{agent ? "Save changes" : "Create agent"}</button></div>
  </form>;
}
