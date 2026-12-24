import Link from "next/link";
import { navigation } from "@/lib/navigation";
import { Icon } from "@/components/icon";
import { logoutAction } from "@/app/auth/actions";
import { WorkspaceSwitcher } from "@/components/workspace-switcher";
import type { WorkspaceMembership } from "@/lib/workspace-access";

export function Sidebar({ workspaceName, activeWorkspaceId, workspaces, userName, role, activeSection, isBetaAdmin = false }: { workspaceName: string; activeWorkspaceId: string; workspaces: WorkspaceMembership[]; userName: string; role: "owner" | "member"; activeSection: string; isBetaAdmin?: boolean }) {
  const initials = userName.split(/\s+/).map((part) => part[0]).join("").slice(0, 2).toUpperCase();
  return (
    <aside className="sidebar">
      <Link className="brand" href="/" aria-label="Watchtower home">
        <span className="brand-mark">W</span>
        <span className="brand-copy"><strong>WATCHTOWER</strong><small>AI OPERATIONS</small></span>
      </Link>
      <div className="workspace-label">YOUR WORKSPACE</div>
      <WorkspaceSwitcher workspaceName={workspaceName} activeWorkspaceId={activeWorkspaceId} workspaces={workspaces}/>
      <div className="nav-caption">WORKSPACE</div>
      <nav className="nav-list" aria-label="Main navigation">
        {navigation.map((item) => (
          <Link key={item.label} className={`nav-item${item.label === activeSection ? " active" : ""}`} href={item.href}>
            <Icon name={item.icon} size={17}/><span>{item.label}</span>
          </Link>
        ))}
      </nav>
      {isBetaAdmin && <><div className="nav-caption">BETA ADMIN</div><nav className="nav-list" aria-label="Beta administration"><Link className="nav-item" href="/admin/early-access"><Icon name="approvals" size={17}/><span>Applications</span></Link><Link className="nav-item" href="/admin/feedback"><Icon name="spark" size={17}/><span>Feedback review</span></Link><Link className="nav-item" href="/admin/analytics"><Icon name="activity" size={17}/><span>Beta analytics</span></Link></nav></>}
      <div className="sidebar-bottom">
        <div className="sidebar-note"><span className="status-dot"/><span>Workspace controls active</span></div>
        <form action={logoutAction}><button className="profile-row" type="submit" title="Sign out" aria-label={`Sign out ${userName}`}><span className="profile-avatar">{initials}</span><span className="profile-copy"><strong>{userName}</strong><small>{role === "owner" ? "Owner account" : "Member account"}</small></span><Icon name="chevron" size={15}/></button></form>
      </div>
    </aside>
  );
}
