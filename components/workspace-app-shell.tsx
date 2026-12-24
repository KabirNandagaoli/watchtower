import { AppShell } from "@/components/app-shell";
import type { getCurrentSession } from "@/lib/session";
import type { WorkspaceContext } from "@/lib/workspace-access";
import { isBetaAdmin } from "@/lib/beta-admin-policy";

type Session = NonNullable<Awaited<ReturnType<typeof getCurrentSession>>>;

export function WorkspaceAppShell({ session, context, children, activeSection = "Overview" }: { session: Session; context: WorkspaceContext; children: React.ReactNode; activeSection?: string }) {
  return <AppShell workspaceName={session.workspace!.name} activeWorkspaceId={context.workspaceId} workspaces={session.workspaces} userName={session.user.name} role={context.role} activeSection={activeSection} isBetaAdmin={isBetaAdmin(session.user.email)}>{children}</AppShell>;
}
