import { eq } from "drizzle-orm";
import { getControlDb, controlSchema } from "../control/db";
import { runWithTenant, type TenantContext } from "./context";

const TENANT_SLUG_HEADER = "x-broadview-tenant-slug";

// Short-lived cache so every request in a tenant workspace doesn't round-trip
// to the control DB just to find its own connection details.
const CACHE_TTL_MS = 30_000;
const cache = new Map<string, { ctx: TenantContext; expiresAt: number }>();

export class TenantNotFoundError extends Error {}
export class TenantNotActiveError extends Error {}

async function lookupTenant(slug: string): Promise<TenantContext> {
  const cached = cache.get(slug);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.ctx;
  }

  const db = getControlDb();
  const [row] = await db
    .select()
    .from(controlSchema.tenants)
    .where(eq(controlSchema.tenants.slug, slug))
    .limit(1);

  if (!row) {
    throw new TenantNotFoundError(`No tenant registered for slug "${slug}"`);
  }
  if (row.status !== "active") {
    throw new TenantNotActiveError(`Tenant "${slug}" is not active (status: ${row.status})`);
  }

  const ctx: TenantContext = {
    tenantId: row.id,
    slug: row.slug,
    dbName: row.dbName,
    dbHost: row.dbHost,
    dbPort: row.dbPort,
  };
  cache.set(slug, { ctx, expiresAt: Date.now() + CACHE_TTL_MS });
  return ctx;
}

/**
 * Resolve the tenant for the current request from the slug the middleware
 * put in the `x-broadview-tenant-slug` header. Use this at the top of any
 * Server Component, layout, or Route Handler that needs tenant data.
 */
export async function resolveTenantFromHeaders(headers: Headers): Promise<TenantContext> {
  const slug = headers.get(TENANT_SLUG_HEADER);
  if (!slug) {
    throw new TenantNotFoundError("Request has no tenant slug header — did it go through middleware?");
  }
  return lookupTenant(slug);
}

/**
 * Route Handler convenience wrapper: resolves the tenant and makes it
 * available via getCurrentTenant()/getTenantDb() for the duration of this
 * one call (safe here because a Route Handler is a single async function —
 * AsyncLocalStorage context survives every await within it).
 */
export function withTenantContext<Args extends [Request, ...unknown[]], Result>(
  handler: (...args: Args) => Promise<Result>
): (...args: Args) => Promise<Result> {
  return async (...args: Args) => {
    const ctx = await resolveTenantFromHeaders(args[0].headers);
    return runWithTenant(ctx, () => handler(...args));
  };
}
