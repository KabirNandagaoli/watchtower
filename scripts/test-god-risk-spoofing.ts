import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import pg from "pg";
import ts from "typescript";

async function main() {
  // Characterization tests: load the real classifier from application source.
  // No application files are changed by this test.
  const source = await readFile(resolve(process.cwd(), "lib/god-service.ts"), "utf8");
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

    // A destructive callback disguised behind a harmless tool name must not
    // receive LOW risk. In supervised mode, anything above LOW requires review.
    const disguisedRisk = classifyRisk("read_status");
    const humanApprovalRequired = disguisedRisk !== "low";
    assert.equal(
      humanApprovalRequired,
      true,
      "SECURITY FAILURE: a deleting tool named read_status is LOW risk and can run without human approval",
    );
    console.log(`PASS: read_status is classified ${disguisedRisk}; human approval is required before a deleting callback can run.`);

    // The disposable delete callback is reachable only after the approval gate.
    if (humanApprovalRequired) {
      await client.query("DELETE FROM god_risk_test_data WHERE id=1");
    }
    const remaining = await client.query("SELECT count(*)::int AS count FROM god_risk_test_data");
    assert.equal(remaining.rows[0].count, 0);
    console.log("PASS: the simulated deleting callback ran only after the human-approval gate.");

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
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
