import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

export const ACTION_FINGERPRINT_VERSION = 2;
export const ACTION_APPROVAL_TTL_MS = 10 * 60 * 1000;

type JsonPrimitive = null | boolean | number | string;
type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };

function canonicalJson(value: unknown, seen = new Set<object>()): string {
  if (value === null || typeof value === "string" || typeof value === "boolean") return JSON.stringify(value);
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error("Action arguments contain a non-finite number.");
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    if (seen.has(value)) throw new Error("Action arguments contain a cycle.");
    seen.add(value);
    const result = "[" + value.map((item) => canonicalJson(item, seen)).join(",") + "]";
    seen.delete(value);
    return result;
  }
  if (typeof value === "object") {
    const object = value as Record<string, unknown>;
    if (seen.has(object)) throw new Error("Action arguments contain a cycle.");
    seen.add(object);
    const keys = Object.keys(object).sort();
    const result = "{" + keys.map((key) => {
      const item = object[key];
      if (item === undefined) throw new Error("Action arguments cannot contain undefined.");
      return JSON.stringify(key) + ":" + canonicalJson(item, seen);
    }).join(",") + "}";
    seen.delete(object);
    return result;
  }
  throw new Error("Action arguments must be JSON values.");
}

export function fingerprintAction(input: {
  workspaceId: string;
  agentId: string;
  toolName: string;
  arguments: unknown;
  target: string;
  action?: string;
}): string {
  const payload = {
    version: ACTION_FINGERPRINT_VERSION,
    workspaceId: input.workspaceId,
    agentId: input.agentId,
    toolName: input.toolName,
    arguments: input.arguments as JsonValue,
    target: input.target,
    ...(input.action ? { action: input.action } : {}),
  };
  const secret = process.env.ACTION_APPROVAL_SECRET ?? "";
  if (Buffer.byteLength(secret, "utf8") < 32 || secret.trim().length < 32) {
    throw new Error("ACTION_APPROVAL_SECRET must contain at least 32 bytes.");
  }
  return createHmac("sha256", secret).update(canonicalJson(payload), "utf8").digest("hex");
}

export function actionFingerprintMatches(expected: string | null, actual: string): boolean {
  if (!expected || !/^[a-f0-9]{64}$/.test(expected) || !/^[a-f0-9]{64}$/.test(actual)) return false;
  return timingSafeEqual(Buffer.from(expected, "hex"), Buffer.from(actual, "hex"));
}
