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
  await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version text PRIMARY KEY,
    name text,
    checksum text NOT NULL,
    applied_at timestamptz NOT NULL DEFAULT now()
  )`);
  const columnsResult = await client.query<{ column_name: string }>(
    "SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='schema_migrations'",
  );
  const columns = new Set(columnsResult.rows.map((row) => row.column_name));
  if (!columns.has("checksum")) {
    await client.query("ALTER TABLE schema_migrations ADD COLUMN checksum text");
    columns.add("checksum");
  }
  const versioned = columns.has("version");
  const named = columns.has("name");
  if (!versioned && !named) throw new Error("schema_migrations has neither a version nor a name column; refusing to run migrations.");

  const files = (await readdir(migrationsDir)).filter((name) => name.endsWith(".sql")).sort();
  if (versioned) {
    const applied = new Map((await client.query<{ version: string; checksum: string | null }>(
      "SELECT version, checksum FROM schema_migrations",
    )).rows.map((row) => [row.version, row.checksum]));
    for (const name of files) {
      const version = /^(\\d{4})_/.exec(name)?.[1];
      if (!version) throw new Error(`Migration filename does not begin with a four-digit version: ${name}`);
      const contents = await readFile(join(migrationsDir, name), "utf8");
      const checksum = createHash("sha256").update(contents).digest("hex");
      if (applied.has(version)) {
        const existing = applied.get(version);
        if (existing && existing !== checksum) throw new Error(`Applied migration ${name} has changed. Add a new migration instead of editing it.`);
        if (!existing) await client.query("UPDATE schema_migrations SET checksum = $2 WHERE version = $1", [version, checksum]);
        continue;
      }
      await client.query("BEGIN");
      try {
        if (named) {
          await client.query(contents);
          await client.query("INSERT INTO schema_migrations(version,name,checksum) VALUES ($1,$2,$3)", [version,name,checksum]);
        } else {
          await client.query(contents);
          await client.query("INSERT INTO schema_migrations(version,checksum) VALUES ($1,$2)", [version,checksum]);
        }
        await client.query("COMMIT");
        console.log(`Applied ${name}`);
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      }
    }
  } else {
    const applied = new Map((await client.query<{ name: string; checksum: string | null }>(
      "SELECT name, checksum FROM schema_migrations",
    )).rows.map((row) => [row.name, row.checksum]));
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
  }
} finally {
  await client.query("SELECT pg_advisory_unlock(hashtext('watchtower:migrations'))").catch(() => {});
  await client.end();
}
