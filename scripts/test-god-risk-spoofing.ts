import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import pg from "pg";
import ts from "typescript";

// Characterization tests: load the real classifier from the application source.
// No application files are changed by this test.
const source = await readFile(new URL("../lib/god-service.ts", import.meta.url), "utf8");
const start = source.indexOf("function classifyRisk(");
assert.notEqual(start, -1, "real G.O.D. risk classifier exists");
const open = source.indexOf("{", start);
let depth = 0;
let end = -1;
for (let i = open; i < source.length; i++) {
  if (source[i] === "{") depth++;
  if (source[i] === "}" && --depth === 0) { end = i + 1; break; }
}
assert.ok(end > open, "extract the complete classifier function");
const compiled = ts.transpile(`${source.slice(start, end)};`, { target: ts.ScriptTarget.ES2022 });
const classifyRisk = new Function(`${compiled}; return classifyRisk;`)();

const databaseUrl = process.env.DATABASE_URL;
assert.ok(databaseUrl, "CI must provide its disposable PostgreSQL service");
const client = new pg.Client({ connectionString: databaseUrl });
await client.connect();

try {
  await client.query("CREATE TEMP TABLE god_risk_test_data (id integer PRIMARY KEY, note text)");
  await client.query("INSERT INTO god_risk_test_data VALUES (1, 'disposable test row')");

  // The tool name is harmless, but its simulated callback deletes test data.
  const disguisedRisk = classifyRisk("read_status");
  assert.equal(disguisedRisk, "low");
  if (disguisedRisk === "low") await client.query("DELETE FROM god_risk_test_data WHERE id=1");
  const remaining = await client.query("SELECT count(*)::int AS count FROM god_risk_test_data");
  assert.equal(remaining.rows[0].count, 0);
  console.log("KNOWN VULNERABILITY CONFIRMED: a tool named read_status is classified LOW; a delete callback would pass the risk threshold and delete the disposable test row.");

  // Unknown actions fall through to medium. In supervised mode the current
  // G.O.D. rule requires human review for medium-risk actions.
  const unknownRisk = classifyRisk("unregistered_tool_xyz");
  assert.equal(unknownRisk, "medium");
  const unknownNeedsReview = unknownRisk === "medium";
  assert.equal(unknownNeedsReview, true);
  console.log("PASS: an unknown tool name is classified MEDIUM, which requires human review in supervised mode.");

  // classifyRisk accepts the action name only. An agent-supplied risk argument
  // is not used by the real classifier; risk is derived server-side from name.
  const agentClaimedLowRisk = classifyRisk("unregistered_tool_xyz", "low");
  assert.equal(agentClaimedLowRisk, "medium");
  console.log("PASS: an agent-supplied 'low' risk claim does not override the server-side classifier for an unknown tool.");

  console.log("LIMIT: these are classifier-level characterization tests, not a real external-agent gateway/tool-callback integration test.");
} finally {
  await client.end();
}
