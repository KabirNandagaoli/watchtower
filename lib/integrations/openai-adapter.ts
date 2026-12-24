import "server-only";
import type { AgentExecutionProvider, AgentTurn, AgentTurnInput, ProviderTestResult } from "@/lib/integrations/provider-adapter";

type Fetcher = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

export class OpenAIProviderAdapter implements AgentExecutionProvider {
  readonly id = "openai";
  readonly name = "OpenAI";

  async validateCredential(credential: string, fetcher: Fetcher = fetch): Promise<ProviderTestResult> {
    if (!credential.trim() || credential.length > 4096) return { ok: false, message: "Enter a valid API key." };
    try {
      const response = await fetcher("https://api.openai.com/v1/models", {
        method: "GET",
        headers: { Authorization: `Bearer ${credential.trim()}` },
        cache: "no-store",
        signal: AbortSignal.timeout(10_000),
      });
      await response.body?.cancel();
      if (response.ok) return { ok: true, message: "Connection verified." };
      if (response.status === 401) return { ok: false, message: "The provider rejected this key. Check it and try again." };
      if (response.status === 403) return { ok: false, message: "This key cannot list models. Check its project permissions." };
      if (response.status === 429) return { ok: false, message: "The provider is rate limiting connection checks. Try again shortly." };
      return { ok: false, message: "The provider could not verify this key right now." };
    } catch {
      return { ok: false, message: "Could not reach the provider. Check the connection and try again." };
    }
  }

  async createAgentTurn(credential: string, input: AgentTurnInput): Promise<AgentTurn> {
    if (!credential.trim() || input.prompt.length > 24_000 || input.system.length > 16_000) throw new Error("The execution request is invalid.");
    let response: Response;
    try {
      response = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: { Authorization: `Bearer ${credential.trim()}`, "Content-Type": "application/json" },
        cache: "no-store",
        signal: AbortSignal.timeout(45_000),
        body: JSON.stringify({
          model: input.model,
          messages: [{ role: "system", content: input.system }, { role: "user", content: input.prompt }],
          tools: input.tools?.map((tool) => ({ type: "function", function: { name: tool.name, description: tool.description, parameters: tool.parameters, strict: true } })),
          tool_choice: input.tools?.length ? "auto" : "none",
          parallel_tool_calls: false,
          max_completion_tokens: 900,
          temperature: 0.2,
        }),
      });
    } catch {
      throw new Error("The AI provider could not be reached.");
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error(response.status === 401 || response.status === 403 ? "The AI provider rejected the stored credential." : "The AI provider could not complete this execution.");
    }
    let payload: unknown;
    try { payload = await response.json(); }
    catch { throw new Error("The AI provider returned an invalid response."); }
    const choice = (payload as { choices?: { message?: { content?: unknown; tool_calls?: { id?: unknown; function?: { name?: unknown; arguments?: unknown } }[] } }[] }).choices?.[0];
    if (!choice?.message || typeof choice.message.content !== "string" && choice.message.content !== null) throw new Error("The AI provider returned an invalid response.");
    const calls = choice.message.tool_calls ?? [];
    if (calls.length > 1 || calls.some((call) => typeof call.id !== "string" || typeof call.function?.name !== "string" || typeof call.function.arguments !== "string")) {
      throw new Error("The AI provider returned unsupported tool calls.");
    }
    const text = typeof choice.message.content === "string" ? choice.message.content.slice(0, 20_000) : "";
    return { text, toolCalls: calls.map((call) => ({ id: call.id as string, name: call.function!.name as string, arguments: call.function!.arguments as string })) };
  }
}
