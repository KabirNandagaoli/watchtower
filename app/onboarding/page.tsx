import { redirect } from "next/navigation";
import { createWorkspaceAction } from "@/app/auth/actions";
import { AuthLayout } from "@/components/auth/auth-layout";
import { getCurrentSession } from "@/lib/session";

export default async function OnboardingPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const session = await getCurrentSession();
  if (!session) redirect("/login");
  if (!session.user.emailVerified) redirect("/signup/check-email");
  if (session.workspace) redirect("/onboarding/guide");
  const { error } = await searchParams;

  return <AuthLayout mode="signup" showSwitch={false}>
    <p className="eyebrow">WELCOME TO WATCHTOWER BETA</p>
    <h2>Create your workspace</h2>
    <p className="auth-intro">A workspace is the secure home for your people, agents, policies and activity.</p>
    {error === "beta-access" ? <p className="auth-message" role="alert">Workspace creation is limited to approved beta applicants. <a href="/#apply">Request early access</a>.</p> : error && <p className="auth-message" role="alert">Enter a workspace name to continue.</p>}
    <form action={createWorkspaceAction}>
      <label className="field-label">Workspace name<input className="text-input" type="text" name="workspace" placeholder="Northstar Studio" autoComplete="organization" maxLength={80} required /></label>
      <button className="button button-primary auth-submit" type="submit">Continue to Watchtower<span aria-hidden="true">↗</span></button>
    </form>
    <div className="onboarding-invite"><strong>Joining a workspace instead?</strong><span>Open the invitation link sent to your email, sign in with that address, and accept it to join as a Member.</span></div>
    <p className="auth-switch">You’ll be the workspace Owner.</p>
  </AuthLayout>;
}
