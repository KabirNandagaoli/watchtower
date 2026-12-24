import Link from "next/link";
import { Icon } from "@/components/icon";
import { navigation } from "@/lib/navigation";
import { WorkspaceSwitcher } from "@/components/workspace-switcher";
import type { WorkspaceMembership } from "@/lib/workspace-access";

export function Topbar({ workspaceName, activeWorkspaceId, workspaces, userName, activeSection, isBetaAdmin = false }: { workspaceName: string; activeWorkspaceId: string; workspaces: WorkspaceMembership[]; userName: string; activeSection: string; isBetaAdmin?: boolean }) {
  const initials = userName.split(/\s+/).map((part) => part[0]).join("").slice(0, 2).toUpperCase();
  const today = new Intl.DateTimeFormat("en", { weekday: "long", month: "long", day: "numeric" }).format(new Date());
  return <header className="topbar">
    <div className="breadcrumbs"><span>{workspaceName}</span><span className="crumb-divider">/</span><strong>{activeSection}</strong></div>
    <div className="topbar-actions"><span className="topbar-date">{today}</span><span className="avatar-mini" aria-label={`Signed in as ${userName}`} title={userName}>{initials}</span></div>
    <details className="mobile-nav"><summary aria-label="Open navigation"><Icon name="menu"/></summary><nav aria-label="Main navigation"><div className="mobile-nav-workspace"><WorkspaceSwitcher workspaceName={workspaceName} activeWorkspaceId={activeWorkspaceId} workspaces={workspaces}/></div>{navigation.map((item) => <Link key={item.label} className={item.label === activeSection ? "active" : ""} href={item.href}><Icon name={item.icon} size={16}/>{item.label}</Link>)}{isBetaAdmin && <><p className="mobile-admin-label">BETA ADMIN</p><Link href="/admin/early-access">Applications</Link><Link href="/admin/feedback">Feedback review</Link><Link href="/admin/analytics">Beta analytics</Link></>}</nav></details>
  </header>;
}
