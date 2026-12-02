import { Pool } from "pg";
import { readdirSync, readFileSync } from "fs";
import path from "path";
import { getControlDb, controlSchema } from "../control/db";
import { getTenantDbByConnection } from "../tenant/db";
import { hashPasswordScrypt } from "../server/crypto-auth";
import { DEFAULT_LOAN_PRODUCTS } from "../shared/loan-products";
import { offices, users, loanProducts, brandingSettings } from "../../../db/tenant-schema/schema";

const TENANT_MIGRATIONS_DIR = path.join(process.cwd(), "db", "migrations", "tenant");

function adminConnectionString(): string {
  // Connects to the `postgres` maintenance DB so it can CREATE DATABASE for a new tenant.
  const host = process.env.TENANT_DB_HOST ?? "localhost";
  const port = process.env.TENANT_DB_PORT ?? "5432";
  const user = process.env.TENANT_DB_USER ?? "broadview";
  const password = process.env.TENANT_DB_PASSWORD ?? "broadview_dev_password";
  return `postgresql://${user}:${password}@${host}:${port}/postgres`;
}

function dbNameForSlug(slug: string): string {
  const safe = slug.toLowerCase().replace(/[^a-z0-9_]/g, "_");
  return `broadview_tenant_${safe}`;
}

async function createTenantDatabase(dbName: string): Promise<void> {
  const admin = new Pool({ connectionString: adminConnectionString() });
  try {
    // CREATE DATABASE can't run in a transaction or take a parameterized name;
    // dbName is derived from an already-sanitized slug (see dbNameForSlug), never raw user input.
    await admin.query(`CREATE DATABASE "${dbName}"`);
  } finally {
    await admin.end();
  }
}

async function runTenantMigrations(dbName: string, host: string, port: number): Promise<void> {
  const pool = new Pool({
    connectionString: `postgresql://${process.env.TENANT_DB_USER ?? "broadview"}:${
      process.env.TENANT_DB_PASSWORD ?? "broadview_dev_password"
    }@${host}:${port}/${dbName}`,
  });
  try {
    const files = readdirSync(TENANT_MIGRATIONS_DIR)
      .filter((f) => f.endsWith(".sql"))
      .sort();
    for (const file of files) {
      const sql = readFileSync(path.join(TENANT_MIGRATIONS_DIR, file), "utf8");
      await pool.query(sql);
    }
  } finally {
    await pool.end();
  }
}

export interface CreateTenantInput {
  slug: string;
  name: string;
  ownerEmail: string;
  ownerUsername: string;
  ownerTemporaryPassword: string;
}

/**
 * The full "pay → get a working workspace" pipeline, triggered from the
 * Paystack webhook handler. Steps are intentionally sequential and
 * idempotent-ish (CREATE DATABASE will just fail loudly if re-run for the
 * same slug, which is the desired behavior — see provisioning_jobs for
 * tracking/retry if this is extended later).
 */
export async function provisionTenant(input: CreateTenantInput): Promise<{ tenantId: string }> {
  const dbHost = process.env.TENANT_DB_HOST ?? "localhost";
  const dbPort = Number(process.env.TENANT_DB_PORT ?? 5432);
  const dbName = dbNameForSlug(input.slug);

  const controlDb = getControlDb();
  const [tenant] = await controlDb
    .insert(controlSchema.tenants)
    .values({
      slug: input.slug,
      name: input.name,
      ownerEmail: input.ownerEmail,
      status: "provisioning",
      dbName,
      dbHost,
      dbPort,
    })
    .returning();

  const [job] = await controlDb
    .insert(controlSchema.provisioningJobs)
    .values({ tenantId: tenant.id, status: "running", step: "create_database", startedAt: new Date() })
    .returning();

  try {
    await createTenantDatabase(dbName);

    await controlDb
      .update(controlSchema.provisioningJobs)
      .set({ step: "run_migrations" })
      .where(eqProvisioningJob(job.id));
    await runTenantMigrations(dbName, dbHost, dbPort);

    await controlDb
      .update(controlSchema.provisioningJobs)
      .set({ step: "seed_tenant" })
      .where(eqProvisioningJob(job.id));
    await seedNewTenant({ dbName, dbHost, dbPort }, input);

    await controlDb
      .update(controlSchema.tenants)
      .set({ status: "active", activatedAt: new Date() })
      .where(eqTenant(tenant.id));
    await controlDb
      .update(controlSchema.provisioningJobs)
      .set({ status: "succeeded", finishedAt: new Date() })
      .where(eqProvisioningJob(job.id));

    return { tenantId: tenant.id };
  } catch (err) {
    await controlDb
      .update(controlSchema.provisioningJobs)
      .set({ status: "failed", error: err instanceof Error ? err.message : String(err), finishedAt: new Date() })
      .where(eqProvisioningJob(job.id));
    throw err;
  }
}

async function seedNewTenant(
  conn: { dbName: string; dbHost: string; dbPort: number },
  input: CreateTenantInput
): Promise<void> {
  const db = getTenantDbByConnection(conn);

  await db.insert(offices).values({
    id: "HQ",
    officeName: `${input.name} — Head Office`,
    officeType: "HEAD_OFFICE",
    officeCode: "HQ-00",
    location: "Not set",
    officeStatus: "ACTIVE",
    createdBy: "system",
  });

  await db.insert(users).values({
    id: `usr-owner-${Date.now()}`,
    username: input.ownerUsername,
    passwordHash: hashPasswordScrypt(input.ownerTemporaryPassword),
    fullName: input.name,
    employeeId: "OWNER-001",
    officeId: "HQ",
    officeName: `${input.name} — Head Office`,
    position: "Owner/Administrator",
    role: "SYSTEM_ADMIN",
    mustChangePassword: true,
    createdBy: "system",
  });

  // DEFAULT_LOAN_PRODUCTS (src/lib/shared/loan-products.ts) is the
  // ledger-workbook's lighter catalogue shape (code/name/kind/tenure) — it
  // doesn't carry amount ranges or interest rates, so those get sane
  // starter defaults here. Tenants edit all of this from their settings.
  await db.insert(loanProducts).values(
    DEFAULT_LOAN_PRODUCTS.map((p) => ({
      id: p.code,
      productCode: p.code,
      productName: p.name,
      category: p.kind === "ASSET" ? "AGRO_TRADE" : "SME_WORKING_CAPITAL",
      minAmountGhs: "500",
      maxAmountGhs: "20000",
      defaultInterestRatePerMonthPct: "2",
      maxTenureMonths: p.defaultTenureMonths ?? 12,
      status: "ACTIVE" as const,
    }))
  );

  await db.insert(brandingSettings).values({
    id: "default",
    companyDisplayName: input.name,
  });
}

// Small helpers kept local to avoid pulling drizzle's `eq` into every call site above twice.
import { eq } from "drizzle-orm";
function eqTenant(id: string) {
  return eq(controlSchema.tenants.id, id);
}
function eqProvisioningJob(id: string) {
  return eq(controlSchema.provisioningJobs.id, id);
}
