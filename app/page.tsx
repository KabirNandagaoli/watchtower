import { AppShell } from "@/components/app-shell";
import { Overview } from "@/components/dashboard/overview";
import { redirect } from "next/navigation";
import { getAgentTaskCounts, listAgents } from "@/lib/agent-service";
import { listTasks } from "@/lib/task-service";
import { getSecuritySummary, listApprovalRequests } from "@/lib/security-service";
import { getWorkspaceActivityAnalytics, listWorkspaceActivity } from "@/lib/activity-service";
import { getCurrentSession } from "@/lib/session";
import { EarlyAccessLanding } from "@/components/early-access-landing";
import { isBetaAdmin } from "@/lib/beta-admin";

export default async function HomePage({ searchParams }: { searchParams: Promise<{ application?: string }> }) {
  const authSession = await getCurrentSession();
  if (!authSession) return <EarlyAccessLanding application={(await searchParams).application}/>;
  if (!authSession.user.emailVerified) redirect("/signup/check-email");
  if (!authSession.workspace) redirect("/onboarding");
  const session = authSession;
  const workspace = session.workspace!;
  const context = { userId: session.user.id, workspaceId: workspace.id, role: workspace.role };
  const [counts, agents, tasks, securitySummary, approvals, dailyActivity, recentActivity] = await Promise.all([getAgentTaskCounts(context), listAgents(context), listTasks(context), getSecuritySummary(context), listApprovalRequests(context), getWorkspaceActivityAnalytics(context), listWorkspaceActivity(context, {}, 4)]);
  return <AppShell workspaceName={workspace.name} activeWorkspaceId={context.workspaceId} workspaces={session.workspaces} userName={session.user.name} role={context.role} isBetaAdmin={isBetaAdmin(session.user.email)}><Overview firstName={session.user.name.split(/\s+/)[0]} workspaceName={workspace.name} counts={counts} agents={agents} tasks={tasks} securitySummary={securitySummary} approvals={approvals.slice(0, 2)} dailyActivity={dailyActivity} recentActivity={recentActivity}/></AppShell>;
}
