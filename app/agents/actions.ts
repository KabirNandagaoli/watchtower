"use server";

import { redirect } from "next/navigation";
import { createAgent, deleteAgent, updateAgent, type AgentInput, type AgentStatus } from "@/lib/agent-service";
import { requireWorkspaceContext } from "@/lib/workspace-context";
import { enforceRequestRateLimit } from "@/lib/rate-limit";
import { createTask, updateTaskStatus, type TaskInput, type TaskPriority, type TaskStatus } from "@/lib/task-service";

const idPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const agentStatuses: AgentStatus[] = ["active", "paused", "archived"];
const taskStatuses: TaskStatus[] = ["draft", "pending", "in_progress", "completed", "failed"];
const taskPriorities: TaskPriority[] = ["low", "normal", "high", "urgent"];

function value(formData: FormData, key: string) { return String(formData.get(key) ?? "").trim(); }
function readAgent(formData: FormData): AgentInput {
  return {
    name: value(formData, "name"), description: value(formData, "description"), purpose: value(formData, "purpose"),
    instructions: String(formData.get("instructions") ?? "").trim(),
    status: agentStatuses.includes(value(formData, "status") as AgentStatus) ? value(formData, "status") as AgentStatus : "active",
  };
}
function readTask(formData: FormData): TaskInput {
  const priority = value(formData, "priority") as TaskPriority;
  return { agentId: value(formData, "agentId"), title: value(formData, "title"), description: value(formData, "description"), instructions: String(formData.get("instructions") ?? "").trim(), priority: taskPriorities.includes(priority) ? priority : "normal" };
}

export async function createAgentAction(formData: FormData) {
  const { context } = await requireWorkspaceContext();
  await enforceRequestRateLimit("workspace.mutate", `${context.workspaceId}:${context.userId}`, 180, 3600, 240);
  const input = readAgent(formData);
  if (!input.name || input.name.length > 100 || input.description.length > 1000 || input.purpose.length > 2000 || input.instructions.length > 12000) redirect("/agents/new?error=invalid");
  const id = await createAgent(context, input);
  redirect(`/agents/${id}`);
}

export async function updateAgentAction(formData: FormData) {
  const { context } = await requireWorkspaceContext();
  await enforceRequestRateLimit("workspace.mutate", `${context.workspaceId}:${context.userId}`, 180, 3600, 240);
  const id = value(formData, "id");
  const input = readAgent(formData);
  if (!idPattern.test(id)) redirect("/agents");
  if (!input.name || input.name.length > 100 || input.description.length > 1000 || input.purpose.length > 2000 || input.instructions.length > 12000) redirect(`/agents/${id}/edit?error=invalid`);
  if (!await updateAgent(context, id, input)) redirect("/agents?error=not-found");
  redirect(`/agents/${id}`);
}

export async function deleteAgentAction(formData: FormData) {
  const { context } = await requireWorkspaceContext();
  await enforceRequestRateLimit("workspace.mutate", `${context.workspaceId}:${context.userId}`, 180, 3600, 240);
  const id = value(formData, "id");
  if (!idPattern.test(id)) redirect("/agents");
  const result = await deleteAgent(context, id);
  if (result.hasTasks) redirect(`/agents/${id}?error=has-tasks`);
  redirect("/agents");
}

export async function createTaskAction(formData: FormData) {
  const { context } = await requireWorkspaceContext();
  await enforceRequestRateLimit("workspace.mutate", `${context.workspaceId}:${context.userId}`, 180, 3600, 240);
  const input = readTask(formData);
  if (!idPattern.test(input.agentId) || !input.title || input.title.length > 180 || input.description.length > 4000 || input.instructions.length > 12000) redirect("/tasks/new?error=invalid");
  const id = await createTask(context, input);
  if (!id) redirect("/tasks/new?error=agent");
  redirect(`/tasks/${id}`);
}

export async function updateTaskStatusAction(formData: FormData) {
  const { context } = await requireWorkspaceContext();
  await enforceRequestRateLimit("workspace.mutate", `${context.workspaceId}:${context.userId}`, 180, 3600, 240);
  const id = value(formData, "id");
  const status = value(formData, "status") as TaskStatus;
  if (!idPattern.test(id) || !taskStatuses.includes(status)) redirect("/tasks");
  if (!await updateTaskStatus(context, id, status)) redirect("/tasks?error=not-found");
  redirect(`/tasks/${id}`);
}
