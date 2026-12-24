"use client";

import { useState } from "react";
import { createExternalAgentCredentialAction, revokeExternalAgentCredentialAction } from "@/app/external-agents/actions";

type Credential = { id: string; label: string; last_used_at: Date | null; revoked_at: Date | null; created_at: Date };

export function ExternalAgentCredentials({ agentId, credentials, canManage }: { agentId: string; credentials: Credential[]; canManage: boolean }) {
  const [token, setToken] = useState("");
  const [error, setError] = useState("");
  async function create(formData: FormData) {
    setToken(""); setError("");
    try { const created = await createExternalAgentCredentialAction(formData); setToken(created.token); }
    catch { setError("Credential could not be created. Confirm that you are a workspace owner and the agent is active."); }
  }
  return <section className="panel external-credential-panel"><div><p className="eyebrow">EXTERNAL AGENT ACCESS</p><h2>Authorization gateway credentials</h2><p>Credentials allow a non-interactive agent to ask Watchtower for an audited policy decision. This endpoint does not execute external tools or guarantee the agent follows the decision.</p></div>
    {canManage && <form action={create} className="external-credential-form"><label className="field-label">Credential label<input className="text-input" name="label" maxLength={100} required placeholder="e.g. Local test agent"/></label><input type="hidden" name="agentId" value={agentId}/><button className="button button-primary" type="submit">Issue credential</button></form>}
    {error && <p className="form-error" role="alert">{error}</p>}
    {token && <div className="external-token-reveal" role="status"><strong>Copy this credential now. It is shown once.</strong><code>{token}</code><p>Send it only in the `Authorization: Bearer` header. It cannot be recovered after leaving this page.</p><button className="button button-secondary" type="button" onClick={()=>setToken("")}>Hide credential</button></div>}
    {credentials.length ? <div className="external-credential-list">{credentials.map((credential)=> <article key={credential.id}><div><strong>{credential.label}</strong><small>{credential.revoked_at ? "Revoked" : "Active"} · {credential.last_used_at ? `Last used ${new Date(credential.last_used_at).toLocaleString()}` : "Never used"}</small></div>{canManage&&!credential.revoked_at&&<form action={revokeExternalAgentCredentialAction}><input type="hidden" name="credentialId" value={credential.id}/><button className="subtle-button destructive" type="submit">Revoke</button></form>}</article>)}</div> : <p className="compact-empty">No external authorization credentials have been issued for this agent.</p>}
    <p className="external-gateway-note">Policy checks return ALLOW, REVIEW or BLOCK and save a request record. The gateway has no side-effect path, MCP transport or external tool execution in this release.</p>
  </section>;
}
