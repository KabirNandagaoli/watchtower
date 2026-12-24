import { readdir, readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const { Client } = pg;
const root = dirname(dirname(fileURLToPath(import.meta.url)));
const migrationsDir = join(root, "db", "migrations");
try {
  const envText = await readFile(join(root, ".env.local"), "utf8");
  for (const line of envText.split(/\r?\n/)) {
    const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (match && !process.env[match[1]]) process.env[match[1]] = match[2];
  }
} catch {}
const migrationDatabaseUrl = process.env.MIGRATION_DATABASE_URL ?? process.env.DATABASE_URL;
const client = new Client({ connectionString: migrationDatabaseUrl });

if (!migrationDatabaseUrl) throw new Error("MIGRATION_DATABASE_URL (or DATABASE_URL for older local setups) is required.");
if (process.env.NODE_ENV === "production") {
  if (process.env.ALLOW_PRODUCTION_MIGRATIONS !== "true") throw new Error("Set ALLOW_PRODUCTION_MIGRATIONS=true for an explicit production migration run.");
  const databaseUrl = new URL(migrationDatabaseUrl);
  if (databaseUrl.searchParams.get("sslmode") !== "verify-full") throw new Error("Production migrations require DATABASE_URL with sslmode=verify-full.");
}

await client.connect();
try {
  await client.query("SELECT pg_advisory_lock(hashtext('watchtower:migrations'))");
  await client.query("CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())");
  await client.query("ALTER TABLE schema_migrations ADD COLUMN IF NOT EXISTS checksum text");
  const applied = new Map((await client.query("SELECT name, checksum FROM schema_migrations")).rows.map((row) => [row.name, row.checksum]));
  const files = (await readdir(migrationsDir)).filter((name) => name.endsWith(".sql")).sort();
  for (const name of files) {
    const contents = await readFile(join(migrationsDir, name), "utf8");
    const checksum = createHash("sha256").update(contents).digest("hex");
    if (applied.has(name)) {
      const existing = applied.get(name);
      if (existing && existing !== checksum) throw new Error(`Applied migration ${name} has changed. Add a new migration instead of editing it.`);
      if (!existing) await client.query("UPDATE schema_migrations SET checksum = $2 WHERE name = $1", [name, checksum]);
      continue;
    }
    await client.query("BEGIN");
    try {
      await client.query(contents);
      await client.query("INSERT INTO schema_migrations(name, checksum) VALUES ($1, $2)", [name, checksum]);
      await client.query("COMMIT");
      console.log(`Applied ${name}`);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    }
  }
} finally {
  await client.query("SELECT pg_advisory_unlock(hashtext('watchtower:migrations'))").catch(() => {});
  await client.end();
}
