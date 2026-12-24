import Link from "next/link";
import { connectProviderAction, disconnectProviderAction, disconnectToolAction, testProviderAction, deleteToolAction } from "@/app/integrations/actions";
import { Icon } from "@/components/icon";
import { WorkspaceAppShell } from "@/components/workspace-app-shell";
import { integrationEncryptionIsConfigured } from "@/lib/integrations/credential-crypto";
import { listAvailableProviders, listProviderConnections } from "@/lib/integrations/provider-service";
import { listWorkspaceTools } from "@/lib/integrations/tool-service";
import { requireWorkspaceContext } from "@/lib/workspace-context";

const notices: Record<string, string> = {
  "provider-connected": "Provider credential verified and stored encrypted.", "provider-tested": "Saved provider credential verified.",
  "provider-disconnected": "Provider credential removed.", "tool-registered": "Tool registered in this workspace.",
  "tool-updated": "Tool configuration saved.", "tool-disconnected": "Tool marked disconnected.", "tool-deleted": "Tool removed.",
};

export default async function IntegrationsPage({ searchParams }: { searchParams: Promise<{ notice?: string; providerError?: string; error?: string }> }) {
  const [{ context, session }, query] = await Promise.all([requireWorkspaceContext(), searchParams]);
  const [providers, connections, tools] = await Promise.all([listAvailableProviders(), listProviderConnections(context), listWorkspaceTools(context)]);
  const byProvider = new Map(connections.map((connection) => [connection.provider, connection]));
  return <WorkspaceAppShell context={context} session={session} activeSection="Integrations"><div className="management-page integrations-page">
    <div className="management-heading"><div><p className="eyebrow">WORKSPACE CONNECTIONS</p><h1>Integrations</h1><p className="page-subtitle">Connect your own AI provider credentials and register tools for this workspace.</p></div></div>
    {query.notice && notices[query.notice] && <p className="integration-notice">{notices[query.notice]}</p>}
    {query.providerError && <p className="form-error inline-error">{query.providerError.slice(0, 300)}</p>}
    {query.error === "not-found" && <p className="form-error inline-error">That tool is not available in this workspace.</p>}
    <section className="integration-section"><div className="section-title"><div><p className="eyebrow">AI PROVIDERS · BYOK</p><h2>Model providers</h2></div></div>
      {!integrationEncryptionIsConfigured() && <p className="encryption-note">Credential encryption is not configured. Set <code>INTEGRATION_ENCRYPTION_KEY</code> on the server before connecting provider keys.</p>}
      <div className="provider-grid">{providers.map((provider) => {
        const connection = byProvider.get(provider.id);
        const status = connection?.status ?? "disconnected";
        return <article className="provider-card panel" key={provider.id}><div className="provider-header"><span className="integration-logo">{provider.name.slice(0, 1)}</span><div><h3>{provider.name}</h3><span className={`connection-pill ${status}`}>{status}</span></div></div>
          {connection?.last_error && <p className="connection-error">{connection.last_error}</p>}
          {connection?.tested_at && <p className="connection-tested">Last checked {new Date(connection.tested_at).toLocaleString()}</p>}
          <form action={connectProviderAction} className="provider-connect-form"><input type="hidden" name="provider" value={provider.id}/><label>{connection?.status === "connected" ? "Replace API key" : "API key"}<input type="password" name="apiKey" required maxLength={4096} autoComplete="new-password" placeholder="Paste your provider API key"/></label><button className="button button-primary" type="submit">{connection ? "Verify and update" : "Connect provider"}</button></form>
          <p className="provider-note">Your key is encrypted before storage and never returned to the page. Usage is billed by your provider account.</p>
          {connection && <div className="integration-actions"><form action={testProviderAction}><input type="hidden" name="provider" value={provider.id}/><button className="subtle-button" type="submit">Test saved key</button></form><form action={disconnectProviderAction}><input type="hidden" name="provider" value={provider.id}/><button className="subtle-button destructive" type="submit">Disconnect</button></form></div>}
        </article>;
      })}</div>
    </section>
    <section className="integration-section tools-section"><div className="section-title"><div><p className="eyebrow">WORKSPACE TOOLS</p><h2>External tools</h2></div><Link className="button button-primary" href="/integrations/tools/new"><Icon name="plus" size={15}/> Register tool</Link></div>
      <p className="integration-section-note">Tool definitions and safe configuration are workspace-scoped. No external tools are executed from this stage.</p>
      {tools.length ? <div className="tool-grid">{tools.map((tool) => <article className="tool-card panel" key={tool.id}><div className="provider-header"><span className="tool-icon"><Icon name="integrations" size={17}/></span><div><h3>{tool.name}</h3><span className={`connection-pill ${tool.connection_status}`}>{tool.connection_status}</span></div></div><p>{tool.description || "No description added."}</p><small>{tool.adapterId} adapter · Updated {new Date(tool.updated_at).toLocaleDateString()}</small><div className="integration-actions"><Link className="subtle-button" href={`/integrations/tools/${tool.id}/edit`}>Edit</Link>{tool.connection_status !== "disconnected" && <form action={disconnectToolAction}><input type="hidden" name="id" value={tool.id}/><button className="subtle-button" type="submit">Disconnect</button></form>}<form action={deleteToolAction}><input type="hidden" name="id" value={tool.id}/><button className="subtle-button destructive" type="submit">Delete</button></form></div></article>)}</div> : <section className="empty-state panel"><span className="empty-icon"><Icon name="integrations" size={19}/></span><h2>No tools registered</h2><p>Add an external tool definition for this workspace. Tool execution is not enabled.</p><Link className="button button-primary" href="/integrations/tools/new"><Icon name="plus" size={15}/> Register a tool</Link></section>}
    </section>
  </div></WorkspaceAppShell>;
}
