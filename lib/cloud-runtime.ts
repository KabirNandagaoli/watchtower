import "server-only";

/** Contract for a future isolated hosted runtime. No adapter is registered in this release. */
export type CloudRuntimeRequest = {
  deploymentId: string;
  workspaceId: string;
  workflowId?: string;
  agentId?: string;
  resourceConfig: { cpuMilli: number; memoryMb: number; storageMb: number; maxExecutionSeconds: number };
};

export type CloudRuntimeAdapter = {
  id: string;
  provision(request: CloudRuntimeRequest): Promise<{ runtimeId: string }>;
  suspend(runtimeId: string): Promise<void>;
  remove(runtimeId: string): Promise<void>;
};

const runtimeAdapters: CloudRuntimeAdapter[] = [];

export function hostedRuntimeAvailable() {
  return runtimeAdapters.length > 0;
}

export function listRuntimeAdapters() {
  return runtimeAdapters.map(({ id }) => id);
}
