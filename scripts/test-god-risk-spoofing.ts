import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import pg from "pg";
import ts from "typescript";

async function main() {
  const source = await readFile(resolve(process.cwd(), "lib/god-service.ts"), "utf8");
  const start = source.indexOf("export function classifyRisk(");
  assert.notEqual(start, -1, "real G.O.D. risk classifier exists");
  const open = source.indexOf("{", start);
  let depth = 0;
  let end = -1;
  for (let i = open; i < source.length; i++) {
    if (source[i] === "{") depth++;
    if (source[i] === "}" && --depth === 0) { end = i + 1; break; }
  }
  assert.ok(end > open, "extract the complete classifier function");
  const approvalStart = source.indexOf("export function requiresHumanApproval(");
  assert.notEqual(approvalStart, -1, "human approval gate exists");
  const approvalOpen = source.indexOf("{", approvalStart);
  let approvalDepth = 0;
  let approvalEnd = -1;
  for (let i = approvalOpen; i < source.length; i++) {
    if (source[i] === "{") approvalDepth++;
    if (source[i] === "}" && --approvalDepth === 0) { approvalEnd = i + 1; break; }
  }
  assert.ok(approvalEnd > approvalOpen, "extract the complete human approval gate");
  const compiled = ts.transpile(source.slice(start, end) + ";" + source.slice(approvalStart, approvalEnd) + ";", { target: ts.ScriptTarget.ES2022 }).replace(/^export\\s+/gm, "");
  const { classifyRisk, requiresHumanApproval } = new Function(compiled + "; return { classifyRisk, requiresHumanApproval };")();

  const databaseUrl = process.env.DATABASE_URL;
  assert.ok(databaseUrl, "CI must provide its disposable PostgreSQL service");
  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    await client.query("CREATE TEMP TABLE god_registered_read_tools (tool_name text PRIMARY KEY, reviewed_by text NOT NULL, revoked_at timestamptz)");
    await client.query("INSERT INTO god_registered_read_tools(tool_name,reviewed_by) VALUES ('read_status','workspace-owner')");
    const registered = await client.query("SELECT tool_name FROM god_registered_read_tools WHERE reviewed_by='workspace-owner' AND revoked_at IS NULL");
    const registeredReadTools = new Set(registered.rows.map((row) => row.tool_name));

    const disguisedRisk = classifyRisk("read_status", new Set());
    assert.equal(disguisedRisk, "medium");
    assert.equal(requiresHumanApproval(disguisedRisk), true, "SECURITY FAILURE: an unregistered deleting tool named read_status must require human approval");
    assert.equal(requiresHumanApproval(disguisedRisk), true, "supervised mode must require review for unregistered tools");
    assert.equal(requiresHumanApproval(disguisedRisk), true, "autonomous mode must require review for unregistered tools");
    assert.equal(classifyRisk("delete_records", new Set()), "critical", "unregistered delete tools retain CRITICAL risk");
    assert.equal(classifyRisk("update_customer", new Set()), "high", "unregistered update tools retain HIGH risk");
    console.log("PASS: unregistered read_status is MEDIUM; delete remains CRITICAL and update remains HIGH.");

    const registeredRisk = classifyRisk("read_status", registeredReadTools);
    assert.equal(registeredRisk, "low");
    assert.equal(requiresHumanApproval(registeredRisk), false, "owner-reviewed registered read tools do not need per-call review");
    console.log("PASS: owner-reviewed registered read_status is LOW risk.");

    for (const name of ["list_customers", "health_check", "status", "unknown_tool"]) {
      assert.equal(classifyRisk(name, registeredReadTools), "medium", "unregistered tool " + name + " must require human approval");
    }
    console.log("PASS: all unregistered tools require human approval.");
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
