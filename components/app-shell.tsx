import { Sidebar } from "@/components/sidebar";
import { Topbar } from "@/components/topbar";
import type { WorkspaceMembership } from "@/lib/workspace-access";

export function AppShell({ children, workspaceName, activeWorkspaceId, workspaces, userName, role, activeSection = "Overview", isBetaAdmin = false }: { children: React.ReactNode; workspaceName: string; activeWorkspaceId: string; workspaces: WorkspaceMembership[]; userName: string; role: "owner" | "member"; activeSection?: string; isBetaAdmin?: boolean }) {
  return <div className="app-shell"><Sidebar workspaceName={workspaceName} activeWorkspaceId={activeWorkspaceId} workspaces={workspaces} userName={userName} role={role} activeSection={activeSection} isBetaAdmin={isBetaAdmin}/><div className="main-column"><Topbar workspaceName={workspaceName} activeWorkspaceId={activeWorkspaceId} workspaces={workspaces} userName={userName} activeSection={activeSection} isBetaAdmin={isBetaAdmin}/><main className="main-content">{children}</main></div></div>;
}
