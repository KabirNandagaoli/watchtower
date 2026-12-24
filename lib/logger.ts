import "server-only";

type LogLevel = "info" | "warn" | "error";
const safeFieldNames = new Set(["component", "operation", "reason", "status", "durationMs", "route", "code"]);

export function writeLog(level: LogLevel, event: string, fields: Record<string, unknown> = {}) {
  const safe: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(fields)) {
    if (!safeFieldNames.has(key) || !["string", "number", "boolean"].includes(typeof value)) continue;
    safe[key] = typeof value === "string" ? value.slice(0, 80) : value as number | boolean;
  }
  const record = JSON.stringify({ timestamp: new Date().toISOString(), level, event: event.slice(0, 80), ...safe });
  if (level === "error") console.error(record);
  else if (level === "warn") console.warn(record);
  else console.info(record);
}
