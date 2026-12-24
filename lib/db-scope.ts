import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import type { WorkspaceContext } from "@/lib/workspace-access";

export type DatabaseScope = {
  userId?: string;
  workspaceId?: string;
  sessionTokenHash?: string;
  invitationTokenHash?: string;
  externalTokenHash?: string;
  provisioningUserId?: string;
  betaAdminUserId?: string;
};

const scopeStorage = new AsyncLocalStorage<DatabaseScope>();

export function currentDatabaseScope() {
  return scopeStorage.getStore();
}

export function withDatabaseScope<T>(scope: DatabaseScope, action: () => Promise<T>): Promise<T> {
  return scopeStorage.run(scope, action);
}

export function withWorkspaceDatabaseScope<T>(context: WorkspaceContext, action: () => Promise<T>): Promise<T> {
  return withDatabaseScope({ userId: context.userId, workspaceId: context.workspaceId }, action);
}

export function workspaceScopedService<TArgs extends [WorkspaceContext, ...unknown[]], TResult>(
  service: (...args: TArgs) => Promise<TResult>,
) {
  return (...args: TArgs) => withWorkspaceDatabaseScope(args[0], () => service(...args));
}
