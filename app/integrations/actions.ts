"use server";

import { redirect } from "next/navigation";
import { requireWorkspaceContext } from "@/lib/workspace-context";
import { connectProvider, disconnectProvider, testProviderConnection } from "@/lib/integrations/provider-service";
import { createWorkspaceTool, deleteWorkspaceTool, disconnectWorkspaceTool, updateWorkspaceTool, type ToolInput } from "@/lib/integrations/tool-service";
import { enforceRequestRateLimit } from "@/lib/rate-limit";

const value = (formData: FormData, key: string) => String(formData.get(key) ?? "").trim();

export async function connectProviderAction(formData: FormData) {
  const { context } = await requireWorkspaceContext();
  await enforceRequestRateLimit("integration.mutate", `${context.workspaceId}:${context.userId}`, 80, 3600, 120);
  const provider = value(formData, "provider");
  const apiKey = String(formData.get("apiKey") ?? "");
  const result = await connectProvider(context, provider, apiKey);
  redirect(result.ok ? "/integrations?notice=provider-connected" : `/integrations?providerError=${encodeURIComponent(result.message)}`);
}

export async function testProviderAction(formData: FormData) {
  const { context } = await requireWorkspaceContext();
  await enforceRequestRateLimit("integration.mutate", `${context.workspaceId}:${context.userId}`, 80, 3600, 120);
  const result = await testProviderConnection(context, value(formData, "provider"));
  redirect(result.ok ? "/integrations?notice=provider-tested" : `/integrations?providerError=${encodeURIComponent(result.message)}`);
}

export async function disconnectProviderAction(formData: FormData) {
  const { context } = await requireWorkspaceContext();
  await enforceRequestRateLimit("integration.mutate", `${context.workspaceId}:${context.userId}`, 80, 3600, 120);
  await disconnectProvider(context, value(formData, "provider"));
  redirect("/integrations?notice=provider-disconnected");
}

function readTool(formData: FormData): ToolInput | null {
  const raw = String(formData.get("configuration") ?? "{}");
  if (raw.length > 16_384) return null;
  let configuration: unknown;
  try { configuration = JSON.parse(raw); } catch { return null; }
  if (!configuration || typeof configuration !== "object" || Array.isArray(configuration)) return null;
  return { name: value(formData, "name"), description: value(formData, "description"), adapterId: value(formData, "adapterId"), configuration: configuration as Record<string, unknown> };
}

export async function createToolAction(formData: FormData) {
  const { context } = await requireWorkspaceContext();
  await enforceRequestRateLimit("integration.mutate", `${context.workspaceId}:${context.userId}`, 80, 3600, 120);
  const tool = readTool(formData);
  if (!tool) redirect("/integrations/tools/new?error=configuration");
  try {
    await createWorkspaceTool(context, tool);
  } catch {
    redirect("/integrations/tools/new?error=invalid");
  }
  redirect("/integrations?notice=tool-registered");
}

export async function updateToolAction(formData: FormData) {
  const { context } = await requireWorkspaceContext();
  await enforceRequestRateLimit("integration.mutate", `${context.workspaceId}:${context.userId}`, 80, 3600, 120);
  const id = value(formData, "id");
  const tool = readTool(formData);
  if (!id || !tool) redirect(`/integrations/tools/${id}/edit?error=configuration`);
  let updated = false;
  try { updated = await updateWorkspaceTool(context, id, tool); }
  catch { redirect(`/integrations/tools/${id}/edit?error=invalid`); }
  if (!updated) redirect("/integrations?error=not-found");
  redirect("/integrations?notice=tool-updated");
}

export async function disconnectToolAction(formData: FormData) {
  const { context } = await requireWorkspaceContext();
  await enforceRequestRateLimit("integration.mutate", `${context.workspaceId}:${context.userId}`, 80, 3600, 120);
  await disconnectWorkspaceTool(context, value(formData, "id"));
  redirect("/integrations?notice=tool-disconnected");
}

export async function deleteToolAction(formData: FormData) {
  const { context } = await requireWorkspaceContext();
  await enforceRequestRateLimit("integration.mutate", `${context.workspaceId}:${context.userId}`, 80, 3600, 120);
  await deleteWorkspaceTool(context, value(formData, "id"));
  redirect("/integrations?notice=tool-deleted");
}
