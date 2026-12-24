import Link from "next/link";
import { requireBetaAdmin } from "@/lib/beta-admin";
import { getBetaAnalytics } from "@/lib/beta-service";

const metricLabels: [keyof Awaited<ReturnType<typeof getBetaAnalytics>>, string, string][] = [
  ["registrations", "Registrations", "Accounts created in the last 30 days"],
  ["approved_applications", "Approved applications", "All-time approved early-access requests"],
  ["approved_beta_users", "Approved beta users", "Distinct invitees who joined a workspace"],
  ["active_workspaces", "Active workspaces", "Workspaces with a real event in 30 days"],
  ["agents_created", "Agents created", "Created in the last 30 days"],
  ["tasks_created", "Tasks created", "Created in the last 30 days"],
  ["executions_started", "Executions started", "Started in the last 30 days"],
  ["executions_completed", "Executions completed", "Succeeded in the last 30 days"],
  ["returning_users", "Returning users", "Users with login events on 2+ days in 30 days"],
];

export default async function BetaAnalyticsPage() {
  const session = await requireBetaAdmin();
  const metrics = await getBetaAnalytics(session.user.id);
  return <main className="beta-admin-page"><header className="beta-admin-header"><Link href="/admin">← Beta admin</Link><span>Real product analytics</span></header><div className="beta-admin-content"><p className="eyebrow">LAST 30 DAYS, UNLESS NOTED</p><h1>Beta analytics</h1><p className="page-subtitle">Values are calculated from account, workspace and execution records. No estimated or seeded activity is included.</p><div className="beta-metric-grid">{metricLabels.map(([key,label,description])=><article className="panel beta-metric" key={key}><span>{label}</span><strong>{metrics[key]}</strong><small>{description}</small></article>)}</div><div className="beta-analytics-note"><strong>Definitions</strong><p>Registrations are Watchtower accounts, separate from early-access applications. Approved beta users count invitees who accepted a workspace invitation. Returning users are counted from Stage 9 login events; earlier sessions are not backfilled. Product activity remains attached to its workspace.</p></div><p className="beta-admin-return"><Link href="/admin">Back to beta management</Link></p></div></main>;
}
