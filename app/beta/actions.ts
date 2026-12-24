"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { normalizeEmail, validEmail } from "@/lib/auth";
import { enforceRequestRateLimit, RateLimitExceeded } from "@/lib/rate-limit";
import { requireBetaAdmin } from "@/lib/beta-admin";
import { requireWorkspaceContext } from "@/lib/workspace-context";
import { authorizeWorkspaceMember } from "@/lib/workspace-access";
import { acceptWorkspaceInvitation, inviteApprovedApplicant, reviewApplication, submitEarlyAccessApplication, submitFeedback, updateFeedbackStatus } from "@/lib/beta-service";
import { completeOnboarding } from "@/lib/beta-service";
import { createDemoWorkspace, runDemoScenario, type DemoScenario } from "@/lib/demo-service";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const field = (data: FormData, name: string) => String(data.get(name) ?? "").trim();

export async function applyForEarlyAccessAction(data: FormData) {
  const name = field(data, "name");
  const email = normalizeEmail(field(data, "email"));
  const background = field(data, "background");
  const useCase = field(data, "useCase");
  if (!validEmail(email)) redirect("/?application=invalid");
  try { await enforceRequestRateLimit("beta.application", email, 3, 3600, 10); }
  catch (error) { if (error instanceof RateLimitExceeded) redirect("/?application=rate-limited"); throw error; }
  const result = await submitEarlyAccessApplication({ name, email, background, useCase });
  if (result === "invalid") redirect("/?application=invalid");
  redirect("/?application=submitted");
}

export async function reviewApplicationAction(data: FormData) {
  const session = await requireBetaAdmin();
  await enforceRequestRateLimit("beta.admin.review", session.user.id, 120, 3600, 120);
  const id = field(data, "id");
  const status = field(data, "status");
  if (!uuid.test(id) || (status !== "approved" && status !== "rejected")) redirect("/admin/early-access?error=invalid");
  await reviewApplication(id, status, session.user.id);
  revalidatePath("/admin/early-access");
}

export async function inviteBetaApplicantAction(data: FormData) {
  const session = await requireBetaAdmin();
  const applicationId = field(data, "applicationId");
  const email = normalizeEmail(field(data, "email"));
  const workspaceId = field(data, "workspaceId");
  if (!uuid.test(applicationId) || !uuid.test(workspaceId) || !validEmail(email)) redirect("/admin/early-access?error=invalid");
  const workspace = session.workspaces.find((item) => item.id === workspaceId);
  if (!workspace || workspace.role !== "owner") redirect("/admin/early-access?error=workspace");
  const context = await authorizeWorkspaceMember(session.user.id, workspaceId);
  await enforceRequestRateLimit("beta.admin.invite", `${workspaceId}:${email}`, 10, 3600, 30);
  let result: string;
  try { result = await inviteApprovedApplicant(context, applicationId, email); }
  catch { redirect("/admin/early-access?error=delivery"); }
  if (result === "delivery-unavailable") redirect("/admin/early-access?error=smtp");
  if (result === "not-approved") redirect("/admin/early-access?error=not-approved");
  if (result === "already-member") redirect("/admin/early-access?error=already-invited");
  revalidatePath("/admin/early-access");
}

export async function submitFeedbackAction(data: FormData) {
  const { context } = await requireWorkspaceContext();
  await enforceRequestRateLimit("feedback.submit", `${context.workspaceId}:${context.userId}`, 8, 3600, 20);
  const ok = await submitFeedback(context, { category: field(data, "category"), subject: field(data, "subject"), message: field(data, "message") });
  if (!ok) redirect("/feedback?error=invalid");
  redirect("/feedback?sent=1");
}

export async function updateFeedbackAction(data: FormData) {
  const session = await requireBetaAdmin();
  await enforceRequestRateLimit("beta.admin.feedback", session.user.id, 120, 3600, 120);
  const id = field(data, "id");
  const status = field(data, "status");
  if (!uuid.test(id) || !["open", "reviewing", "resolved"].includes(status)) redirect("/admin/feedback?error=invalid");
  await updateFeedbackStatus(id, status as "open" | "reviewing" | "resolved", session.user.id);
  revalidatePath("/admin/feedback");
}

export async function acceptWorkspaceInvitationAction(data: FormData) {
  const token = field(data, "token");
  if (token.length < 32 || token.length > 128) redirect("/beta/invite?error=invalid");
  try { await enforceRequestRateLimit("beta.invitation.accept", token, 5, 900, 20); }
  catch (error) { if (error instanceof RateLimitExceeded) redirect("/beta/invite?error=rate-limited"); throw error; }
  const { getCurrentSession } = await import("@/lib/session");
  const session = await getCurrentSession();
  if (!session) redirect(`/login?next=${encodeURIComponent(`/beta/invite?token=${token}`)}`);
  if (!session.user.emailVerified) redirect("/signup/check-email");
  const workspaceId = await acceptWorkspaceInvitation(token, session.user.id, session.user.email, session.sessionId);
  if (!workspaceId) redirect("/beta/invite?error=invalid");
  redirect("/onboarding/guide");
}

export async function completeOnboardingAction() {
  const { context } = await requireWorkspaceContext();
  await completeOnboarding(context.userId);
  redirect("/");
}

export async function createDemoWorkspaceAction() {
  const { getCurrentSession } = await import("@/lib/session");
  const session = await getCurrentSession();
  if (!session || !session.user.emailVerified) redirect("/login");
  await enforceRequestRateLimit("beta.demo.create", session.user.id, 2, 3600, 4);
  let workspaceId: string | null;
  try { workspaceId = await createDemoWorkspace(session.user.id, session.sessionId, session.user.email); }
  catch { redirect("/test-lab?error=setup"); }
  if (!workspaceId) redirect("/test-lab?error=access");
  redirect("/test-lab");
}

export async function runDemoScenarioAction(data: FormData) {
  const { context } = await requireWorkspaceContext();
  await enforceRequestRateLimit("beta.demo.run", `${context.workspaceId}:${context.userId}`, 30, 3600, 60);
  const scenario = field(data, "scenario") as DemoScenario;
  try { await runDemoScenario(context, scenario); }
  catch { redirect("/test-lab?error=scenario"); }
  redirect("/test-lab?ran=1");
}
