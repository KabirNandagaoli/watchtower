export type ProviderTestResult = { ok: boolean; message: string };

export type AgentTurn = {
  text: string;
  toolCalls: { id: string; name: string; arguments: string }[];
};

export type AgentTurnInput = {
  model: string;
  system: string;
  prompt: string;
  tools?: { name: string; description: string; parameters: Record<string, unknown> }[];
};

export interface ProviderAdapter {
  readonly id: string;
  readonly name: string;
  validateCredential(credential: string): Promise<ProviderTestResult>;
}

export interface AgentExecutionProvider extends ProviderAdapter {
  createAgentTurn(credential: string, input: AgentTurnInput): Promise<AgentTurn>;
}
