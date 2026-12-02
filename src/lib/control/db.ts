import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as controlSchema from "../../../db/control-schema/schema";

let pool: Pool | null = null;

function getPool(): Pool {
  if (!pool) {
    const url = process.env.CONTROL_DATABASE_URL;
    if (!url) {
      throw new Error("CONTROL_DATABASE_URL is not set");
    }
    pool = new Pool({ connectionString: url, max: 10 });
  }
  return pool;
}

/** The control-plane DB: tenants, plans, subscriptions, payments, super admins. */
export function getControlDb() {
  return drizzle(getPool(), { schema: controlSchema });
}

export { controlSchema };
