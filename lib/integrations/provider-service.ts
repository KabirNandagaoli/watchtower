import { workspaceScopedService } from "@/lib/db-scope";
import "server-only";
import type { PoolClient } from "pg";
import { db } from "@/lib/db";
import { authorizeWorkspaceMember, type WorkspaceContext } from "@/lib/workspace-access";
import { writeWorkspaceEvent } from "@/lib/workspace-records";
import { decryptIntegrationCredential, encryptIntegrationCredential, integrationEncryptionIsConfigured } from "@/lib/integrations/credential-crypto";
import { providerAdapters } from "@/lib/integrations/provider-registry";
import type { ProviderAdapter } from "@/lib/integrations/provider-adapter";

type AdapterMap = Record<string, ProviderAdapter>;
export type ProviderConnectionSummary = { id: string; provider: string; status: "connected" | "error" | "disconnected"; last_error: string | null; tested_at: Date | null; updated_at: Date };

async function logProviderEvent(client: PoolClient, context: WorkspaceContext, eventType: string, provider: string, status: string) {
  await writeWorkspaceEvent(client, context, { eventType, entityType: "provider_connection", payload: { provider, status } });
}

export function listAvailableProviders() {
  return Object.values(providerAdapters).map(({ id, name }) => ({ id, name }));
}

async function listProviderConnectionsImpl(context: WorkspaceContext): Promise<ProviderConnectionSummary[]> {
  await authorizeWorkspaceMember(context.userId, context.workspaceId);
  const result = await db.query<ProviderConnectionSummary>(
    `SELECT id, provider, status, last_error, tested_at, updated_at
     FROM provider_connections WHERE workspace_id = $1 ORDER BY provider`,
    [context.workspaceId],
  );
  return result.rows;
}

async function connectProviderImpl(context: WorkspaceContext, provider: string, credential: string, adapters: AdapterMap = providerAdapters) {
  await authorizeWorkspaceMember(context.userId, context.workspaceId);
  const adapter = adapters[provider];
  if (!adapter) return { ok: false, message: "This provider is not supported yet." };
  if (!integrationEncryptionIsConfigured()) return { ok: false, message: "Server credential encryption is not configured. Set INTEGRATION_ENCRYPTION_KEY and retry." };
  const result = await adapter.validateCredential(credential);
  if (!result.ok) return result;
  const encrypted = encryptIntegrationCredential(credential.trim());
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      `INSERT INTO provider_connections(workspace_id, provider, encrypted_secret, status, last_error, tested_at, created_by, updated_by)
       VALUES ($1, $2, $3, 'connected', NULL, now(), $4, $4)
       ON CONFLICT (workspace_id, provider) DO UPDATE SET encrypted_secret = EXCLUDED.encrypted_secret,
         status = 'connected', last_error = NULL, tested_at = now(), updated_by = EXCLUDED.updated_by, updated_at = now()`,
      [context.workspaceId, provider, encrypted, context.userId],
    );
    await logProviderEvent(client, context, "integration.provider.connected", provider, "connected");
    await client.query("COMMIT");
    return { ok: true, message: result.message };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally { client.release(); }
}

async function testProviderConnectionImpl(context: WorkspaceContext, provider: string, adapters: AdapterMap = providerAdapters) {
  await authorizeWorkspaceMember(context.userId, context.workspaceId);
  const adapter = adapters[provider];
  if (!adapter) return { ok: false, message: "This provider is not supported yet." };
  const stored = await db.query<{ id: string; encrypted_secret: Buffer | null; status: string }>(
    "SELECT id, encrypted_secret, status FROM provider_connections WHERE workspace_id = $1 AND provider = $2",
    [context.workspaceId, provider],
  );
  const connection = stored.rows[0];
  if (!connection || connection.status === "disconnected" || !connection.encrypted_secret) return { ok: false, message: "Connect a credential before testing this provider." };
  let result: Awaited<ReturnType<ProviderAdapter["validateCredential"]>>;
  try {
    result = await adapter.validateCredential(decryptIntegrationCredential(connection.encrypted_secret));
  } catch {
    result = { ok: false, message: "The stored credential could not be decrypted. Check the server encryption key." };
  }
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      "UPDATE provider_connections SET status = $3, last_error = $4, tested_at = now(), updated_by = $5, updated_at = now() WHERE workspace_id = $1 AND provider = $2",
      [context.workspaceId, provider, result.ok ? "connected" : "error", result.ok ? null : result.message, context.userId],
    );
    await logProviderEvent(client, context, "integration.provider.tested", provider, result.ok ? "connected" : "error");
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally { client.release(); }
  return result;
}

async function disconnectProviderImpl(context: WorkspaceContext, provider: string) {
  await authorizeWorkspaceMember(context.userId, context.workspaceId);
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const result = await client.query<{ id: string }>(
      `UPDATE provider_connections SET encrypted_secret = NULL, status = 'disconnected', last_error = NULL,
         updated_by = $3, updated_at = now() WHERE workspace_id = $1 AND provider = $2 RETURNING id`,
      [context.workspaceId, provider, context.userId],
    );
    if (!result.rows[0]) { await client.query("ROLLBACK"); return false; }
    await logProviderEvent(client, context, "integration.provider.disconnected", provider, "disconnected");
    await client.query("COMMIT");
    return true;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally { client.release(); }
}

export const listProviderConnections = workspaceScopedService(listProviderConnectionsImpl);
export const connectProvider = workspaceScopedService(connectProviderImpl);
export const testProviderConnection = workspaceScopedService(testProviderConnectionImpl);
export const disconnectProvider = workspaceScopedService(disconnectProviderImpl);
