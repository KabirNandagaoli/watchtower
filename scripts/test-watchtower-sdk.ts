import assert from "node:assert/strict";
import { WatchtowerClient, WatchtowerAuthorizationError, type WatchtowerExecutionPermit } from "../sdk/typescript/index";

const credential = `wta_${"a".repeat(48)}`;
const call = {
  action: "external.share",
  toolName: "external.share",
  arguments: { fileId: "file-123", recipient: "reviewer@example.test" },
  target: "workspace-file:file-123",
};

function response(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

async function main() {
  let allowExecuted = false;
  const allowClient = new WatchtowerClient({
    baseUrl: "https://watchtower.example",
    credential,
    fetcher: async () => response({ ok: true, decision: "ALLOW" }),
  });
  const allowed = await allowClient.authorizeAndExecute(call, async (authorized) => {
    allowExecuted = true;
    assert.deepEqual(authorized, { toolName: call.toolName, arguments: call.arguments, target: call.target });
    return "allowed";
  });
  assert.equal(allowed.result, "allowed");
  assert.equal(allowed.decision, "ALLOW");
  assert.equal(allowExecuted, true);

  const permit: WatchtowerExecutionPermit = {
    requestId: "8f5b3a91-2f43-4b2a-b7cb-4f04e73e55af",
    approvalId: "a7a6b0f0-2a13-4baf-8f8c-b8b7f11a0d5a",
    approvedBy: "owner-user",
    toolName: call.toolName,
    arguments: call.arguments,
    target: call.target,
    actionFingerprint: "a".repeat(64),
    consumedAt: new Date().toISOString(),
  };
  const queued = [
    response({ ok: true, decision: "REVIEW", approval: { id: permit.approvalId, status: "pending", expires_at: new Date(Date.now() + 5000).toISOString() } }, 202),
    response({ ok: true, decision: "REVIEW", approval: { id: permit.approvalId, status: "approved", expires_at: new Date(Date.now() + 5000).toISOString() } }, 202),
    response({ ok: true, execution: "authorized_once", executionPermit: permit }),
  ];
  const paths: string[] = [];
  let observedRequestId = "";
  let reviewedExecution: unknown;
  const reviewClient = new WatchtowerClient({
    baseUrl: "https://watchtower.example/",
    credential,
    pollIntervalMs: 100,
    approvalTimeoutMs: 2000,
    fetcher: async (input, init) => {
      paths.push(String(input));
      if (String(input).endsWith("/evaluate") && !observedRequestId) {
        observedRequestId = JSON.parse(String(init?.body)).requestId;
      }
      const next = queued.shift();
      if (!next) throw new Error("Unexpected extra gateway request.");
      if (String(input).endsWith("/consume")) {
        return response({ ok: true, execution: "authorized_once", executionPermit: { ...permit, requestId: observedRequestId } });
      }
      return next;
    },
  });
  const reviewed = await reviewClient.authorizeAndExecute(call, async (authorized) => {
    reviewedExecution = authorized;
    return "approved";
  });
  assert.equal(reviewed.decision, "REVIEW");
  assert.equal(reviewed.result, "approved");
  assert.deepEqual(paths.map((path) => path.split("/").pop()), ["evaluate", "evaluate", "consume"]);
  assert.deepEqual(reviewedExecution, { toolName: permit.toolName, arguments: permit.arguments, target: permit.target });

  let blockedExecution = false;
  const blockedClient = new WatchtowerClient({
    baseUrl: "https://watchtower.example",
    credential,
    fetcher: async () => response({ ok: true, decision: "BLOCK", reason: "Policy denied." }, 403),
  });
  await assert.rejects(
    blockedClient.authorizeAndExecute(call, async () => { blockedExecution = true; return "unsafe"; }),
    (error: unknown) => error instanceof WatchtowerAuthorizationError && error.decision === "BLOCK",
  );
  assert.equal(blockedExecution, false, "a blocked tool must never execute");

  await assert.rejects(
    reviewClient.authorizeAndExecute({ ...call, action: "read" }, async () => "unsafe"),
    WatchtowerAuthorizationError,
  );

  console.log("Watchtower SDK tests passed: allow, human approval, exact permit handoff and block-before-execution.");
}

void main().catch((error) => { console.error(error); process.exitCode = 1; });
