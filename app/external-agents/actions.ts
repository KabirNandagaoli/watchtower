"use server";

import { requireWorkspaceContext } from "@/lib/workspace-context";
import { createExternalAgentCredential, revokeExternalAgentCredential } from "@/lib/external-agent-service";
import { enforceRequestRateLimit } from "@/lib/rate-limit";

export async function createExternalAgentCredentialAction(data: FormData) {
  const { context } = await requireWorkspaceContext();
  await enforceRequestRateLimit("external-agent.credential.create", `${context.workspaceId}:${context.userId}`, 10, 3600, 20);
  return createExternalAgentCredential(context, String(data.get("agentId") ?? ""), String(data.get("label") ?? ""));
}

export async function revokeExternalAgentCredentialAction(data: FormData) {
  const { context } = await requireWorkspaceContext();
  await enforceRequestRateLimit("external-agent.credential.revoke", `${context.workspaceId}:${context.userId}`, 30, 3600, 30);
  await revokeExternalAgentCredential(context, String(data.get("credentialId") ?? ""));
}
