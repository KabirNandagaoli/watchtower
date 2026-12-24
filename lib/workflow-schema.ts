export const workflowNodeTypes = ["trigger", "agent", "tool", "condition", "approval", "end"] as const;
export type WorkflowNodeType = typeof workflowNodeTypes[number];
export type WorkflowNode = { id: string; type: WorkflowNodeType; title: string; x: number; y: number; config: Record<string, unknown> };
export type WorkflowEdge = { id: string; from: string; to: string; label?: string };
export type WorkflowDefinition = { version: 1; nodes: WorkflowNode[]; edges: WorkflowEdge[] };
const nodeIdPattern = /^[a-zA-Z0-9_-]{1,64}$/;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const actionPattern = /^[a-z][a-z0-9_.:-]{0,99}$/;
const titles: Record<WorkflowNodeType, string> = { trigger: "Manual trigger", agent: "AI agent", tool: "Tool action", condition: "Condition", approval: "Approval", end: "Finish" };

export function starterWorkflowTemplates(): { id: string; name: string; description: string; definition: WorkflowDefinition }[] {
  return [
    { id: "agent", name: "Manual agent run", description: "Start a bounded agent task when a member runs this workflow.", definition: { version: 1, nodes: [{ id: "trigger", type: "trigger", title: "Manual trigger", x: 80, y: 240, config: { trigger: "manual" } }, { id: "agent", type: "agent", title: "Run an agent", x: 430, y: 240, config: { agentId: "" } }, { id: "end", type: "end", title: "Finish", x: 780, y: 240, config: {} }], edges: [{ id: "e-trigger-agent", from: "trigger", to: "agent" }, { id: "e-agent-end", from: "agent", to: "end" }] } },
    { id: "approval", name: "Approval-gated agent run", description: "Pause for a policy-backed human review before starting an agent task.", definition: { version: 1, nodes: [{ id: "trigger", type: "trigger", title: "Manual trigger", x: 70, y: 240, config: { trigger: "manual" } }, { id: "approval", type: "approval", title: "Request approval", x: 370, y: 240, config: { action: "automation.approve" } }, { id: "agent", type: "agent", title: "Run an agent", x: 680, y: 240, config: { agentId: "" } }, { id: "end", type: "end", title: "Finish", x: 980, y: 240, config: {} }], edges: [{ id: "e-trigger-approval", from: "trigger", to: "approval" }, { id: "e-approval-agent", from: "approval", to: "agent" }, { id: "e-agent-end", from: "agent", to: "end" }] } },
    { id: "condition", name: "Priority-based workflow", description: "Continue to an agent only when the selected task meets a simple condition.", definition: { version: 1, nodes: [{ id: "trigger", type: "trigger", title: "Manual trigger", x: 50, y: 240, config: { trigger: "manual" } }, { id: "condition", type: "condition", title: "Check priority", x: 340, y: 240, config: { field: "task.priority", operator: "equals", value: "high" } }, { id: "agent", type: "agent", title: "Run an agent", x: 680, y: 120, config: { agentId: "" } }, { id: "finish", type: "end", title: "Finish", x: 680, y: 370, config: {} }, { id: "done", type: "end", title: "Finish run", x: 990, y: 120, config: {} }], edges: [{ id: "e-trigger-condition", from: "trigger", to: "condition" }, { id: "e-condition-agent", from: "condition", to: "agent", label: "yes" }, { id: "e-condition-finish", from: "condition", to: "finish", label: "no" }, { id: "e-agent-done", from: "agent", to: "done" }] } },
  ];
}

export function emptyWorkflowDefinition(): WorkflowDefinition { return starterWorkflowTemplates()[0].definition; }

export function validateWorkflowDefinition(input: unknown, publishing = false) {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!input || typeof input !== "object" || Array.isArray(input)) return { errors: ["Workflow definition must be an object."], warnings };
  const value = input as Partial<WorkflowDefinition>;
  if (value.version !== 1 || !Array.isArray(value.nodes) || !Array.isArray(value.edges)) return { errors: ["Workflow definition version or graph is invalid."], warnings };
  if (value.nodes.length < 2 || value.nodes.length > 40) errors.push("Add between 2 and 40 workflow nodes.");
  if (value.edges.length > 80) errors.push("A workflow can have at most 80 connections.");
  const ids = new Set<string>();
  const nodes = value.nodes as WorkflowNode[];
  for (const [index, raw] of nodes.entries()) {
    const node = raw as WorkflowNode;
    if (!node || typeof node !== "object" || !nodeIdPattern.test(node.id) || ids.has(node.id)) { errors.push(`Node ${index + 1} has an invalid or duplicate identifier.`); continue; }
    ids.add(node.id);
    if (!workflowNodeTypes.includes(node.type)) { errors.push(`Node ${node.id} has an unsupported type.`); continue; }
    if (typeof node.title !== "string" || !node.title.trim() || node.title.length > 100) errors.push(`Node ${node.id} needs a title under 100 characters.`);
    if (!Number.isFinite(node.x) || !Number.isFinite(node.y) || node.x < 0 || node.y < 0 || node.x > 5000 || node.y > 5000) errors.push(`Node ${node.id} has an invalid canvas position.`);
    if (!node.config || typeof node.config !== "object" || Array.isArray(node.config)) { errors.push(`Node ${node.id} configuration must be an object.`); continue; }
    if (node.type === "trigger" && node.config.trigger !== "manual") errors.push("Only manual triggers are available in this release.");
    if (node.type === "agent" && (node.config.agentId === "" || node.config.agentId === undefined)) warnings.push(`Select an agent for “${node.title}” before publishing.`);
    else if (node.type === "agent" && (typeof node.config.agentId !== "string" || !uuidPattern.test(node.config.agentId))) errors.push(`Node ${node.id} must reference a valid workspace agent.`);
    if (node.type === "tool") {
      if (typeof node.config.toolId !== "string" || !uuidPattern.test(node.config.toolId)) warnings.push(`Select a registered tool for “${node.title}”.`);
      if (typeof node.config.action !== "string" || !actionPattern.test(node.config.action)) warnings.push(`Set a valid action for “${node.title}”.`);
    }
    if (node.type === "condition") {
      if (!["task.priority", "task.status", "task.title"].includes(String(node.config.field))) errors.push(`Condition ${node.id} must inspect an allowed task field.`);
      if (node.config.operator !== "equals") errors.push(`Condition ${node.id} uses an unsupported operator.`);
      if (typeof node.config.value !== "string" || node.config.value.length > 160) errors.push(`Condition ${node.id} needs a value under 160 characters.`);
    }
    if (node.type === "approval" && (typeof node.config.action !== "string" || !actionPattern.test(node.config.action))) errors.push(`Approval ${node.id} needs a valid policy action name.`);
  }
  const triggers = nodes.filter((node) => node.type === "trigger");
  if (triggers.length !== 1) errors.push("A workflow must have exactly one trigger.");
  if (!nodes.some((node) => node.type === "end")) errors.push("Add at least one Finish node.");
  const edges = value.edges as WorkflowEdge[];
  const edgeKeys = new Set<string>();
  const edgeIds = new Set<string>();
  for (const [index, edge] of edges.entries()) {
    if (!edge || !nodeIdPattern.test(edge.id) || edgeIds.has(edge.id) || !ids.has(edge.from) || !ids.has(edge.to) || edge.from === edge.to) { errors.push(`Connection ${index + 1} has an invalid or duplicate identifier or endpoint.`); continue; }
    edgeIds.add(edge.id);
    const key = `${edge.from}\0${edge.to}\0${edge.label ?? ""}`;
    if (edgeKeys.has(key)) errors.push("Duplicate workflow connections are not allowed.");
    edgeKeys.add(key);
  }
  const adjacency = new Map(nodes.map((node) => [node.id, edges.filter((edge) => edge.from === node.id).map((edge) => edge.to)]));
  const visiting = new Set<string>(); const visited = new Set<string>();
  const visit = (id: string): boolean => { if (visiting.has(id)) return false; if (visited.has(id)) return true; visiting.add(id); for (const next of adjacency.get(id) ?? []) if (!visit(next)) return false; visiting.delete(id); visited.add(id); return true; };
  if (triggers[0] && !visit(triggers[0].id)) errors.push("Workflow connections must not contain cycles.");
  if (triggers[0] && visited.size !== nodes.length) errors.push("Every node must be connected to the workflow trigger.");
  for (const node of nodes.filter((item) => item.type === "condition")) {
    const outgoing = edges.filter((edge) => edge.from === node.id);
    if (outgoing.length !== 2 || !outgoing.some((edge) => edge.label === "yes") || !outgoing.some((edge) => edge.label === "no")) errors.push(`Condition “${node.title}” needs one yes and one no connection.`);
  }
  for (const node of nodes) {
    const outgoing = edges.filter((edge) => edge.from === node.id);
    if (node.type === "end" && outgoing.length) errors.push(`Finish node “${node.title}” cannot have outgoing connections.`);
    if (node.type !== "end" && node.type !== "condition" && outgoing.length !== 1) errors.push(`Node “${node.title}” needs exactly one outgoing connection.`);
    if (node.type === "condition" && outgoing.length !== 2) errors.push(`Condition “${node.title}” needs exactly two outgoing connections.`);
  }
  const ends = new Set(nodes.filter((node) => node.type === "end").map((node) => node.id));
  const reachesEnd = (nodeId: string, seen = new Set<string>()): boolean => {
    if (ends.has(nodeId)) return true;
    if (seen.has(nodeId)) return false;
    seen.add(nodeId);
    return (adjacency.get(nodeId) ?? []).length > 0 && (adjacency.get(nodeId) ?? []).every((next) => reachesEnd(next, new Set(seen)));
  };
  for (const node of nodes) if (!reachesEnd(node.id)) errors.push(`Every path from “${node.title}” must reach a Finish node.`);
  const approval = nodes.find((node) => node.type === "approval");
  const agentNode = nodes.find((node) => node.type === "agent");
  if (approval && agentNode) {
    const withoutGate = (nodeId: string, seen = new Set<string>()): boolean => {
      if (nodeId === approval.id || seen.has(nodeId)) return false;
      if (nodeId === agentNode.id) return true;
      seen.add(nodeId);
      return (adjacency.get(nodeId) ?? []).some((next) => withoutGate(next, new Set(seen)));
    };
    if (triggers[0] && withoutGate(triggers[0].id)) errors.push("Every route to the agent must pass through the approval step.");
  }
  if (publishing && warnings.length) errors.push(...warnings);
  if (publishing && nodes.filter((node) => node.type === "agent").length !== 1) errors.push("A published manual automation must contain exactly one AI agent step.");
  return { errors: [...new Set(errors)], warnings: [...new Set(warnings)] };
}

export function traverseWorkflow(definition: WorkflowDefinition, task: { priority: string; status: string; title: string }) {
  const nodes = new Map(definition.nodes.map((node) => [node.id, node]));
  const edges = definition.edges;
  const trigger = definition.nodes.find((node) => node.type === "trigger");
  if (!trigger) return { ok: false as const, error: "Workflow trigger is missing." };
  const path: WorkflowNode[] = [];
  const seen = new Set<string>();
  let current: WorkflowNode | undefined = trigger;
  while (current) {
    if (seen.has(current.id)) return { ok: false as const, error: "Workflow cycle detected." };
    seen.add(current.id); path.push(current);
    if (current.type === "end") break;
    const outgoing = edges.filter((edge) => edge.from === current!.id);
    if (current.type === "condition") {
      const field = String(current.config.field).replace("task.", "") as keyof typeof task;
      const matches: boolean = String(task[field]) === String(current.config.value);
      const edge: WorkflowEdge | undefined = outgoing.find((item: WorkflowEdge) => item.label === (matches ? "yes" : "no"));
      current = edge ? nodes.get(edge.to) : undefined;
    } else {
      if (outgoing.length !== 1) return { ok: false as const, error: "This workflow step has an ambiguous next connection." };
      current = nodes.get(outgoing[0].to);
    }
  }
  if (!path.some((node) => node.type === "end")) return { ok: false as const, error: "The selected workflow path does not reach a Finish step." };
  return { ok: true as const, path };
}
