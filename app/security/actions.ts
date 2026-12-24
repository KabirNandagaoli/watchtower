"use server";

import { redirect } from "next/navigation";
import { requireWorkspaceContext } from "@/lib/workspace-context";
import { createSecurityPolicy, deleteSecurityPolicy, evaluateAgentAction, resolveApprovalRequest, setAgentPolicyAssignment, updateSecurityPolicy, type PolicyDraft, type RuleDecision } from "@/lib/security-service";
import { enforceRequestRateLimit } from "@/lib/rate-limit";

const value = (formData: FormData, key: string) => String(formData.get(key) ?? "").trim();
const splitActions = (text: string, decision: RuleDecision) => text.split(/[\n,]+/).map((action) => action.trim().toLowerCase()).filter(Boolean).map((action) => ({ action, decision }));
function readPolicy(formData: FormData): PolicyDraft {
  const rules = [
    ...splitActions(String(formData.get("allowedActions") ?? ""), "allow"),
    ...splitActions(String(formData.get("blockedActions") ?? ""), "block"),
    ...splitActions(String(formData.get("reviewActions") ?? ""), "review"),
  ];
  return { name: value(formData, "name"), description: value(formData, "description"), isActive: formData.get("isActive") === "on", rules };
}

export async function createSecurityPolicyAction(formData: FormData) {
  const { context } = await requireWorkspaceContext();
  await enforceRequestRateLimit("security.mutate", `${context.workspaceId}:${context.userId}`, 120, 3600, 180);
  let id: string;
  try {
    id = await createSecurityPolicy(context, readPolicy(formData));
  } catch {
    redirect("/security/policies/new?error=invalid");
  }
  redirect(`/security/policies/${id}`);
}

export async function updateSecurityPolicyAction(formData: FormData) {
  const { context } = await requireWorkspaceContext();
  await enforceRequestRateLimit("security.mutate", `${context.workspaceId}:${context.userId}`, 120, 3600, 180);
  const id = value(formData, "id");
  if (!id) redirect("/security");
  let updated = false;
  try {
    updated = await updateSecurityPolicy(context, id, readPolicy(formData));
  } catch {
    redirect(`/security/policies/${id}/edit?error=invalid`);
  }
  if (!updated) redirect("/security?error=not-found");
  redirect(`/security/policies/${id}`);
}

export async function deleteSecurityPolicyAction(formData: FormData) {
  const { context } = await requireWorkspaceContext();
  await enforceRequestRateLimit("security.mutate", `${context.workspaceId}:${context.userId}`, 120, 3600, 180);
  const id = value(formData, "id");
  if (id) await deleteSecurityPolicy(context, id);
  redirect("/security");
}

export async function assignPolicyAction(formData: FormData) {
  const { context } = await requireWorkspaceContext();
  await enforceRequestRateLimit("security.mutate", `${context.workspaceId}:${context.userId}`, 120, 3600, 180);
  const policyId = value(formData, "policyId");
  const agentId = value(formData, "agentId");
  if (policyId && agentId) await setAgentPolicyAssignment(context, agentId, policyId, true);
  redirect(`/security/policies/${policyId}`);
}

export async function unassignPolicyAction(formData: FormData) {
  const { context } = await requireWorkspaceContext();
  await enforceRequestRateLimit("security.mutate", `${context.workspaceId}:${context.userId}`, 120, 3600, 180);
  const policyId = value(formData, "policyId");
  const agentId = value(formData, "agentId");
  if (policyId && agentId) await setAgentPolicyAssignment(context, agentId, policyId, false);
  redirect(`/security/policies/${policyId}`);
}

export async function evaluateActionRequestAction(formData: FormData) {
  const { context } = await requireWorkspaceContext();
  await enforceRequestRateLimit("security.mutate", `${context.workspaceId}:${context.userId}`, 120, 3600, 180);
  const agentId = value(formData, "agentId");
  const action = value(formData, "action");
  const result = await evaluateAgentAction(context, agentId, action);
  redirect(result.id ? `/security?decisionId=${result.id}` : "/security?decision=BLOCK");
}

export async function resolveApprovalAction(formData: FormData) {
  const { context } = await requireWorkspaceContext();
  await enforceRequestRateLimit("security.mutate", `${context.workspaceId}:${context.userId}`, 120, 3600, 180);
  const id = value(formData, "id");
  const outcome = value(formData, "outcome");
  if ((outcome !== "approved" && outcome !== "rejected") || !await resolveApprovalRequest(context, id, outcome, value(formData, "comment"))) {
    redirect("/approvals?error=already-resolved");
  }
  redirect("/approvals?notice=recorded");
}
