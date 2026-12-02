import { AsyncLocalStorage } from "async_hooks";

export interface TenantContext {
  tenantId: string;
  slug: string;
  dbName: string;
  dbHost: string;
  dbPort: number;
}

const storage = new AsyncLocalStorage<TenantContext>();

/** Runs `fn` with `ctx` available to every `getCurrentTenant()` call inside it. */
export function runWithTenant<T>(ctx: TenantContext, fn: () => T): T {
  return storage.run(ctx, fn);
}

/** Throws if called outside a tenant-resolved request (e.g. marketing/admin routes). */
export function getCurrentTenant(): TenantContext {
  const ctx = storage.getStore();
  if (!ctx) {
    throw new Error(
      "getCurrentTenant() called outside a tenant request context — this route must go through the tenant-resolution middleware."
    );
  }
  return ctx;
}

export function tryGetCurrentTenant(): TenantContext | null {
  return storage.getStore() ?? null;
}
