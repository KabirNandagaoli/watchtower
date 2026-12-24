import { createToolAction, updateToolAction } from "@/app/integrations/actions";
import type { WorkspaceTool } from "@/lib/integrations/tool-service";

export function ToolForm({ tool, error }: { tool?: WorkspaceTool; error?: string }) {
  return <form action={tool ? updateToolAction : createToolAction} className="record-form panel">
    {tool && <input type="hidden" name="id" value={tool.id}/>}
    {error && <p className="form-error">Review the tool details and configuration, then try again.</p>}
    <label>Tool name<input name="name" required maxLength={100} defaultValue={tool?.name} placeholder="e.g. Internal search"/></label>
    <label>Description<textarea name="description" rows={3} maxLength={2000} defaultValue={tool?.description} placeholder="What this tool will connect to."/></label>
    <label>Adapter<select name="adapterId" defaultValue={tool?.adapterId ?? "custom"}><option value="custom">Custom external tool</option></select></label>
    <label>Configuration <span>Optional JSON. Do not include credentials or secrets.</span><textarea className="json-input" name="configuration" rows={9} defaultValue={JSON.stringify(tool?.configuration ?? {}, null, 2)} spellCheck={false}/></label>
    <p className="tool-form-note">This registers configuration only. Tool connection checks and execution are not available yet.</p>
    <div className="form-actions"><a href={tool ? "/integrations" : "/integrations"} className="button button-secondary">Cancel</a><button className="button button-primary" type="submit">{tool ? "Save tool" : "Register tool"}</button></div>
  </form>;
}
