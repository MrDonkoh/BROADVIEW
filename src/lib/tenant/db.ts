import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as tenantSchema from "../../../db/tenant-schema/schema";
import { getCurrentTenant, type TenantContext } from "./context";

const MAX_CACHED_POOLS = 50;

// One pg Pool per active tenant database, LRU-evicted so a long-running
// server doesn't accumulate an unbounded number of open connections as
// tenants come and go. Good enough for Phase 1's tenant counts; revisit
// (e.g. a proper connection-pool manager, PgBouncer) before scaling to
// hundreds of simultaneously-active tenants.
const poolCache = new Map<string, Pool>();

function tenantConnectionString(ctx: Pick<TenantContext, "dbHost" | "dbPort" | "dbName">): string {
  const user = process.env.TENANT_DB_USER ?? "broadview";
  const password = process.env.TENANT_DB_PASSWORD ?? "broadview_dev_password";
  return `postgresql://${user}:${password}@${ctx.dbHost}:${ctx.dbPort}/${ctx.dbName}`;
}

function getPoolFor(dbName: string, ctx: Pick<TenantContext, "dbHost" | "dbPort" | "dbName">): Pool {
  const cached = poolCache.get(dbName);
  if (cached) {
    // touch for LRU: re-insert at the end
    poolCache.delete(dbName);
    poolCache.set(dbName, cached);
    return cached;
  }
  const pool = new Pool({ connectionString: tenantConnectionString(ctx), max: 5 });
  poolCache.set(dbName, pool);
  if (poolCache.size > MAX_CACHED_POOLS) {
    const oldestKey = poolCache.keys().next().value;
    if (oldestKey) {
      const oldest = poolCache.get(oldestKey);
      poolCache.delete(oldestKey);
      void oldest?.end();
    }
  }
  return pool;
}

/** The current request's tenant database — must run inside runWithTenant(). */
export function getTenantDb(): NodePgDatabase<typeof tenantSchema> {
  const ctx = getCurrentTenant();
  const pool = getPoolFor(ctx.dbName, ctx);
  return drizzle(pool, { schema: tenantSchema });
}

/** For provisioning/admin code that already has connection details in hand. */
export function getTenantDbByConnection(ctx: Pick<TenantContext, "dbHost" | "dbPort" | "dbName">) {
  const pool = getPoolFor(ctx.dbName, ctx);
  return drizzle(pool, { schema: tenantSchema });
}

export { tenantSchema };
