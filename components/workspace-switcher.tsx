import { switchWorkspaceAction } from "@/app/auth/actions";
import { Icon } from "@/components/icon";
import type { WorkspaceMembership } from "@/lib/workspace-access";

export function WorkspaceSwitcher({ workspaceName, activeWorkspaceId, workspaces }: { workspaceName: string; activeWorkspaceId: string; workspaces: WorkspaceMembership[] }) {
  return <details className="workspace-menu">
    <summary className="workspace-switcher" aria-label="Switch workspace"><span className="workspace-avatar">{workspaceName.slice(0, 1).toUpperCase()}</span><span className="workspace-name">{workspaceName}</span><Icon name="chevron" size={15}/></summary>
    <div className="workspace-options"><p>YOUR WORKSPACES</p>
      {workspaces.map((workspace) => <form action={switchWorkspaceAction} key={workspace.id}>
        <input type="hidden" name="workspaceId" value={workspace.id}/>
        <button className="workspace-option" type="submit" aria-current={workspace.id === activeWorkspaceId ? "true" : undefined}>
          <span className="workspace-option-avatar">{workspace.name.slice(0, 1).toUpperCase()}</span>
          <span className="workspace-option-copy"><strong>{workspace.name}</strong><small>{workspace.role === "owner" ? "Owner" : "Member"}</small></span>
          {workspace.id === activeWorkspaceId && <span className="workspace-current">Current</span>}
        </button>
      </form>)}
    </div>
  </details>;
}
