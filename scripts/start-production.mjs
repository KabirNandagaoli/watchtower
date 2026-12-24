import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { Buffer } from "node:buffer";

process.env.NODE_ENV = "production";
const problems = [];
const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) problems.push("DATABASE_URL is required.");
else try {
  const url = new URL(databaseUrl);
  if (!["postgres:", "postgresql:"].includes(url.protocol)) problems.push("DATABASE_URL must use PostgreSQL.");
  if (url.searchParams.get("sslmode") !== "verify-full") problems.push("Production DATABASE_URL must set sslmode=verify-full.");
} catch { problems.push("DATABASE_URL must be a valid PostgreSQL URL."); }
const appUrl = process.env.APP_URL;
if (!appUrl) problems.push("APP_URL is required.");
else try {
  const url = new URL(appUrl);
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash || url.pathname !== "/") problems.push("Production APP_URL must be an HTTPS origin without credentials, path, query or fragment.");
} catch { problems.push("APP_URL must be a valid HTTPS URL."); }
const encryptionKey = (process.env.INTEGRATION_ENCRYPTION_KEY ?? "").trim();
const encryptionBytes = /^[a-f0-9]{64}$/i.test(encryptionKey) ? Buffer.from(encryptionKey, "hex") : Buffer.from(encryptionKey, "base64");
if (!encryptionKey || encryptionBytes.length !== 32 || !/^[a-f0-9]{64}$/i.test(encryptionKey) && encryptionBytes.toString("base64") !== encryptionKey) problems.push("INTEGRATION_ENCRYPTION_KEY must be a valid 32-byte base64 or hex key.");
if (!process.env.RATE_LIMIT_SECRET || Buffer.byteLength(process.env.RATE_LIMIT_SECRET, "utf8") < 32) problems.push("RATE_LIMIT_SECRET must contain at least 32 bytes.");
if (!process.env.SMTP_HOST?.trim()) problems.push("SMTP_HOST is required in production.");
const smtpPort = Number(process.env.SMTP_PORT);
if (!Number.isInteger(smtpPort) || smtpPort < 1 || smtpPort > 65535) problems.push("SMTP_PORT must be a valid port number.");
if (!process.env.SMTP_FROM?.trim()) problems.push("SMTP_FROM is required in production.");
if (Boolean(process.env.SMTP_USER) !== Boolean(process.env.SMTP_PASSWORD)) problems.push("SMTP_USER and SMTP_PASSWORD must be configured together.");
if (process.env.TRUST_PROXY_HEADERS !== "true") problems.push("Set TRUST_PROXY_HEADERS=true only when a trusted reverse proxy overwrites X-Real-IP.");
const betaAdmins = (process.env.BETA_ADMIN_EMAILS ?? "").split(",").map((email) => email.trim()).filter(Boolean);
if (!betaAdmins.length || betaAdmins.some((email) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) problems.push("BETA_ADMIN_EMAILS must contain administrator email addresses.");
if (process.env.BETA_ACCESS_MODE !== "true") problems.push("BETA_ACCESS_MODE=true is required for production beta access control.");
if (problems.length) {
  console.error(JSON.stringify({ timestamp: new Date().toISOString(), level: "error", event: "startup.configuration_invalid", problems }));
  process.exit(1);
}
if (!existsSync(".next/standalone/server.js")) {
  console.error(JSON.stringify({ timestamp: new Date().toISOString(), level: "error", event: "startup.build_missing" }));
  process.exit(1);
}
const port = String(process.env.PORT ?? "3000");
if (!/^\d{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535) {
  console.error(JSON.stringify({ timestamp: new Date().toISOString(), level: "error", event: "startup.port_invalid" }));
  process.exit(1);
}
const server = spawn(process.execPath, ["server.js"], {
  cwd: ".next/standalone",
  stdio: "inherit",
  env: { ...process.env, NODE_ENV: "production", PORT: port, HOSTNAME: process.env.HOSTNAME ?? "0.0.0.0" },
});
console.info(JSON.stringify({ timestamp: new Date().toISOString(), level: "info", event: "startup.ready" }));
let shuttingDown = false;
function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  if (server.exitCode !== null) return;
  console.info(JSON.stringify({ timestamp: new Date().toISOString(), level: "info", event: "shutdown.requested", signal }));
  server.kill(signal);
  const timeout = setTimeout(() => server.kill("SIGKILL"), 10_000);
  timeout.unref();
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
server.on("error", () => process.exit(1));
server.on("exit", (code, signal) => {
  if (signal && !shuttingDown) process.exitCode = 1;
  else process.exitCode = code ?? 0;
});
