import Link from "next/link";
import { resolveApprovalAction } from "@/app/security/actions";
import { WorkspaceAppShell } from "@/components/workspace-app-shell";
import { listApprovalRequests, listAuthorizationDecisions } from "@/lib/security-service";
import { requireWorkspaceContext } from "@/lib/workspace-context";
import { getGodWorkspaceStatus } from "@/lib/god-service";
import { registerGodReadToolAction, revokeGodReadToolAction, setGodOperatingModeAction } from "@/app/god/actions";
import { listGodReadTools } from "@/lib/god-service";

export default async function GodModePage() {
  const { context, session } = await requireWorkspaceContext();
  const [pending, decisions, godStatus, registeredReadTools] = await Promise.all([
    listApprovalRequests(context, "pending"),
    listAuthorizationDecisions(context, 12),
    getGodWorkspaceStatus(context),
    listGodReadTools(context),
  ]);

  return (
    <WorkspaceAppShell context={context} session={session} activeSection="G.O.D. Mode">
      <div className="management-page">
        <div className="management-heading">
          <div>
            <p className="eyebrow">GOVERNANCE · ORCHESTRATION · DEFENSE</p>
            <h1>G.O.D.</h1>
            <p className="page-subtitle">A clear view of the agent actions that need your attention.</p>
          </div>
          <span className="status-pill">{pending.length} pending</span>
        </div>

        <section className="panel">
          <div className="panel-heading"><div><p className="eyebrow">GOVERNANCE CONTROL</p><h2>Operating mode</h2></div><span className="status-pill">{godStatus.settings.operating_mode}</span></div>
          <p className="page-subtitle">In both modes, only tools reviewed and registered by the workspace owner can run without per-action approval. Every unregistered tool requires human approval. Explicit policy blocks always win.</p>
          {context.role === "owner" ? (
            <form action={setGodOperatingModeAction} className="evaluate-form">
              <label>Change operating mode<select name="mode" defaultValue={godStatus.settings.operating_mode}><option value="supervised">Supervised — review medium and higher risk</option><option value="autonomous">Autonomous — review high and critical risk</option></select></label>
              <button className="button button-primary" type="submit">Save operating mode</button>
            </form>
          ) : <p className="panel-empty">Only the workspace owner can change this setting.</p>}
        </section>

        <section className="panel">
          <div className="panel-heading"><div><p className="eyebrow">OWNER-REVIEWED TOOLS</p><h2>Registered read-only tools</h2></div></div>
          <p className="page-subtitle">Only tools you have reviewed and registered here are treated as low risk. Register a tool only after confirming it is read-only. All other tools require human approval in both operating modes.</p>
          {context.role === "owner" ? (
            <form action={registerGodReadToolAction} className="evaluate-form">
              <label>Tool name<input name="toolName" required maxLength={120} pattern="[a-z][a-z0-9_.:-]*" placeholder="example: read_status" /></label>
              <button className="button button-primary" type="submit">Review and register read tool</button>
            </form>
          ) : <p className="panel-empty">Only the workspace owner can register tools.</p>}
          {registeredReadTools.length ? (
            <div className="decision-list">
              {registeredReadTools.map((tool: { tool_name: string; reviewed_at: Date }) => (
                <div className="decision-row" key={tool.tool_name}>
                  <span className="decision-pill ALLOW">LOW</span>
                  <div><strong>{tool.tool_name}</strong><small>Owner reviewed · {new Date(tool.reviewed_at).toLocaleString()}</small></div>
                  {context.role === "owner" ? <form action={revokeGodReadToolAction}><input type="hidden" name="toolName" value={tool.tool_name} /><button className="button button-secondary" type="submit">Revoke</button></form> : null}
                </div>
              ))}
            </div>
          ) : <p className="panel-empty">No tools have been registered. All agent tools will require human approval.</p>}
        </section>

        <section className="security-metrics">
          <article className="metric-card"><span className="metric-label">Operating mode</span><strong>{godStatus.settings.operating_mode === "supervised" ? "Supervised" : "Autonomous"}</strong><small>High-impact actions require review</small></article>
          <article className="metric-card"><span className="metric-label">Trial credits</span><strong>{godStatus.settings.trial_credits}</strong><small>One credit per evaluated request</small></article>
          <article className="metric-card"><span className="metric-label">G.O.D. decisions</span><strong>{godStatus.decisions.length}</strong><small>Latest 30 recorded decisions</small></article>
        </section>
        <section className="panel resolved-approvals">
          <div className="panel-heading"><div><p className="eyebrow">G.O.D. GOVERNANCE LOG</p><h2>G.O.D. decisions</h2></div></div>
          {godStatus.decisions.length ? (
            <div className="decision-list">
              {godStatus.decisions.map((item: { id: string; action: string; risk_level: string; outcome: string; rationale: string; created_at: Date }) => (
                <div className="decision-row" key={item.id}>
                  <span className={`decision-pill ${item.outcome.toUpperCase()}`}>{item.outcome.toUpperCase()}</span>
                  <div><strong>{item.action}</strong><small>{item.risk_level} risk · {item.rationale.replaceAll("_", " ")}</small></div>
                  <time>{new Date(item.created_at).toLocaleString()}</time>
                </div>
              ))}
            </div>
          ) : <p className="panel-empty">No G.O.D. decisions recorded yet. The log populates when an external agent request reaches the gateway.</p>}
        </section>
        <section className="approval-section">
          <div className="section-title">
            <div><p className="eyebrow">HUMAN REVIEW</p><h2>Needs your decision</h2></div>
            <Link href="/approvals" className="text-link">All approvals →</Link>
          </div>
          {pending.length ? (
            <div className="approval-request-grid">
              {pending.map((request: { id: string; action: string; reason: string; agent_name: string | null; requester_name: string | null; created_at: Date }) => (
                <article className="panel approval-request" key={request.id}>
                  <div className="approval-request-heading">
                    <span className="approval-icon">↗</span>
                    <span className="decision-pill REVIEW">REVIEW</span>
                  </div>
                  <h3>{request.action}</h3>
                  <p>{request.reason.replaceAll("_", " ")}</p>
                  <div className="approval-request-meta">
                    <span>Agent</span><strong>{request.agent_name ?? "Unknown agent"}</strong>
                    <span>Requested by</span><strong>{request.requester_name ?? "Workspace member"}</strong>
                    <span>Requested</span><strong>{new Date(request.created_at).toLocaleString()}</strong>
                  </div>
                  <form action={resolveApprovalAction} className="approval-decision-form">
                    <input type="hidden" name="id" value={request.id} />
                    <input name="comment" maxLength={1000} placeholder="Decision note (optional)" aria-label="Decision note" />
                    <div>
                      <button className="button button-secondary reject-button" name="outcome" value="rejected" type="submit">Reject</button>
                      <button className="button button-primary" name="outcome" value="approved" type="submit">Approve</button>
                    </div>
                  </form>
                </article>
              ))}
            </div>
          ) : (
            <section className="empty-state panel">
              <span className="empty-icon">✓</span>
              <h2>Nothing needs your attention</h2>
              <p>G.O.D. will surface requests here when an agent action requires human approval.</p>
            </section>
          )}
        </section>

        <section className="panel resolved-approvals">
          <div className="panel-heading"><div><p className="eyebrow">GOVERNANCE LOG</p><h2>Recent decisions</h2></div></div>
          {decisions.length ? (
            <div className="decision-list">
              {decisions.map((item: { id: string; action: string; decision: string; reason: string; agent_name: string | null; created_at: Date }) => (
                <div className="decision-row" key={item.id}>
                  <span className={`decision-pill ${item.decision}`}>{item.decision}</span>
                  <div><strong>{item.action}</strong><small>{item.agent_name ?? "Agent"} · {item.reason.replaceAll("_", " ")}</small></div>
                  <time>{new Date(item.created_at).toLocaleString()}</time>
                </div>
              ))}
            </div>
          ) : <p className="panel-empty">No agent decisions have been recorded yet.</p>}
        </section>

        <p className="page-subtitle">G.O.D. uses Watchtower's existing policy and approval engine. AI-generated explanations do not override policy decisions.</p>
      </div>
    </WorkspaceAppShell>
  );
}
