import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:net";

const runner = new URL("./start-production.mjs", import.meta.url);
const dummyEncryptionKey = "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=";
const invalid = spawnSync(process.execPath, [runner.pathname], {
  cwd: process.cwd(),
  encoding: "utf8",
  env: { NODE_ENV: "production" },
});
assert.notEqual(invalid.status, 0, "production startup rejects missing required settings");
assert.match(invalid.stderr, /DATABASE_URL is required/);
assert.doesNotMatch(invalid.stderr, /password|token|secret=value/i);

const probe = createServer();
await new Promise((resolve) => probe.listen(0, "127.0.0.1", resolve));
const address = probe.address();
assert.ok(address && typeof address === "object");
await new Promise((resolve, reject) => probe.close((error) => error ? reject(error) : resolve()));
const port = address.port;
const app = spawn(process.execPath, [runner.pathname], {
  cwd: process.cwd(),
  env: {
    ...process.env,
    NODE_ENV: "production",
    PORT: String(port),
    APP_URL: "https://watchtower.example.test",
    DATABASE_URL: "postgresql://watchtower_local@127.0.0.1:54329/watchtower_dev?sslmode=verify-full",
    INTEGRATION_ENCRYPTION_KEY: dummyEncryptionKey,
    RATE_LIMIT_SECRET: "stage8-runtime-only-rate-limit-key-123456",
    SMTP_HOST: "127.0.0.1",
    SMTP_PORT: "1025",
    SMTP_FROM: "Watchtower <runtime-test@example.test>",
    TRUST_PROXY_HEADERS: "true",
    BETA_ADMIN_EMAILS: "beta-admin@example.test",
    BETA_ACCESS_MODE: "true",
  },
  stdio: ["ignore", "pipe", "pipe"],
});
let output = "";
app.stdout.on("data", (chunk) => { output += chunk.toString(); });
app.stderr.on("data", (chunk) => { output += chunk.toString(); });

try {
  const base = `http://127.0.0.1:${port}`;
  let login;
  for (let attempt = 0; attempt < 60; attempt += 1) {
    if (app.exitCode !== null) throw new Error(`Production server exited early (${app.exitCode}). ${output.replaceAll(dummyEncryptionKey, "[redacted]").slice(-1200)}`);
    try { login = await fetch(`${base}/login`, { signal: AbortSignal.timeout(1000) }); if (login.status === 200) break; }
    catch {}
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  assert.equal(login?.status, 200, "the production standalone server starts and serves the login screen");
  assert.equal(login.headers.get("strict-transport-security"), "max-age=63072000; includeSubDomains");
  assert.equal(login.headers.get("x-frame-options"), "DENY");
  const health = await fetch(`${base}/api/health`, { headers: { "x-real-ip": "127.0.0.5" }, signal: AbortSignal.timeout(5000) });
  assert.equal(health.status, 503, "the readiness endpoint reports the non-production local database connection as unavailable");
  assert.doesNotMatch(await health.text(), /DATABASE_URL|watchtower_local|RATE_LIMIT_SECRET/);
} finally {
  if (app.exitCode === null) {
    app.kill("SIGTERM");
    await new Promise((resolve) => {
      const timeout = setTimeout(() => { app.kill("SIGKILL"); resolve(); }, 12_000);
      app.once("exit", () => { clearTimeout(timeout); resolve(); });
    });
  }
}
assert.match(output, /"event":"startup.ready"/);
assert.match(output, /"event":"shutdown.requested"/);
assert.ok(!output.includes(dummyEncryptionKey), "startup and server logs do not include configured credentials");
console.log("Stage 8 runtime checks passed: production preflight, standalone startup, security headers, generic health failure, secret-free logs, and signal shutdown.");
