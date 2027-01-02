import { randomUUID } from "node:crypto";

export type WatchtowerToolCall = {
  /** Policy action and tool name must match; Watchtower classifies the registered tool identity. */
  action: string;
  toolName: string;
  arguments: Record<string, unknown>;
  target: string;
};

export type WatchtowerExecutionPermit = {
  requestId: string;
  approvalId: string;
  approvedBy: string | null;
  toolName: string;
  arguments: Record<string, unknown>;
  target: string;
  actionFingerprint: string;
  consumedAt: string;
};

type GatewayApproval = {
  id: string;
  status: "pending" | "approved" | "rejected";
  expires_at: string | null;
};

type GatewayResponse = {
  ok?: boolean;
  decision?: "ALLOW" | "REVIEW" | "BLOCK";
  reason?: string;
  approval?: GatewayApproval | null;
  executionPermit?: WatchtowerExecutionPermit;
  error?: string;
};

export class WatchtowerAuthorizationError extends Error {
  constructor(message: string, readonly decision?: string) {
    super(message);
    this.name = "WatchtowerAuthorizationError";
  }
}

export type WatchtowerClientOptions = {
  baseUrl: string;
  credential: string;
  fetcher?: typeof fetch;
  pollIntervalMs?: number;
  approvalTimeoutMs?: number;
};

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`).join(",")}}`;
}

export class WatchtowerClient {
  private readonly baseUrl: string;
  private readonly credential: string;
  private readonly fetcher: typeof fetch;
  private readonly pollIntervalMs: number;
  private readonly approvalTimeoutMs: number;

  constructor(options: WatchtowerClientOptions) {
    const url = new URL(options.baseUrl);
    if (url.protocol !== "https:" && url.hostname !== "localhost" && url.hostname !== "127.0.0.1") {
      throw new Error("Watchtower baseUrl must use HTTPS outside localhost.");
    }
    this.baseUrl = url.toString().replace(/\/$/, "");
    this.credential = options.credential;
    this.fetcher = options.fetcher ?? fetch;
    this.pollIntervalMs = Math.max(100, options.pollIntervalMs ?? 1000);
    this.approvalTimeoutMs = Math.max(1000, options.approvalTimeoutMs ?? 10 * 60 * 1000);
    if (!/^wta_[A-Za-z0-9_-]{40,100}$/.test(this.credential)) throw new Error("A valid Watchtower external-agent credential is required.");
  }

  private async post(path: string, payload: object): Promise<GatewayResponse> {
    let response: Response;
    try {
      response = await this.fetcher(`${this.baseUrl}/api/agent-gateway/${path}`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.credential}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
        cache: "no-store",
      });
    } catch {
      throw new WatchtowerAuthorizationError("Watchtower could not be reached. The tool was not executed.");
    }
    let body: GatewayResponse;
    try {
      body = await response.json() as GatewayResponse;
    } catch {
      throw new WatchtowerAuthorizationError("Watchtower returned an unreadable response. The tool was not executed.");
    }
    if (!response.ok && body.decision !== "BLOCK") {
      throw new WatchtowerAuthorizationError(body.error ?? body.reason ?? `Watchtower rejected the request (${response.status}).`);
    }
    return body;
  }

  /**
   * Evaluate a tool call, wait for human approval when required, consume that approval
   * immediately before execution, and pass the exact approved call to the execute callback.
   * If execution fails after approval consumption, callers must request a fresh approval.
   */
  async authorizeAndExecute<T>(
    call: WatchtowerToolCall,
    execute: (authorizedCall: Pick<WatchtowerExecutionPermit, "toolName" | "arguments" | "target">) => Promise<T>,
  ): Promise<{ decision: "ALLOW" | "REVIEW"; result: T; requestId: string }> {
    if (!call.action || call.action.trim().toLowerCase() !== call.toolName.trim().toLowerCase()) {
      throw new WatchtowerAuthorizationError("The policy action must match the exact tool name.");
    }
    if (!call.target.trim() || !call.toolName.trim() || !call.arguments || Array.isArray(call.arguments)) {
      throw new WatchtowerAuthorizationError("The tool call is incomplete. The tool was not executed.");
    }
    const payload = { ...call, requestId: randomUUID() };
    const initial = await this.post("evaluate", payload);
    if (!initial.ok) throw new WatchtowerAuthorizationError(initial.error ?? initial.reason ?? "Watchtower could not authorize the action.");
    if (initial.decision === "BLOCK") {
      throw new WatchtowerAuthorizationError(initial.reason ?? "Watchtower blocked this action.", "BLOCK");
    }
    if (initial.decision === "ALLOW") {
      const result = await execute({ toolName: call.toolName, arguments: call.arguments, target: call.target });
      return { decision: "ALLOW", result, requestId: payload.requestId };
    }
    if (initial.decision !== "REVIEW" || !initial.approval?.id) {
      throw new WatchtowerAuthorizationError("Watchtower did not return a valid approval request.");
    }

    const approvalExpiry = initial.approval.expires_at ? Date.parse(initial.approval.expires_at) : Number.POSITIVE_INFINITY;
    const deadline = Math.min(Date.now() + this.approvalTimeoutMs, approvalExpiry);
    while (Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, Math.min(this.pollIntervalMs, Math.max(0, deadline - Date.now()))));
      const current = await this.post("evaluate", payload);
      if (!current.ok) throw new WatchtowerAuthorizationError(current.error ?? current.reason ?? "Approval status could not be checked.");
      if (current.decision === "BLOCK") throw new WatchtowerAuthorizationError(current.reason ?? "Watchtower blocked this action.", "BLOCK");
      if (current.approval?.status === "rejected") {
        throw new WatchtowerAuthorizationError("The named approver rejected this action.", "REJECTED");
      }
      if (current.approval?.status === "approved") {
        const consumed = await this.post("consume", payload);
        if (!consumed.ok || !consumed.executionPermit) {
          throw new WatchtowerAuthorizationError(consumed.error ?? consumed.reason ?? "The approved action could not be consumed safely.");
        }
        const permit = consumed.executionPermit;
        if (permit.requestId !== payload.requestId || permit.toolName !== call.toolName ||
            permit.target !== call.target || canonicalJson(permit.arguments) !== canonicalJson(call.arguments)) {
          throw new WatchtowerAuthorizationError("The execution permit does not match the exact proposed tool call.");
        }
        const result = await execute({ toolName: permit.toolName, arguments: permit.arguments, target: permit.target });
        return { decision: "REVIEW", result, requestId: payload.requestId };
      }
      if (current.approval?.expires_at && Date.parse(current.approval.expires_at) <= Date.now()) break;
    }
    throw new WatchtowerAuthorizationError("The approval expired or timed out. The tool was not executed.", "EXPIRED");
  }
}
