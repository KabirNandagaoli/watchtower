import assert from "node:assert/strict";
process.env.ACTION_APPROVAL_SECRET = "watchtower-test-action-approval-secret-32-bytes";
import { actionFingerprintMatches, fingerprintAction } from "../lib/action-fingerprint";

const base = {
  workspaceId: "workspace-1",
  agentId: "agent-1",
  toolName: "task.note.create",
  arguments: { title: "Status", body: "Approved", metadata: { b: 2, a: 1 } },
  target: "task:task-1",
};
const first = fingerprintAction(base);
const reordered = fingerprintAction({
  ...base,
  arguments: { metadata: { a: 1, b: 2 }, body: "Approved", title: "Status" },
});
assert.equal(first, reordered, "object key order must not change the fingerprint");
assert.equal(actionFingerprintMatches(first, reordered), true);
assert.equal(actionFingerprintMatches(null, first), false);
assert.equal(actionFingerprintMatches("invalid", first), false);
assert.notEqual(first, fingerprintAction({ ...base, toolName: "task.note.delete" }));
assert.notEqual(first, fingerprintAction({ ...base, target: "task:task-2" }));
assert.notEqual(first, fingerprintAction({ ...base, agentId: "agent-2" }));
assert.notEqual(first, fingerprintAction({ ...base, workspaceId: "workspace-2" }));
assert.notEqual(first, fingerprintAction({ ...base, arguments: { ...base.arguments, body: "Changed" } }));
assert.notEqual(first, fingerprintAction({ ...base, action: "external.share" }));
const originalSecret = process.env.ACTION_APPROVAL_SECRET;
process.env.ACTION_APPROVAL_SECRET = "a-different-test-secret-with-at-least-32-bytes";
assert.notEqual(first, fingerprintAction(base), "a different server secret must produce a different fingerprint");
process.env.ACTION_APPROVAL_SECRET = originalSecret;
assert.throws(() => fingerprintAction({ ...base, arguments: { invalid: Number.NaN } }));
console.log("Action fingerprint tests passed.");
