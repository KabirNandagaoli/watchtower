import "server-only";
import { redirect } from "next/navigation";
import { getCurrentSession } from "@/lib/session";
import type { WorkspaceContext } from "@/lib/workspace-access";

export async function requireWorkspaceContext(): Promise<{ context: WorkspaceContext; session: NonNullable<Awaited<ReturnType<typeof getCurrentSession>>> }> {
  const session = await getCurrentSession();
  if (!session) redirect("/login");
  if (!session.user.emailVerified) redirect("/signup/check-email");
  if (!session.workspace) redirect("/onboarding");
  return {
    session,
    context: { userId: session.user.id, workspaceId: session.workspace.id, role: session.workspace.role },
  };
}
