import { PublicSite } from "@/components/public-site";

export default function AboutPage() {
  return <PublicSite current="/about" eyebrow="ABOUT WATCHTOWER" title="Independent control for agentic software." lede="Watchtower is an independent product trial exploring how teams can build and operate AI agents with explicit identity, authorization and human oversight."><section className="public-about panel"><h2>What we are building</h2><p>Watchtower provides a control and security layer for AI agents: workspace-scoped identities, policy decisions, approval handling, execution monitoring and audit evidence.</p><p>This is an exploratory public trial. Some features are simulated or limited, and no customer count, broad MCP compatibility or hosted execution is claimed.</p><h2>Contact</h2><p>For product questions, contact <a href="mailto:hello@watchtower.ai">hello@watchtower.ai</a>.</p></section></PublicSite>;
}
