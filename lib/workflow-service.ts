import { workspaceScopedService } from "@/lib/db-scope";
import "server-only";
import { db } from "@/lib/db";
import { authorizeWorkspaceMember, type WorkspaceContext } from "@/lib/workspace-access";
import { writeWorkspaceEvent } from "@/lib/workspace-records";
import { evaluateAgentAction, resolveApprovalRequest } from "@/lib/security-service";
import { cancelExecution, startAgentExecution } from "@/lib/execution-service";
import { enforceRateLimit, RateLimitExceeded } from "@/lib/rate-limit";
import { validateWorkflowDefinition, traverseWorkflow, type WorkflowDefinition, type WorkflowNode } from "@/lib/workflow-schema";
import { randomUUID } from "node:crypto";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export class WorkflowValidationError extends Error { constructor(message: string) { super(message); this.name = "WorkflowValidationError"; } }
type AgentRunner = typeof startAgentExecution;

async function verifyNodeReferences(context: WorkspaceContext, definition: WorkflowDefinition, publishing: boolean) {
  for (const node of definition.nodes) {
    if (node.type === "agent" && typeof node.config.agentId === "string" && uuid.test(node.config.agentId)) {
      const result = await db.query("SELECT 1 FROM agents WHERE workspace_id=$1 AND id=$2 AND status='active'", [context.workspaceId, node.config.agentId]);
      if (!result.rowCount) throw new WorkflowValidationError(`The selected agent for “${node.title}” is unavailable in this workspace.`);
    }
    if (node.type === "tool" && typeof node.config.toolId === "string" && uuid.test(node.config.toolId)) {
      const result = await db.query("SELECT 1 FROM workspace_tools WHERE workspace_id=$1 AND id=$2 AND connection_status<>'disconnected'", [context.workspaceId, node.config.toolId]);
      if (!result.rowCount) throw new WorkflowValidationError(`The selected integration for “${node.title}” is unavailable in this workspace.`);
    }
    if (publishing && node.type === "approval" && typeof node.config.action === "string" && !/^[a-z][a-z0-9_.:-]{0,99}$/.test(node.config.action)) throw new WorkflowValidationError("Approval action configuration is invalid.");
  }
}

function requireValidDefinition(definition: unknown, publishing = false): asserts definition is WorkflowDefinition {
  const result = validateWorkflowDefinition(definition, publishing);
  if (result.errors.length) throw new WorkflowValidationError(result.errors.join(" "));
  if (Buffer.byteLength(JSON.stringify(definition), "utf8") > 65536) throw new WorkflowValidationError("Workflow definitions must be 64 KB or smaller.");
}

async function listWorkflowsImpl(context: WorkspaceContext) {
  await authorizeWorkspaceMember(context.userId, context.workspaceId);
  const result = await db.query(`SELECT w.id,w.name,w.description,w.status,w.version,w.created_at,w.updated_at,w.published_at,
    (SELECT count(*)::int FROM automations a WHERE a.workspace_id=w.workspace_id AND a.workflow_id=w.id) AS automation_count
    FROM workflows w WHERE w.workspace_id=$1 ORDER BY w.updated_at DESC LIMIT 200`, [context.workspaceId]);
  return result.rows;
}

async function getWorkflowImpl(context: WorkspaceContext, workflowId: string) {
  await authorizeWorkspaceMember(context.userId, context.workspaceId);
  if (!uuid.test(workflowId)) return null;
  const result = await db.query("SELECT * FROM workflows WHERE workspace_id=$1 AND id=$2", [context.workspaceId, workflowId]);
  return result.rows[0] ?? null;
}

async function saveWorkflowImpl(context: WorkspaceContext, input: { id?: string; name: string; description: string; definition: unknown }) {
  await authorizeWorkspaceMember(context.userId, context.workspaceId);
  const name = input.name.trim(); const description = input.description.trim();
  if (!name || name.length > 120 || description.length > 1000) throw new WorkflowValidationError("Workflow name or description is invalid.");
  requireValidDefinition(input.definition);
  await verifyNodeReferences(context, input.definition, false);
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    if (input.id) {
      if (!uuid.test(input.id)) throw new WorkflowValidationError("Workflow identifier is invalid.");
      const result = await client.query<{ id: string }>(`UPDATE workflows SET name=$3,description=$4,definition=$5::jsonb,
        version=version+1,status='draft',updated_by=$6,updated_at=now(),published_at=NULL
        WHERE workspace_id=$1 AND id=$2 RETURNING id`, [context.workspaceId,input.id,name,description,JSON.stringify(input.definition),context.userId]);
      if (!result.rowCount) { await client.query("ROLLBACK"); return null; }
      await client.query("UPDATE automations SET status='paused',updated_at=now() WHERE workspace_id=$1 AND workflow_id=$2 AND status='active'", [context.workspaceId,input.id]);
      await writeWorkspaceEvent(client,context,{eventType:"workflow.updated",entityType:"workflow",entityId:input.id,payload:{name,version:"incremented"}});
      await client.query("COMMIT");
      return input.id;
    }
    const result = await client.query<{ id: string }>(`INSERT INTO workflows(workspace_id,name,description,definition,created_by,updated_by)
      VALUES($1,$2,$3,$4::jsonb,$5,$5) RETURNING id`, [context.workspaceId,name,description,JSON.stringify(input.definition),context.userId]);
    const id = result.rows[0].id;
    await writeWorkspaceEvent(client,context,{eventType:"workflow.created",entityType:"workflow",entityId:id,payload:{name,status:"draft"}});
    await client.query("COMMIT");
    return id;
  } catch(error) { await client.query("ROLLBACK"); throw error; }
  finally { client.release(); }
}

async function publishWorkflowImpl(context: WorkspaceContext, workflowId: string) {
  await authorizeWorkspaceMember(context.userId, context.workspaceId);
  const row = await getWorkflow(context,workflowId);
  if (!row || row.status === "archived") return false;
  requireValidDefinition(row.definition,true);
  await verifyNodeReferences(context,row.definition,true);
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const result = await client.query("UPDATE workflows SET status='published',published_at=now(),updated_by=$3,updated_at=now() WHERE workspace_id=$1 AND id=$2 AND version=$4 AND status<>'archived'",[context.workspaceId,workflowId,context.userId,row.version]);
    if (!result.rowCount) { await client.query("ROLLBACK"); return false; }
    await writeWorkspaceEvent(client,context,{eventType:"workflow.published",entityType:"workflow",entityId:workflowId,payload:{version:row.version}});
    await client.query("COMMIT");
    return true;
  } catch(error) { await client.query("ROLLBACK"); throw error; }
  finally { client.release(); }
}

async function setWorkflowArchivedImpl(context: WorkspaceContext, workflowId: string, archived: boolean) {
  await authorizeWorkspaceMember(context.userId,context.workspaceId);
  const status=archived?"archived":"draft";
  const result=await db.query("UPDATE workflows SET status=$3,updated_by=$4,updated_at=now() WHERE workspace_id=$1 AND id=$2 RETURNING name",[context.workspaceId,workflowId,status,context.userId]);
  if(!result.rowCount)return false;
  if(archived) await db.query("UPDATE automations SET status='paused',updated_at=now() WHERE workspace_id=$1 AND workflow_id=$2",[context.workspaceId,workflowId]);
  await db.query("INSERT INTO workspace_events(workspace_id,actor_user_id,event_type,entity_type,entity_id,payload) VALUES($1,$2,$3,'workflow',$4,$5::jsonb)",[context.workspaceId,context.userId,archived?"workflow.archived":"workflow.draft_restored",workflowId,JSON.stringify({name:result.rows[0].name})]);
  return true;
}

async function createAutomationImpl(context: WorkspaceContext, workflowId: string, name: string) {
  await authorizeWorkspaceMember(context.userId,context.workspaceId);
  const cleanName=name.trim();
  if(!cleanName||cleanName.length>120)throw new WorkflowValidationError("Automation name must be 1–120 characters.");
  const workflow=await getWorkflow(context,workflowId);
  if(!workflow||workflow.status!=="published")throw new WorkflowValidationError("Publish this workflow before creating an automation.");
  requireValidDefinition(workflow.definition,true);
  await verifyNodeReferences(context,workflow.definition,true);
  const nodes=(workflow.definition as WorkflowDefinition).nodes;
  if(nodes.some((node)=>node.type==="tool"))throw new WorkflowValidationError("Registered external tools can be placed in workflows, but no external tool runtime is enabled. Remove tool steps before creating an automation.");
  const agent=nodes.find((node)=>node.type==="agent")!;
  if(nodes.filter((node)=>node.type==="approval").length>1)throw new WorkflowValidationError("A manual automation supports one approval checkpoint.");
  const path=nodes;
  const approval=nodes.find((node)=>node.type==="approval");
  if(approval&&path.indexOf(approval)>path.indexOf(agent))throw new WorkflowValidationError("Approval checkpoints must appear before the agent step.");
  const created=await db.query<{id:string}>(`INSERT INTO automations(workspace_id,workflow_id,name,created_by)
    VALUES($1,$2,$3,$4) RETURNING id`,[context.workspaceId,workflowId,cleanName,context.userId]);
  await db.query("INSERT INTO workspace_events(workspace_id,actor_user_id,event_type,entity_type,entity_id,payload) VALUES($1,$2,'automation.created','automation',$3,$4::jsonb)",[context.workspaceId,context.userId,created.rows[0].id,JSON.stringify({name:cleanName,workflowId})]);
  return created.rows[0].id;
}

async function listAutomationsImpl(context:WorkspaceContext){
  await authorizeWorkspaceMember(context.userId,context.workspaceId);
  const result=await db.query(`SELECT a.id,a.name,a.status,a.trigger_type,a.created_at,a.updated_at,w.id AS workflow_id,w.name AS workflow_name,
    (SELECT count(*)::int FROM automation_runs r WHERE r.workspace_id=a.workspace_id AND r.automation_id=a.id) AS run_count
    FROM automations a JOIN workflows w ON w.workspace_id=a.workspace_id AND w.id=a.workflow_id
    WHERE a.workspace_id=$1 ORDER BY a.created_at DESC LIMIT 200`,[context.workspaceId]);
  return result.rows;
}

async function getAutomationImpl(context:WorkspaceContext,id:string){
  await authorizeWorkspaceMember(context.userId,context.workspaceId);
  if(!uuid.test(id))return null;
  const [automation,runs]=await Promise.all([
    db.query(`SELECT a.*,w.name AS workflow_name,w.status AS workflow_status FROM automations a JOIN workflows w ON w.workspace_id=a.workspace_id AND w.id=a.workflow_id WHERE a.workspace_id=$1 AND a.id=$2`,[context.workspaceId,id]),
    db.query(`SELECT r.*,t.title AS task_title,e.status AS execution_status,e.error AS execution_error FROM automation_runs r JOIN tasks t ON t.workspace_id=r.workspace_id AND t.id=r.task_id LEFT JOIN agent_executions e ON e.workspace_id=r.workspace_id AND e.id=r.execution_id WHERE r.workspace_id=$1 AND r.automation_id=$2 ORDER BY r.created_at DESC LIMIT 100`,[context.workspaceId,id]),
  ]);
  return automation.rows[0]?{automation:automation.rows[0],runs:runs.rows}:null;
}

async function finishRun(context:WorkspaceContext,runId:string,status:"succeeded"|"failed"|"cancelled",message:string){
  const updated=await db.query("UPDATE automation_runs SET status=$3,result=CASE WHEN $3='succeeded' THEN $4 ELSE result END,error=CASE WHEN $3='failed' THEN $4 ELSE NULL END,finished_at=now() WHERE workspace_id=$1 AND id=$2 AND status IN ('queued','running','awaiting_approval') RETURNING id",[context.workspaceId,runId,status,message.slice(0,status==="succeeded"?4000:500)]);
  if(updated.rowCount)await db.query("INSERT INTO workspace_events(workspace_id,actor_user_id,event_type,entity_type,entity_id,payload) VALUES($1,$2,$3,'automation_run',$4,$5::jsonb)",[context.workspaceId,context.userId,`automation.run.${status}`,runId,JSON.stringify({status,message:message.slice(0,180)})]);
}

async function storeAwaitingApproval(context:WorkspaceContext,runId:string,approvalRequestId:string,message:string){
  await db.query("UPDATE automation_runs SET status='awaiting_approval',approval_request_id=$3,error=NULL WHERE workspace_id=$1 AND id=$2 AND status='running'",[context.workspaceId,runId,approvalRequestId]);
  await db.query("INSERT INTO workspace_events(workspace_id,actor_user_id,event_type,entity_type,entity_id,payload) VALUES($1,$2,'automation.run.awaiting_approval','automation_run',$3,$4::jsonb)",[context.workspaceId,context.userId,runId,JSON.stringify({approvalRequestId,message})]);
}

async function executeAgentNode(context:WorkspaceContext,runId:string,definition:WorkflowDefinition,taskId:string,agentRunner:AgentRunner,skipApproval=false){
  try {
  const route=await traverseForRun(context,definition,taskId);
  if(!route.ok){await finishRun(context,runId,"failed",route.error);return;}
  if(route.path.some((node)=>node.type==="tool")){await finishRun(context,runId,"failed","External tool execution is not available. This workflow was not allowed to call a tool.");return;}
  const agentNode=route.path.find((node)=>node.type==="agent");
  if(!agentNode){await finishRun(context,runId,"succeeded","Condition did not match; the agent step was skipped.");return;}
  const approvalNode=route.path.find((node)=>node.type==="approval");
  if(approvalNode&&!skipApproval){
    const decision=await evaluateAgentAction(context,String(agentNode.config.agentId),String(approvalNode.config.action),randomUUID());
    if(decision.decision!=="REVIEW"||!decision.approvalRequestId){await finishRun(context,runId,"failed",decision.decision==="ALLOW"?"Approval step needs a workspace policy that explicitly requires review.":"Approval step was blocked by workspace policy.");return;}
    await storeAwaitingApproval(context,runId,decision.approvalRequestId,"Waiting for a policy-backed approval before starting the agent.");
    return;
  }
  if(approvalNode&&skipApproval){
    const prior=await db.query<{status:string;policy_versions:unknown}>(`SELECT r.status,d.policy_versions FROM automation_runs run
      JOIN approval_requests r ON r.workspace_id=run.workspace_id AND r.id=run.approval_request_id
      JOIN authorization_decisions d ON d.workspace_id=r.workspace_id AND d.id=r.decision_id
      WHERE run.workspace_id=$1 AND run.id=$2`,[context.workspaceId,runId]);
    if(prior.rows[0]?.status!=="approved"){await finishRun(context,runId,"failed","The workflow approval is no longer valid.");return;}
    const recheck=await evaluateAgentAction(context,String(agentNode?.config.agentId),String(approvalNode.config.action),randomUUID(),{createApproval:false});
    if(recheck.decision==="BLOCK"){await finishRun(context,runId,"failed","Current workspace policy blocks this approved workflow action.");return;}
    if(recheck.decision==="REVIEW"){
      const current=await db.query<{policy_versions:unknown}>("SELECT policy_versions FROM authorization_decisions WHERE workspace_id=$1 AND id=$2",[context.workspaceId,recheck.id]);
      if(JSON.stringify(current.rows[0]?.policy_versions)!==JSON.stringify(prior.rows[0]?.policy_versions)){
        const renewed=await evaluateAgentAction(context,String(agentNode?.config.agentId),String(approvalNode.config.action),randomUUID());
        if(renewed.decision!=="REVIEW"||!renewed.approvalRequestId){await finishRun(context,runId,"failed","Workspace policy changed and the action could not be sent for renewed review.");return;}
        await storeAwaitingApproval(context,runId,renewed.approvalRequestId,"Workspace policy changed after the previous approval. A new review is required.");
        return;
      }
    }
  }
  const started=await agentRunner(context,String(agentNode.config.agentId),taskId);
  await attachExecutionResult(context,runId,started);
  } catch {
    await finishRun(context,runId,"failed","The workflow could not complete its authorized agent step.");
  }
}

async function traverseForRun(context:WorkspaceContext,definition:WorkflowDefinition,taskId:string){
  const task=await db.query<{priority:string;status:string;title:string}>("SELECT priority,status,title FROM tasks WHERE workspace_id=$1 AND id=$2",[context.workspaceId,taskId]);
  if(!task.rows[0])return{ok:false as const,error:"Task is unavailable in this workspace."};
  return traverseWorkflow(definition,task.rows[0]);
}

async function attachExecutionResult(context:WorkspaceContext,runId:string,started:Awaited<ReturnType<AgentRunner>>){
  if(!started.executionId){await finishRun(context,runId,"failed",started.message??"The agent execution could not be started.");return;}
  const execution=await db.query<{status:string;result:string|null;error:string|null}>("SELECT status,result,error FROM agent_executions WHERE workspace_id=$1 AND id=$2",[context.workspaceId,started.executionId]);
  if(!execution.rows[0]){await finishRun(context,runId,"failed","The agent execution record could not be verified.");return;}
  const status=execution.rows[0].status;
  await db.query("UPDATE automation_runs SET execution_id=$3,status=$4,result=$5,error=$6,finished_at=CASE WHEN $4 IN ('succeeded','failed','cancelled') THEN now() ELSE NULL END WHERE workspace_id=$1 AND id=$2 AND status IN ('running','awaiting_approval')",[context.workspaceId,runId,started.executionId,status,execution.rows[0].result,status==="failed"?execution.rows[0].error:null]);
  await db.query("INSERT INTO workspace_events(workspace_id,actor_user_id,event_type,entity_type,entity_id,payload) VALUES($1,$2,$3,'automation_run',$4,$5::jsonb)",[context.workspaceId,context.userId,`automation.run.${status}`,runId,JSON.stringify({status,executionId:started.executionId})]);
}

async function startAutomationRunImpl(context:WorkspaceContext,automationId:string,taskId:string,idempotencyKey:string,agentRunner:AgentRunner=startAgentExecution){
  await authorizeWorkspaceMember(context.userId,context.workspaceId);
  try{await enforceRateLimit("automation.run",`${context.workspaceId}:${context.userId}`,20,3600);}catch(error){if(error instanceof RateLimitExceeded)return{ok:false as const,message:error.message};throw error;}
  if(!uuid.test(automationId)||!uuid.test(taskId)||!uuid.test(idempotencyKey)||idempotencyKey.length>120)return{ok:false as const,message:"Automation request is invalid."};
  const client=await db.connect();
  let runId:string;let definition:WorkflowDefinition;let agentId:string;
  try{
    await client.query("BEGIN");
    const selected=await client.query<{workflow_id:string;workflow_version:number;definition:WorkflowDefinition;status:string;workflow_status:string;agent_id:string;task_id:string}>(`SELECT a.workflow_id,w.version AS workflow_version,w.definition,a.status,w.status AS workflow_status,
      (SELECT n->'config'->>'agentId' FROM jsonb_array_elements(w.definition->'nodes') n WHERE n->>'type'='agent' LIMIT 1) AS agent_id,
      t.id AS task_id FROM automations a JOIN workflows w ON w.workspace_id=a.workspace_id AND w.id=a.workflow_id
      JOIN tasks t ON t.workspace_id=a.workspace_id WHERE a.workspace_id=$1 AND a.id=$2 AND t.id=$3 FOR UPDATE OF a`,[context.workspaceId,automationId,taskId]);
    const row=selected.rows[0];
    if(!row||row.status!=="active"||row.workflow_status!=="published"){await client.query("ROLLBACK");return{ok:false as const,message:"Automation is unavailable, paused or its workflow is not published."};}
    requireValidDefinition(row.definition,true);
    if(row.definition.nodes.some((node)=>node.type==="tool")){await client.query("ROLLBACK");return{ok:false as const,message:"This workflow references a tool without an enabled safe runtime. No tool was executed."};}
    if(!uuid.test(row.agent_id)){await client.query("ROLLBACK");return{ok:false as const,message:"Workflow agent configuration is invalid."};}
    if(row.definition.nodes.filter((node)=>node.type==="approval").length>1){await client.query("ROLLBACK");return{ok:false as const,message:"This manual runtime supports one approval checkpoint."};}
    if(row.definition.nodes.some((node)=>node.type==="approval")&&row.definition.nodes.findIndex((node)=>node.type==="approval")>row.definition.nodes.findIndex((node)=>node.type==="agent")){await client.query("ROLLBACK");return{ok:false as const,message:"Approval checkpoints must be before the agent step."};}
    const taskAgent=await client.query<{agent_id:string;status:string}>("SELECT agent_id,status FROM tasks WHERE workspace_id=$1 AND id=$2 FOR SHARE",[context.workspaceId,taskId]);
    if(taskAgent.rows[0]?.agent_id!==row.agent_id||!["pending","draft"].includes(taskAgent.rows[0]?.status)){await client.query("ROLLBACK");return{ok:false as const,message:"Choose an unused task assigned to the workflow agent."};}
    const existing=await client.query<{id:string;status:string}>("SELECT id,status FROM automation_runs WHERE workspace_id=$1 AND automation_id=$2 AND idempotency_key=$3",[context.workspaceId,automationId,idempotencyKey]);
    if(existing.rows[0]){await client.query("COMMIT");return{ok:true as const,runId:existing.rows[0].id,status:existing.rows[0].status,duplicate:true};}
    const inserted=await client.query<{id:string}>(`INSERT INTO automation_runs(workspace_id,automation_id,workflow_id,workflow_version,definition_snapshot,task_id,started_by,status,idempotency_key)
      VALUES($1,$2,$3,$4,$5::jsonb,$6,$7,'running',$8) RETURNING id`,[context.workspaceId,automationId,row.workflow_id,row.workflow_version,JSON.stringify(row.definition),taskId,context.userId,idempotencyKey]);
    runId=inserted.rows[0].id;definition=row.definition;agentId=row.agent_id;
    await writeWorkspaceEvent(client,context,{eventType:"automation.run.started",entityType:"automation_run",entityId:runId,payload:{automationId,workflowId:row.workflow_id,workflowVersion:row.workflow_version,taskId}});
    await client.query("COMMIT");
  }catch(error){await client.query("ROLLBACK");if((error as {code?:string}).code==="23505")return{ok:false as const,message:"This automation already has an active run."};throw error;}
  finally{client.release();}
  const route=await traverseForRun(context,definition!,taskId);
  if(!route.ok){await finishRun(context,runId!,"failed",route.error);return{ok:false as const,runId:runId!,message:route.error};}
  if(route.path.some((node)=>node.type==="tool")){await finishRun(context,runId!,"failed","Registered tool actions have no safe runtime adapter yet.");return{ok:false as const,runId:runId!,message:"Registered tool actions have no safe runtime adapter yet."};}
  const hasAgent=route.path.some((node)=>node.type==="agent");
  if(!hasAgent){await finishRun(context,runId!,"succeeded","Condition did not match; no agent action was needed.");return{ok:true as const,runId:runId!,status:"succeeded"};}
  await executeAgentNode(context,runId!,definition!,taskId,agentRunner);
  const latest=await db.query<{status:string;execution_id:string|null;approval_request_id:string|null}>("SELECT status,execution_id,approval_request_id FROM automation_runs WHERE workspace_id=$1 AND id=$2",[context.workspaceId,runId!]);
  return{ok:!(["failed","cancelled"].includes(latest.rows[0].status)),runId:runId!,status:latest.rows[0].status,executionId:latest.rows[0].execution_id,approvalRequestId:latest.rows[0].approval_request_id};
}

async function resumeAutomationRunImpl(context:WorkspaceContext,runId:string,agentRunner:AgentRunner=startAgentExecution){
  await authorizeWorkspaceMember(context.userId,context.workspaceId);
  const claim=await db.query<{id:string;task_id:string;definition_snapshot:WorkflowDefinition;approval_request_id:string|null}>(`UPDATE automation_runs r SET status='running',error=NULL
    WHERE r.workspace_id=$1 AND r.id=$2 AND r.status='awaiting_approval' AND r.approval_request_id IS NOT NULL
      AND EXISTS(SELECT 1 FROM approval_requests a WHERE a.workspace_id=r.workspace_id AND a.id=r.approval_request_id AND a.status='approved')
    RETURNING r.id,r.task_id,r.definition_snapshot,r.approval_request_id`,[context.workspaceId,runId]);
  if(!claim.rows[0])return{ok:false as const,message:"An approved, pending workflow request is required."};
  const path=await traverseForRun(context,claim.rows[0].definition_snapshot,claim.rows[0].task_id);
  if(!path.ok){await finishRun(context,runId,"failed",path.error);return{ok:false as const,message:path.error};}
  await executeAgentNode(context,runId,claim.rows[0].definition_snapshot,claim.rows[0].task_id,agentRunner,true);
  const current=await db.query<{status:string;execution_id:string|null}>("SELECT status,execution_id FROM automation_runs WHERE workspace_id=$1 AND id=$2",[context.workspaceId,runId]);
  return{ok:!(["failed","cancelled"].includes(current.rows[0]?.status??"failed")),status:current.rows[0]?.status,executionId:current.rows[0]?.execution_id};
}

async function setAutomationStatusImpl(context:WorkspaceContext,id:string,status:"active"|"paused"|"archived"){
  await authorizeWorkspaceMember(context.userId,context.workspaceId);
  const result=await db.query("UPDATE automations SET status=$3,updated_at=now() WHERE workspace_id=$1 AND id=$2 RETURNING name",[context.workspaceId,id,status]);
  if(!result.rowCount)return false;
  await db.query("INSERT INTO workspace_events(workspace_id,actor_user_id,event_type,entity_type,entity_id,payload) VALUES($1,$2,$3,'automation',$4,$5::jsonb)",[context.workspaceId,context.userId,`automation.${status}`,id,JSON.stringify({name:result.rows[0].name})]);
  return true;
}

async function cancelAutomationRunImpl(context:WorkspaceContext,runId:string){
  await authorizeWorkspaceMember(context.userId,context.workspaceId);
  const result=await db.query<{execution_id:string|null;approval_request_id:string|null}>("UPDATE automation_runs SET status='cancelled',error='Cancelled by workspace member',finished_at=now() WHERE workspace_id=$1 AND id=$2 AND status IN ('running','awaiting_approval') RETURNING execution_id,approval_request_id",[context.workspaceId,runId]);
  const run=result.rows[0];if(!run)return false;
  if(run.execution_id)await cancelExecution(context,run.execution_id);
  if(run.approval_request_id)await resolveApprovalRequest(context,run.approval_request_id,"rejected","Automation run cancelled by workspace member");
  await db.query("INSERT INTO workspace_events(workspace_id,actor_user_id,event_type,entity_type,entity_id,payload) VALUES($1,$2,'automation.run.cancelled','automation_run',$3,'{}'::jsonb)",[context.workspaceId,context.userId,runId]);
  return true;
}

export function validateCloudResourceConfig(value:unknown){
  if(!value||typeof value!=="object"||Array.isArray(value))return{valid:false as const,message:"Resource settings must be an object."};
  const config=value as Record<string,unknown>;
  const bounds:{[key:string]:[number,number]}={cpuMilli:[100,1000],memoryMb:[128,1024],storageMb:[50,2048],maxExecutionSeconds:[10,600]};
  for(const [key,[minimum,maximum]]of Object.entries(bounds)){const item=config[key];if(!Number.isInteger(item)||Number(item)<minimum||Number(item)>maximum)return{valid:false as const,message:`${key} must be between ${minimum} and ${maximum}.`};}
  if(Object.keys(config).some((key)=>!(key in bounds)))return{valid:false as const,message:"Unknown resource configuration is not allowed."};
  return{valid:true as const,config:{cpuMilli:config.cpuMilli as number,memoryMb:config.memoryMb as number,storageMb:config.storageMb as number,maxExecutionSeconds:config.maxExecutionSeconds as number}};
}

async function createCloudDeploymentDraftImpl(context:WorkspaceContext,input:{name:string;workflowId?:string;agentId?:string;resources:unknown}){
  await authorizeWorkspaceMember(context.userId,context.workspaceId);
  if(context.role!=="owner")throw new Error("Only workspace owners can configure deployments.");
  const name=input.name.trim();if(!name||name.length>120)throw new WorkflowValidationError("Deployment name is invalid.");
  const validated=validateCloudResourceConfig(input.resources);if(!validated.valid)throw new WorkflowValidationError(validated.message);
  const workflowId=input.workflowId||null,agentId=input.agentId||null;
  if(Boolean(workflowId)===Boolean(agentId))throw new WorkflowValidationError("Select exactly one workspace workflow or agent.");
  if(workflowId&&!uuid.test(workflowId)||agentId&&!uuid.test(agentId))throw new WorkflowValidationError("Deployment target is invalid.");
  if(workflowId&&!(await db.query("SELECT 1 FROM workflows WHERE workspace_id=$1 AND id=$2 AND status='published'",[context.workspaceId,workflowId])).rowCount)throw new WorkflowValidationError("Choose a published workflow in this workspace.");
  if(agentId&&!(await db.query("SELECT 1 FROM agents WHERE workspace_id=$1 AND id=$2",[context.workspaceId,agentId])).rowCount)throw new WorkflowValidationError("Choose an agent in this workspace.");
  const created=await db.query<{id:string}>(`INSERT INTO cloud_deployments(workspace_id,workflow_id,agent_id,name,resource_config,created_by)
    VALUES($1,$2,$3,$4,$5::jsonb,$6) RETURNING id`,[context.workspaceId,workflowId,agentId,name,JSON.stringify(validated.config),context.userId]);
  await db.query("INSERT INTO workspace_events(workspace_id,actor_user_id,event_type,entity_type,entity_id,payload) VALUES($1,$2,'cloud.deployment.draft_created','cloud_deployment',$3,$4::jsonb)",[context.workspaceId,context.userId,created.rows[0].id,JSON.stringify({name,state:"draft",hostedRuntimeAvailable:false})]);
  return created.rows[0].id;
}

async function listCloudDeploymentsImpl(context:WorkspaceContext){
  await authorizeWorkspaceMember(context.userId,context.workspaceId);
  const result=await db.query("SELECT d.*,w.name AS workflow_name,a.name AS agent_name FROM cloud_deployments d LEFT JOIN workflows w ON w.workspace_id=d.workspace_id AND w.id=d.workflow_id LEFT JOIN agents a ON a.workspace_id=d.workspace_id AND a.id=d.agent_id WHERE d.workspace_id=$1 ORDER BY d.created_at DESC",[context.workspaceId]);
  return result.rows;
}

async function setWorkspaceHostedPreferenceImpl(context:WorkspaceContext,enabled:boolean){
  await authorizeWorkspaceMember(context.userId,context.workspaceId);
  if(context.role!=="owner")throw new Error("Only a workspace owner can change hosted execution preferences.");
  await db.query(`INSERT INTO workspace_runtime_settings(workspace_id,hosted_execution_enabled,updated_by,updated_at)
    VALUES($1,$2,$3,now()) ON CONFLICT(workspace_id) DO UPDATE SET hosted_execution_enabled=EXCLUDED.hosted_execution_enabled,updated_by=EXCLUDED.updated_by,updated_at=now()`,[context.workspaceId,enabled,context.userId]);
  await db.query("INSERT INTO workspace_events(workspace_id,actor_user_id,event_type,entity_type,payload) VALUES($1,$2,'cloud.hosted_preference_changed','workspace',$3::jsonb)",[context.workspaceId,context.userId,JSON.stringify({requestedEnabled:enabled,runtimeAvailable:false})]);
  return{requested:enabled,effective:false};
}

async function getWorkspaceHostedPreferenceImpl(context:WorkspaceContext){
  await authorizeWorkspaceMember(context.userId,context.workspaceId);
  const result=await db.query("SELECT hosted_execution_enabled FROM workspace_runtime_settings WHERE workspace_id=$1",[context.workspaceId]);
  return{requested:result.rows[0]?.hosted_execution_enabled??false,effective:false as const};
}

export const listWorkflows = workspaceScopedService(listWorkflowsImpl);
export const getWorkflow = workspaceScopedService(getWorkflowImpl);
export const saveWorkflow = workspaceScopedService(saveWorkflowImpl);
export const publishWorkflow = workspaceScopedService(publishWorkflowImpl);
export const setWorkflowArchived = workspaceScopedService(setWorkflowArchivedImpl);
export const createAutomation = workspaceScopedService(createAutomationImpl);
export const listAutomations = workspaceScopedService(listAutomationsImpl);
export const getAutomation = workspaceScopedService(getAutomationImpl);
export const startAutomationRun = workspaceScopedService(startAutomationRunImpl);
export const resumeAutomationRun = workspaceScopedService(resumeAutomationRunImpl);
export const setAutomationStatus = workspaceScopedService(setAutomationStatusImpl);
export const cancelAutomationRun = workspaceScopedService(cancelAutomationRunImpl);
export const createCloudDeploymentDraft = workspaceScopedService(createCloudDeploymentDraftImpl);
export const listCloudDeployments = workspaceScopedService(listCloudDeploymentsImpl);
export const setWorkspaceHostedPreference = workspaceScopedService(setWorkspaceHostedPreferenceImpl);
export const getWorkspaceHostedPreference = workspaceScopedService(getWorkspaceHostedPreferenceImpl);
