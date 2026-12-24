"use server";

import { redirect } from "next/navigation";
import { requireWorkspaceContext } from "@/lib/workspace-context";
import { cancelExecution, resumeApprovedExecution, startAgentExecution } from "@/lib/execution-service";
import { enforceRequestRateLimit, RateLimitExceeded } from "@/lib/rate-limit";

export async function startExecutionAction(formData: FormData) {
  const { context } = await requireWorkspaceContext();
  const agentId = String(formData.get("agentId") ?? "");
  const taskId = String(formData.get("taskId") ?? "");
  try { await enforceRequestRateLimit("execution.action.start", `${context.workspaceId}:${context.userId}`, 10, 3600, 30); }
  catch (error) { if (error instanceof RateLimitExceeded) redirect(`/tasks/${taskId}?executionError=${encodeURIComponent(error.message)}`); throw error; }
  const result = await startAgentExecution(context, agentId, taskId);
  if (result.executionId) redirect(`/executions/${result.executionId}`);
  redirect(`/tasks/${taskId}?executionError=${encodeURIComponent(result.message ?? "Execution could not be started.")}`);
}

export async function resumeExecutionAction(formData: FormData) {
  const { context } = await requireWorkspaceContext();
  const id = String(formData.get("id") ?? "");
  await enforceRequestRateLimit("execution.action.resume", `${context.workspaceId}:${context.userId}`, 20, 3600, 60);
  await resumeApprovedExecution(context, id);
  redirect(`/executions/${id}`);
}

export async function cancelExecutionAction(formData: FormData) {
  const { context } = await requireWorkspaceContext();
  const id = String(formData.get("id") ?? "");
  await enforceRequestRateLimit("execution.action.cancel", `${context.workspaceId}:${context.userId}`, 30, 3600, 60);
  await cancelExecution(context, id);
  redirect(`/executions/${id}`);
}
