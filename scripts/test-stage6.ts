import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";

async function main() {
  try {
    const envText = await readFile(new URL("../.env.local", import.meta.url), "utf8");
    for (const line of envText.split(/\r?\n/)) {
      const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
      if (match && !process.env[match[1]]) process.env[match[1]] = match[2];
    }
  } catch {}
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL must be configured before running test:stage6.");
  const previousEncryptionKey = process.env.INTEGRATION_ENCRYPTION_KEY;
  process.env.INTEGRATION_ENCRYPTION_KEY = randomBytes(32).toString("base64");
  const { db } = await import("../lib/db");
  const { authorizeWorkspaceMember, WorkspaceAccessDenied } = await import("../lib/workspace-access");
  const { decryptIntegrationCredential, encryptIntegrationCredential, integrationEncryptionIsConfigured } = await import("../lib/integrations/credential-crypto");
  const { OpenAIProviderAdapter } = await import("../lib/integrations/openai-adapter");
  const { connectProvider, disconnectProvider, listProviderConnections, testProviderConnection } = await import("../lib/integrations/provider-service");
  const { createWorkspaceTool, deleteWorkspaceTool, disconnectWorkspaceTool, listWorkspaceTools, updateWorkspaceTool, validateToolConfiguration } = await import("../lib/integrations/tool-service");
  const userEmails = [`stage6-one-${Date.now()}@example.test`, `stage6-two-${Date.now()}@example.test`];
  const userIds: string[] = [];
  const workspaceIds: string[] = [];
  try {
    const secret = "customer-byok-secret-001";
    const encrypted = encryptIntegrationCredential(secret);
    assert.notEqual(encrypted.toString("utf8"), secret, "ciphertext does not contain plaintext credential");
    assert.equal(decryptIntegrationCredential(encrypted), secret, "encrypted credential decrypts with the configured key");
    const altered = Buffer.from(encrypted);
    altered[altered.length - 1] ^= 1;
    assert.throws(() => decryptIntegrationCredential(altered), "GCM authentication rejects tampered ciphertext");
    const validKey = process.env.INTEGRATION_ENCRYPTION_KEY;
    process.env.INTEGRATION_ENCRYPTION_KEY = "invalid-key";
    assert.equal(integrationEncryptionIsConfigured(), false, "malformed server key disables credential storage");
    assert.throws(() => encryptIntegrationCredential(secret));
    process.env.INTEGRATION_ENCRYPTION_KEY = validKey;

    const openAI = new OpenAIProviderAdapter();
    const okConnection = await openAI.validateCredential("provider-test-key", async (url, init) => {
      assert.equal(String(url), "https://api.openai.com/v1/models");
      assert.equal(new Headers(init?.headers).get("authorization"), "Bearer provider-test-key");
      return new Response("{}", { status: 200 });
    });
    assert.deepEqual(okConnection, { ok: true, message: "Connection verified." });
    const badConnection = await openAI.validateCredential("never-log-this-key", async () => new Response("secret echoed by provider", { status: 401 }));
    assert.equal(badConnection.ok, false);
    assert.ok(!badConnection.message.includes("never-log-this-key"));
    assert.ok(!badConnection.message.includes("secret echoed"));
    assert.equal(validateToolConfiguration({ apiKey: "should-not-be-stored" }).valid, false, "tool config rejects credential-like fields");
    assert.equal(validateToolConfiguration({ note: "Bearer a-really-long-secret-value" }).valid, false, "tool config rejects bearer credential values");

    const users = await db.query<{ id: string; email: string }>(
      "INSERT INTO users(name, email, password_hash, email_verified_at) VALUES ('Stage Six One', $1, 'test', now()), ('Stage Six Two', $2, 'test', now()) RETURNING id, email", userEmails,
    );
    userIds.push(...users.rows.map((row) => row.id));
    const userOne = users.rows.find((row) => row.email === userEmails[0])!.id;
    const userTwo = users.rows.find((row) => row.email === userEmails[1])!.id;
    const workspaces = await db.query<{ id: string; name: string }>("INSERT INTO workspaces(name) VALUES ('Stage Six Workspace One'), ('Stage Six Workspace Two') RETURNING id, name");
    workspaceIds.push(...workspaces.rows.map((row) => row.id));
    const workspaceOne = workspaces.rows.find((row) => row.name === "Stage Six Workspace One")!.id;
    const workspaceTwo = workspaces.rows.find((row) => row.name === "Stage Six Workspace Two")!.id;
    await db.query("INSERT INTO workspace_memberships(workspace_id, user_id, role) VALUES ($1, $2, 'owner'), ($3, $4, 'owner')", [workspaceOne, userOne, workspaceTwo, userTwo]);
    const contextOne = await authorizeWorkspaceMember(userOne, workspaceOne);
    const contextTwo = await authorizeWorkspaceMember(userTwo, workspaceTwo);
    await assert.rejects(() => listProviderConnections({ ...contextTwo, workspaceId: workspaceOne }), WorkspaceAccessDenied);
    await assert.rejects(() => listWorkspaceTools({ ...contextTwo, workspaceId: workspaceOne }), WorkspaceAccessDenied);

    const fakeAdapter = {
      id: "test-provider", name: "Test provider",
      async validateCredential(value: string) { return value.startsWith("valid-") ? { ok: true, message: "Connection verified." } : { ok: false, message: "Provider rejected this key." }; },
    };
    const adapters = { "test-provider": fakeAdapter };
    assert.deepEqual(await connectProvider(contextOne, "test-provider", "invalid-key", adapters), { ok: false, message: "Provider rejected this key." });
    assert.equal((await listProviderConnections(contextOne)).length, 0, "invalid credentials are not persisted");
    assert.equal((await connectProvider(contextOne, "test-provider", "valid-original-key", adapters)).ok, true);
    let connections = await listProviderConnections(contextOne);
    assert.equal(connections[0].status, "connected");
    assert.ok(!JSON.stringify(connections).includes("valid-original-key"), "provider summaries never include credentials");
    let stored = await db.query<{ encrypted_secret: Buffer }>("SELECT encrypted_secret FROM provider_connections WHERE workspace_id = $1 AND provider = 'test-provider'", [workspaceOne]);
    assert.notEqual(stored.rows[0].encrypted_secret.toString("utf8"), "valid-original-key");
    assert.equal(decryptIntegrationCredential(stored.rows[0].encrypted_secret), "valid-original-key");
    assert.equal((await testProviderConnection(contextOne, "test-provider", adapters)).ok, true, "saved credential can be tested server-side");
    assert.equal((await connectProvider(contextOne, "test-provider", "valid-updated-key", adapters)).ok, true, "credential can be updated");
    stored = await db.query<{ encrypted_secret: Buffer }>("SELECT encrypted_secret FROM provider_connections WHERE workspace_id = $1 AND provider = 'test-provider'", [workspaceOne]);
    assert.equal(decryptIntegrationCredential(stored.rows[0].encrypted_secret), "valid-updated-key");
    assert.deepEqual(await connectProvider(contextOne, "test-provider", "invalid-replacement", adapters), { ok: false, message: "Provider rejected this key." });
    stored = await db.query<{ encrypted_secret: Buffer }>("SELECT encrypted_secret FROM provider_connections WHERE workspace_id = $1 AND provider = 'test-provider'", [workspaceOne]);
    assert.equal(decryptIntegrationCredential(stored.rows[0].encrypted_secret), "valid-updated-key", "failed replacement leaves the existing credential intact");
    assert.equal((await listProviderConnections(contextTwo)).length, 0, "provider connections do not cross workspace boundaries");
    assert.equal((await testProviderConnection(contextTwo, "test-provider", adapters)).ok, false);
    assert.equal(await disconnectProvider(contextTwo, "test-provider"), false);
    const eventPayloads = await db.query<{ payload: unknown }>("SELECT payload FROM workspace_events WHERE workspace_id = $1 AND event_type LIKE 'integration.provider.%'", [workspaceOne]);
    assert.ok(!JSON.stringify(eventPayloads.rows).includes("valid-updated-key"), "integration events never contain credentials");
    assert.equal(await disconnectProvider(contextOne, "test-provider"), true);
    const disconnected = await db.query<{ encrypted_secret: Buffer | null; status: string }>("SELECT encrypted_secret, status FROM provider_connections WHERE workspace_id = $1 AND provider = 'test-provider'", [workspaceOne]);
    assert.equal(disconnected.rows[0].status, "disconnected");
    assert.equal(disconnected.rows[0].encrypted_secret, null, "disconnect removes stored ciphertext");

    const toolId = await createWorkspaceTool(contextOne, { name: "Internal search", description: "Search internal sources", adapterId: "custom", configuration: { basePath: "/search", responseFormat: "json" } });
    assert.equal((await listWorkspaceTools(contextOne)).length, 1);
    assert.equal((await listWorkspaceTools(contextTwo)).length, 0, "tool definitions are workspace-scoped");
    assert.equal(await updateWorkspaceTool(contextTwo, toolId, { name: "Stolen", description: "", adapterId: "custom", configuration: {} }), false);
    assert.equal(await disconnectWorkspaceTool(contextTwo, toolId), false);
    assert.equal(await deleteWorkspaceTool(contextTwo, toolId), false);
    assert.equal(await updateWorkspaceTool(contextOne, toolId, { name: "Internal search updated", description: "Updated description", adapterId: "custom", configuration: { basePath: "/v2/search" } }), true);
    assert.equal(await disconnectWorkspaceTool(contextOne, toolId), true);
    assert.equal((await listWorkspaceTools(contextOne))[0].connection_status, "disconnected");
    assert.equal(await deleteWorkspaceTool(contextOne, toolId), true);

    console.log("Stage 6 integration passed: AES-GCM encryption and tamper detection, safe OpenAI adapter handling, provider connect/test/update/disconnect, tool CRUD/config validation, access control, and workspace isolation.");
  } finally {
    if (workspaceIds.length) await db.query("DELETE FROM workspaces WHERE id = ANY($1::uuid[])", [workspaceIds]);
    if (userIds.length) await db.query("DELETE FROM users WHERE id = ANY($1::uuid[])", [userIds]);
    await db.end();
    if (previousEncryptionKey === undefined) delete process.env.INTEGRATION_ENCRYPTION_KEY;
    else process.env.INTEGRATION_ENCRYPTION_KEY = previousEncryptionKey;
  }
}

void main();
