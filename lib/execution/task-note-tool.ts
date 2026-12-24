import { workspaceScopedService } from "@/lib/db-scope";
import "server-only";
import { db } from "@/lib/db";
import type { WorkspaceContext } from "@/lib/workspace-access";
import { writeWorkspaceEvent } from "@/lib/workspace-records";

export const taskNoteTool = {
  name: "task_add_note",
  action: "task.add_note",
  description: "Add a short note to the current task. This only writes a note inside Watchtower; it cannot contact external services.",
  parameters: {
    type: "object",
    additionalProperties: false,
    properties: { note: { type: "string", minLength: 1, maxLength: 2000 } },
    required: ["note"],
  },
};

export function validateTaskNoteArguments(value: unknown): { valid: true; note: string } | { valid: false } {
  if (!value || typeof value !== "object" || Array.isArray(value)) return { valid: false };
  const input = value as Record<string, unknown>;
  if (Object.keys(input).length !== 1 || typeof input.note !== "string") return { valid: false };
  const note = input.note.trim();
  if (!note || note.length > 2000) return { valid: false };
  return { valid: true, note };
}

async function executeTaskNoteImpl(context: WorkspaceContext, executionId: string, taskId: string, actionId: string, note: string) {
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const running = await client.query(
      "SELECT 1 FROM agent_executions WHERE workspace_id = $1 AND id = $2 AND task_id = $3 AND status = 'running' FOR UPDATE",
      [context.workspaceId, executionId, taskId],
    );
    if (!running.rowCount) { await client.query("ROLLBACK"); return null; }
    const saved = await client.query<{ id: string }>(
      "INSERT INTO task_notes(workspace_id, task_id, execution_id, body) VALUES ($1, $2, $3, $4) RETURNING id",
      [context.workspaceId, taskId, executionId, note],
    );
    const action = await client.query("UPDATE execution_actions SET status = 'executed', result = $3::jsonb, updated_at = now() WHERE workspace_id = $1 AND id = $2 AND execution_id = $4 AND status = 'executing'", [context.workspaceId, actionId, JSON.stringify({ noteId: saved.rows[0].id, taskId, message: "Note saved to the task." }), executionId]);
    if (action.rowCount !== 1) { await client.query("ROLLBACK"); return null; }
    await writeWorkspaceEvent(client, context, { eventType: "execution.action.executed", entityType: "agent_execution", entityId: executionId, payload: { action: "task.add_note", actionId } });
    await client.query("COMMIT");
    return { noteId: saved.rows[0].id, taskId, message: "Note saved to the task." };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally { client.release(); }
}

export const executeTaskNote = workspaceScopedService(executeTaskNoteImpl);
