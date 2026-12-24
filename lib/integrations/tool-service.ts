import { workspaceScopedService } from "@/lib/db-scope";
import "server-only";
import type { PoolClient } from "pg";
import { db } from "@/lib/db";
import { authorizeWorkspaceMember, type WorkspaceContext } from "@/lib/workspace-access";
import { writeWorkspaceEvent } from "@/lib/workspace-records";
import { toolAdapters } from "@/lib/integrations/tool-registry";

export type ToolInput = { name: string; description: string; adapterId: string; configuration: Record<string, unknown> };
export type WorkspaceTool = ToolInput & { id: string; connection_status: "registered" | "connected" | "disconnected" | "error"; last_error: string | null; created_at: Date; updated_at: Date };
const sensitiveName = /(secret|token|credential|password|api[_-]?key|authorization)/i;
const sensitiveValue = /(?:\bsk-[A-Za-z0-9_-]{20,}\b|\bBearer\s+\S{10,})/i;

export function validateToolConfiguration(configuration: Record<string, unknown>) {
  let serialized: string;
  try { serialized = JSON.stringify(configuration); }
  catch { return { valid: false as const, message: "Configuration must be valid JSON." }; }
  if (Buffer.byteLength(serialized, "utf8") > 8192) return { valid: false as const, message: "Configuration must be 8 KB or smaller." };
  const visit = (value: unknown): boolean => {
    if (Array.isArray(value)) return value.every(visit);
    if (!value || typeof value !== "object") return typeof value !== "string" || !sensitiveValue.test(value);
    return Object.entries(value).every(([key, child]) => !sensitiveName.test(key) && visit(child));
  };
  if (!visit(configuration)) return { valid: false as const, message: "Tool configuration cannot contain credentials or secrets." };
  return { valid: true as const, message: "Configuration is valid." };
}

function normalizeTool(input: ToolInput) {
  const name = input.name.trim();
  const description = input.description.trim();
  if (!name || name.length > 100 || description.length > 2000) throw new Error("Invalid tool details.");
  const adapter = toolAdapters[input.adapterId];
  if (!adapter) throw new Error("Unknown tool adapter.");
  const configResult = validateToolConfiguration(input.configuration);
  if (!configResult.valid || !adapter.validateConfiguration(input.configuration).valid) throw new Error(configResult.message);
  let configuration: Record<string, unknown>;
  try { configuration = JSON.parse(JSON.stringify(input.configuration)) as Record<string, unknown>; }
  catch { throw new Error("Configuration must be valid JSON."); }
  return { name, description, adapterId: input.adapterId, configuration };
}

async function logToolEvent(client: PoolClient, context: WorkspaceContext, eventType: string, id: string, name: string, adapterId: string) {
  await writeWorkspaceEvent(client, context, { eventType, entityType: "tool", entityId: id, payload: { name, adapterId } });
}

export function listToolAdapters() {
  return Object.values(toolAdapters).map(({ id, name }) => ({ id, name }));
}

async function listWorkspaceToolsImpl(context: WorkspaceContext): Promise<WorkspaceTool[]> {
  await authorizeWorkspaceMember(context.userId, context.workspaceId);
  const result = await db.query<WorkspaceTool>(
    `SELECT id, name, description, adapter_id AS "adapterId", configuration,
            connection_status, last_error, created_at, updated_at
     FROM workspace_tools WHERE workspace_id = $1 ORDER BY name`,
    [context.workspaceId],
  );
  return result.rows;
}

async function createWorkspaceToolImpl(context: WorkspaceContext, input: ToolInput) {
  await authorizeWorkspaceMember(context.userId, context.workspaceId);
  const tool = normalizeTool(input);
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const result = await client.query<{ id: string }>(
      `INSERT INTO workspace_tools(workspace_id, name, description, adapter_id, configuration, created_by, updated_by)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6, $6) RETURNING id`,
      [context.workspaceId, tool.name, tool.description, tool.adapterId, JSON.stringify(tool.configuration), context.userId],
    );
    await logToolEvent(client, context, "integration.tool.registered", result.rows[0].id, tool.name, tool.adapterId);
    await client.query("COMMIT");
    return result.rows[0].id;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally { client.release(); }
}

async function updateWorkspaceToolImpl(context: WorkspaceContext, toolId: string, input: ToolInput) {
  await authorizeWorkspaceMember(context.userId, context.workspaceId);
  const tool = normalizeTool(input);
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const result = await client.query<{ id: string }>(
      `UPDATE workspace_tools SET name = $3, description = $4, adapter_id = $5, configuration = $6::jsonb,
         updated_by = $7, updated_at = now()
       WHERE workspace_id = $1 AND id = $2 RETURNING id`,
      [context.workspaceId, toolId, tool.name, tool.description, tool.adapterId, JSON.stringify(tool.configuration), context.userId],
    );
    if (!result.rows[0]) { await client.query("ROLLBACK"); return false; }
    await logToolEvent(client, context, "integration.tool.updated", toolId, tool.name, tool.adapterId);
    await client.query("COMMIT");
    return true;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally { client.release(); }
}

async function disconnectWorkspaceToolImpl(context: WorkspaceContext, toolId: string) {
  await authorizeWorkspaceMember(context.userId, context.workspaceId);
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const result = await client.query<{ name: string; adapter_id: string }>(
      `UPDATE workspace_tools SET connection_status = 'disconnected', last_error = NULL, updated_by = $3, updated_at = now()
       WHERE workspace_id = $1 AND id = $2 RETURNING name, adapter_id`,
      [context.workspaceId, toolId, context.userId],
    );
    if (!result.rows[0]) { await client.query("ROLLBACK"); return false; }
    await logToolEvent(client, context, "integration.tool.disconnected", toolId, result.rows[0].name, result.rows[0].adapter_id);
    await client.query("COMMIT");
    return true;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally { client.release(); }
}

async function deleteWorkspaceToolImpl(context: WorkspaceContext, toolId: string) {
  await authorizeWorkspaceMember(context.userId, context.workspaceId);
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const result = await client.query<{ name: string; adapter_id: string }>("DELETE FROM workspace_tools WHERE workspace_id = $1 AND id = $2 RETURNING name, adapter_id", [context.workspaceId, toolId]);
    if (!result.rows[0]) { await client.query("ROLLBACK"); return false; }
    await logToolEvent(client, context, "integration.tool.deleted", toolId, result.rows[0].name, result.rows[0].adapter_id);
    await client.query("COMMIT");
    return true;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally { client.release(); }
}

export const listWorkspaceTools = workspaceScopedService(listWorkspaceToolsImpl);
export const createWorkspaceTool = workspaceScopedService(createWorkspaceToolImpl);
export const updateWorkspaceTool = workspaceScopedService(updateWorkspaceToolImpl);
export const disconnectWorkspaceTool = workspaceScopedService(disconnectWorkspaceToolImpl);
export const deleteWorkspaceTool = workspaceScopedService(deleteWorkspaceToolImpl);
