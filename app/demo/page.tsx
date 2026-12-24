import Link from "next/link";
import { PublicFeature, PublicSite } from "@/components/public-site";

const sampleFeed = [
  ["POLICY · ALLOW", "A sample task note was approved by policy", "09:42"],
  ["APPROVAL · REVIEW", "A sample action is waiting for a person", "09:38"],
  ["POLICY · BLOCK", "A restricted sample action was denied", "09:31"],
] as const;

export default function PublicDemoPage() {
  return <PublicSite current="/demo" eyebrow="READ-ONLY PRODUCT WALKTHROUGH" title="See the control plane before you sign up." lede="This page uses static sample records. It does not connect to your account, write to Watchtower’s database, or run an agent or external action.">
    <section className="public-demo-summary panel"><div><p className="eyebrow">SAMPLE WORKSPACE</p><h2>Northstar Operations</h2><p>One agent · Three policy outcomes · Synthetic activity</p></div><span className="public-demo-badge">SAMPLE DATA</span></section>
    <div className="public-feature-grid">
      <PublicFeature title="Agents and tasks" status="Available in beta">Create agents with clear purposes and instructions, then organize work as tasks in your own workspace.</PublicFeature>
      <PublicFeature title="Workspace policies" status="Available in beta">Assign policies to agents and see whether a requested action is allowed, blocked, or sent for review.</PublicFeature>
      <PublicFeature title="Approvals and activity" status="Available in beta">Review pending approval records and follow workspace activity with a clear audit trail.</PublicFeature>
      <PublicFeature title="Policy Test Lab" status="Limited beta capability">Run labelled sample scenarios in an isolated demo workspace after signing in. Test Lab outcomes are policy records; they do not execute external tools.</PublicFeature>
    </div>
    <section className="public-demo-feed panel"><div className="panel-heading"><div><p className="eyebrow">SYNTHETIC EVENT FEED</p><h2>What a workspace can show</h2></div><span className="public-demo-badge">NOT LIVE ACTIVITY</span></div><div className="test-lab-decision-list">{sampleFeed.map(([kind, message, time]) => <article key={kind}><div><strong>{kind}</strong><small>{message}</small></div><time>{time}</time></article>)}</div></section>
    <section className="public-site-callout"><div><p className="eyebrow">MAKE IT YOURS</p><h2>Create your own workspace.</h2><p>Sign up with an email and password, then explore the real workspace dashboard and its Test Lab.</p></div><div className="beta-hero-actions"><Link className="button button-primary" href="/signup">Create account ↗</Link><Link className="button button-secondary" href="/login">Sign in ↗</Link></div></section>
  </PublicSite>;
}
