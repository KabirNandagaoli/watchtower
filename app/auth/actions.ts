"use server";

import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { normalizeEmail, sendVerificationEmail, validEmail } from "@/lib/auth";
import { checkCredentials, registerUser, requestPasswordReset, resetPasswordWithToken } from "@/lib/auth-service";
import { createSession, destroyCurrentSession, getCurrentSession } from "@/lib/session";
import { createWorkspaceForUser } from "@/lib/workspaces";
import { setActiveWorkspaceForSession } from "@/lib/workspace-access";
import { enforceRequestRateLimit, RateLimitExceeded } from "@/lib/rate-limit";
import { recordWorkspaceLogin } from "@/lib/beta-service";
import { withDatabaseScope } from "@/lib/db-scope";

const passwordIsValid = (password: string) => password.length >= 8 && password.length <= 128;
function safeNext(value: FormDataEntryValue | null) {
  const next = String(value ?? "");
  if (!next.startsWith("/") || next.startsWith("//") || next.includes("\\") || next.length > 500) return "";
  try { const target = new URL(next, "https://watchtower.invalid"); return target.origin === "https://watchtower.invalid" ? `${target.pathname}${target.search}${target.hash}` : ""; }
  catch { return ""; }
}

export async function signUpAction(formData: FormData) {
  const name = String(formData.get("name") ?? "").trim();
  const email = normalizeEmail(String(formData.get("email") ?? ""));
  const password = String(formData.get("password") ?? "");
  if (!name || name.length > 80 || !validEmail(email) || !passwordIsValid(password) || formData.get("terms") !== "on") {
    redirect("/signup?error=invalid");
  }
  try { await enforceRequestRateLimit("auth.signup", email, 5, 3600, 30); }
  catch (error) { if (error instanceof RateLimitExceeded) redirect("/signup?error=rate-limited"); throw error; }

  let user;
  try {
    user = await registerUser(name, email, password, safeNext(formData.get("next")) || undefined);
  } catch {
    redirect("/signup?error=email");
  }
  if (!user) redirect("/signup?error=account-exists");
  redirect(`/signup/check-email?address=${encodeURIComponent(email)}`);
}

export async function loginAction(formData: FormData) {
  const email = normalizeEmail(String(formData.get("email") ?? ""));
  const password = String(formData.get("password") ?? "");
  if (!validEmail(email) || password.length > 128) redirect("/login?error=invalid");
  try { await enforceRequestRateLimit("auth.login", email, 10, 900, 60); }
  catch (error) { if (error instanceof RateLimitExceeded) redirect("/login?error=rate-limited"); throw error; }

  const next = safeNext(formData.get("next"));
  const credentials = await checkCredentials(email, password);
  if (credentials.status === "invalid") redirect("/login?error=invalid");
  if (credentials.status === "unverified") {
    await sendVerificationEmail(credentials.userId, email, next || undefined);
    redirect(`/signup/check-email?address=${encodeURIComponent(email)}`);
  }

  await createSession(credentials.userId);
  await recordWorkspaceLogin(credentials.userId);
  const destination = next || (await withDatabaseScope({ userId: credentials.userId }, () => db.query<{ has_workspace: boolean; onboarding_completed_at: Date | null }>(
    `SELECT EXISTS(SELECT 1 FROM workspace_memberships WHERE user_id=$1) AS has_workspace,onboarding_completed_at FROM users WHERE id=$1`, [credentials.userId]
  ))).rows[0];
  if (typeof destination === "string") redirect(destination);
  redirect(destination.has_workspace ? (destination.onboarding_completed_at ? "/" : "/onboarding/guide") : "/onboarding");
}

export async function logoutAction() {
  await destroyCurrentSession();
  redirect("/login?notice=signed-out");
}

export async function requestPasswordResetAction(formData: FormData) {
  const email = normalizeEmail(String(formData.get("email") ?? ""));
  if (validEmail(email)) {
    try { await enforceRequestRateLimit("auth.password_reset", email, 5, 3600, 30); }
    catch (error) { if (error instanceof RateLimitExceeded) redirect("/forgot-password?error=rate-limited"); throw error; }
  }
  if (validEmail(email)) await requestPasswordReset(email);
  redirect("/forgot-password?sent=1");
}

export async function resetPasswordAction(formData: FormData) {
  const token = String(formData.get("token") ?? "");
  const password = String(formData.get("password") ?? "");
  const confirmPassword = String(formData.get("confirmPassword") ?? "");
  if (token.length > 128 || !passwordIsValid(password) || password !== confirmPassword) redirect("/reset-password?error=invalid");
  try { await enforceRequestRateLimit("auth.password_change", token, 10, 3600, 30); }
  catch (error) { if (error instanceof RateLimitExceeded) redirect("/reset-password?error=rate-limited"); throw error; }
  const reset = await resetPasswordWithToken(token, password);
  if (!reset) redirect("/reset-password?error=invalid");
  redirect("/login?notice=password-reset");
}

export async function createWorkspaceAction(formData: FormData) {
  const session = await getCurrentSession();
  if (!session) redirect("/login");
  if (!session.user.emailVerified) redirect("/signup/check-email");
  if (session.workspace) redirect("/");

  const name = String(formData.get("workspace") ?? "").trim();
  if (!name || name.length > 80) redirect("/onboarding?error=invalid");
  try { await enforceRequestRateLimit("workspace.create", session.user.id, 5, 3600, 30); }
  catch (error) { if (error instanceof RateLimitExceeded) redirect("/onboarding?error=rate-limited"); throw error; }

  const result = await createWorkspaceForUser(session.user.id, session.sessionId, name);
  if (result.status === "unverified") redirect("/signup/check-email");
  if (result.status === "beta-pending") redirect("/onboarding?error=beta-access");
  redirect("/onboarding/guide");
}

export async function switchWorkspaceAction(formData: FormData) {
  const session = await getCurrentSession();
  if (!session) redirect("/login");
  if (!session.user.emailVerified) redirect("/signup/check-email");
  try { await enforceRequestRateLimit("workspace.switch", session.user.id, 60, 3600, 120); }
  catch (error) { if (error instanceof RateLimitExceeded) redirect("/?workspace-error=rate-limited"); throw error; }
  const workspaceId = String(formData.get("workspaceId") ?? "");
  const switched = await setActiveWorkspaceForSession(session.sessionId, session.user.id, workspaceId);
  if (!switched) redirect("/?workspace-error=not-a-member");
  redirect("/");
}
