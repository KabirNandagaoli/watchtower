import Link from "next/link";
import { WorkspaceAppShell } from "@/components/workspace-app-shell";
import { GodImpactReview } from "@/components/god-impact-review";
import { requireWorkspaceContext } from "@/lib/workspace-context";

export default async function GodModePage() {
  const { context, session } = await requireWorkspaceContext();
  return <WorkspaceAppShell context={context} session={session} activeSection="G.O.D. Mode">
    <div className="management-page">
      <div className="management-heading">
        <div>
          <p className="eyebrow">GOVERNANCE · ORCHESTRATION · DEFENSE</p>
          <h1>G.O.D. Mode</h1>
          <p className="page-subtitle">Before your agent acts, see who it affects.</p>
        </div>
        <span className="status-pill paused">Concept prototype</span>
      </div>
      <GodImpactReview />
      <section className="panel" style={{ marginTop: 18 }}>
        <p className="eyebrow">WATCHTOWER CLOUD</p>
        <h2>Hosted agent infrastructure is coming</h2>
        <p className="page-subtitle">Planned capabilities include managed agent compute, persistent storage, deployments, monitoring and usage-based billing. Cloud execution is not available yet.</p>
        <Link className="text-link" href="/deployments">Explore deployment management →</Link>
      </section>
    </div>
  </WorkspaceAppShell>;
}
