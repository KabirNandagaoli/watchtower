export type ToolConfigurationCheck = { valid: boolean; message?: string };

export interface ToolAdapter {
  readonly id: string;
  readonly name: string;
  validateConfiguration(configuration: unknown): ToolConfigurationCheck;
}

export type ToolInvocationContext = {
  workspaceId: string;
  agentId: string;
  taskId: string;
  configuration: Record<string, unknown>;
};

/** A future executable adapter must validate both sides of every bounded invocation. */
export interface ExecutableToolAdapter extends ToolAdapter {
  validateInput(input: unknown): ToolConfigurationCheck;
  execute(context: ToolInvocationContext, input: unknown): Promise<unknown>;
  validateOutput(output: unknown): ToolConfigurationCheck;
}
