"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireWorkspaceContext } from "@/lib/workspace-context";
import { enforceRequestRateLimit, RateLimitExceeded } from "@/lib/rate-limit";
import { createCloudDeploymentDraft, createAutomation, publishWorkflow, saveWorkflow, setAutomationStatus, cancelAutomationRun, startAutomationRun, resumeAutomationRun, setWorkflowArchived, setWorkspaceHostedPreference, WorkflowValidationError } from "@/lib/workflow-service";
import { starterWorkflowTemplates, type WorkflowDefinition } from "@/lib/workflow-schema";
import { isBetaAdmin } from "@/lib/beta-admin-policy";

const get=(data:FormData,key:string)=>String(data.get(key)??"").trim();
async function limit(workspaceId:string,userId:string,operation:string){await enforceRequestRateLimit("workflow."+operation,`${workspaceId}:${userId}`,60,3600,90);}
function parseDefinition(raw:string){if(!raw||raw.length>65536)throw new WorkflowValidationError("Workflow data is missing or too large.");try{return JSON.parse(raw) as WorkflowDefinition;}catch{throw new WorkflowValidationError("Workflow data could not be read.");}}
function workflowError(target:string,error:unknown):never{const message=error instanceof WorkflowValidationError?error.message:error instanceof RateLimitExceeded?error.message:"Workflow request could not be completed.";redirect(`${target}?error=${encodeURIComponent(message.slice(0,240))}`);}

export async function createWorkflowTemplateAction(data:FormData){
  const {context}=await requireWorkspaceContext();const template=starterWorkflowTemplates().find((item)=>item.id===get(data,"template"));
  if(!template)redirect("/workflows?error=template");
  let id:string;try{await limit(context.workspaceId,context.userId,"create");id=await saveWorkflow(context,{name:template.name,description:template.description,definition:template.definition})??"";}catch(error){workflowError("/workflows",error);}
  redirect(`/workflows/${id}`);
}

export async function saveWorkflowAction(data:FormData){
  const {context}=await requireWorkspaceContext();const id=get(data,"id")||undefined;const target=id?`/workflows/${id}`:"/workflows/new";
  let workflowId:string|null;try{await limit(context.workspaceId,context.userId,"save");workflowId=await saveWorkflow(context,{id,name:get(data,"name"),description:get(data,"description"),definition:parseDefinition(get(data,"definition"))});}catch(error){workflowError(target,error);}
  if(!workflowId)redirect("/workflows?error=not-found");revalidatePath("/workflows");redirect(`/workflows/${workflowId}?saved=1`);
}

export async function publishWorkflowAction(data:FormData){
  const {context}=await requireWorkspaceContext();const id=get(data,"id");
  let ok:boolean;try{await limit(context.workspaceId,context.userId,"publish");ok=await publishWorkflow(context,id);}catch(error){workflowError(`/workflows/${id}`,error);}
  if(!ok)redirect("/workflows?error=not-found");revalidatePath(`/workflows/${id}`);redirect(`/workflows/${id}?published=1`);
}

export async function archiveWorkflowAction(data:FormData){
  const {context}=await requireWorkspaceContext();const id=get(data,"id");if(!id)redirect("/workflows");
  try{await limit(context.workspaceId,context.userId,"archive");await setWorkflowArchived(context,id,true);}catch(error){workflowError(`/workflows/${id}`,error);}
  revalidatePath("/workflows");redirect("/workflows?archived=1");
}

export async function createAutomationAction(data:FormData){
  const {context}=await requireWorkspaceContext();const workflowId=get(data,"workflowId");
  let id:string;try{await limit(context.workspaceId,context.userId,"automation");id=await createAutomation(context,workflowId,get(data,"name"));}catch(error){workflowError(`/workflows/${workflowId}`,error);}
  revalidatePath("/automations");redirect(`/automations/${id}`);
}

export async function setAutomationStatusAction(data:FormData){
  const {context}=await requireWorkspaceContext();const id=get(data,"id");const status=get(data,"status");
  if(!["active","paused","archived"].includes(status))redirect("/automations");
  try{await limit(context.workspaceId,context.userId,"automation");await setAutomationStatus(context,id,status as "active"|"paused"|"archived");}catch(error){workflowError(`/automations/${id}`,error);}
  revalidatePath(`/automations/${id}`);revalidatePath("/automations");redirect(`/automations/${id}?updated=1`);
}

export async function startAutomationRunAction(data:FormData){
  const {context}=await requireWorkspaceContext();const id=get(data,"automationId");const key=get(data,"idempotencyKey");const taskId=get(data,"taskId");
  let result:Awaited<ReturnType<typeof startAutomationRun>>;try{await enforceRequestRateLimit("automation.action.run",`${context.workspaceId}:${context.userId}`,20,3600,30);result=await startAutomationRun(context,id,taskId,key);}catch(error){workflowError(`/automations/${id}`,error);}
  if(result.runId)redirect(`/automations/${id}?run=${result.runId}`);redirect(`/automations/${id}?error=${encodeURIComponent(result.message??"Automation could not run.")}`);
}

export async function resumeAutomationRunAction(data:FormData){
  const {context}=await requireWorkspaceContext();const id=get(data,"automationId");const runId=get(data,"runId");
  let result:Awaited<ReturnType<typeof resumeAutomationRun>>;try{await enforceRequestRateLimit("automation.action.resume",`${context.workspaceId}:${context.userId}`,20,3600,30);result=await resumeAutomationRun(context,runId);}catch(error){workflowError(`/automations/${id}`,error);}
  revalidatePath(`/automations/${id}`);redirect(`/automations/${id}?run=${runId}&resume=${result.ok?"started":"failed"}`);
}

export async function cancelAutomationRunAction(data:FormData){
  const {context}=await requireWorkspaceContext();const id=get(data,"automationId");const runId=get(data,"runId");
  try{await enforceRequestRateLimit("automation.action.cancel",`${context.workspaceId}:${context.userId}`,20,3600,30);await cancelAutomationRun(context,runId);}catch(error){workflowError(`/automations/${id}`,error);}
  revalidatePath(`/automations/${id}`);redirect(`/automations/${id}?run=${runId}&cancelled=1`);
}

export async function createDeploymentDraftAction(data:FormData){
  const {context}=await requireWorkspaceContext();
  try{await limit(context.workspaceId,context.userId,"deployment");let resources:unknown;try{resources=JSON.parse(get(data,"resources"));}catch{throw new WorkflowValidationError("Resource settings are invalid.");}await createCloudDeploymentDraft(context,{name:get(data,"name"),workflowId:get(data,"workflowId")||undefined,agentId:get(data,"agentId")||undefined,resources});}catch(error){workflowError("/deployments",error);}
  revalidatePath("/deployments");redirect("/deployments?created=1");
}

export async function setHostedExecutionPreferenceAction(data:FormData){
  const {context,session}=await requireWorkspaceContext();
  if(!isBetaAdmin(session.user.email))redirect("/deployments");
  const enabled=data.get("enabled")==="on";
  let result:{requested:boolean;effective:boolean};try{await limit(context.workspaceId,context.userId,"runtime");result=await setWorkspaceHostedPreference(context,enabled);}catch(error){workflowError("/deployments",error);}
  revalidatePath("/deployments");redirect(`/deployments?preference=${result.requested?"on":"off"}`);
}
