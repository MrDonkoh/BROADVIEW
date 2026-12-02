import {
  pgTable,
  text,
  timestamp,
  uuid,
  integer,
  boolean,
  jsonb,
  pgEnum,
} from "drizzle-orm/pg-core";

// ---------------------------------------------------------------------------
// Control-plane schema — lives in the `broadview_control` database.
// Tracks WHO tenants are, HOW they pay, and WHERE their data lives.
// Never holds any tenant's business data (loans, clients, etc.) — that lives
// in each tenant's own database. See db/tenant-schema/schema.ts.
// ---------------------------------------------------------------------------

export const tenantStatusEnum = pgEnum("tenant_status", [
  "pending", // created, payment not yet confirmed
  "provisioning", // payment confirmed, DB/migrations/seed in progress
  "active",
  "suspended", // e.g. non-payment
  "cancelled",
]);

export const tenants = pgTable("tenants", {
  id: uuid("id").primaryKey().defaultRandom(),
  slug: text("slug").notNull().unique(), // subdomain: <slug>.broadview.app
  name: text("name").notNull(), // organisation display name
  ownerEmail: text("owner_email").notNull(),
  status: tenantStatusEnum("status").notNull().default("pending"),
  dbName: text("db_name").notNull().unique(), // e.g. broadview_tenant_acme
  dbHost: text("db_host").notNull(),
  dbPort: integer("db_port").notNull().default(5432),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  activatedAt: timestamp("activated_at", { withTimezone: true }),
});

export const plans = pgTable("plans", {
  id: uuid("id").primaryKey().defaultRandom(),
  code: text("code").notNull().unique(), // e.g. "starter", "growth"
  name: text("name").notNull(),
  priceMinorUnits: integer("price_minor_units").notNull(), // kobo/pesewas
  currency: text("currency").notNull().default("GHS"),
  billingInterval: text("billing_interval").notNull().default("monthly"),
  paystackPlanCode: text("paystack_plan_code"),
  isActive: boolean("is_active").notNull().default(true),
});

export const subscriptionStatusEnum = pgEnum("subscription_status", [
  "active",
  "past_due",
  "cancelled",
]);

export const subscriptions = pgTable("subscriptions", {
  id: uuid("id").primaryKey().defaultRandom(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id),
  planId: uuid("plan_id").notNull().references(() => plans.id),
  status: subscriptionStatusEnum("status").notNull().default("active"),
  paystackCustomerCode: text("paystack_customer_code"),
  paystackSubscriptionCode: text("paystack_subscription_code"),
  currentPeriodStart: timestamp("current_period_start", { withTimezone: true }),
  currentPeriodEnd: timestamp("current_period_end", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const payments = pgTable("payments", {
  id: uuid("id").primaryKey().defaultRandom(),
  tenantId: uuid("tenant_id").references(() => tenants.id),
  paystackReference: text("paystack_reference").notNull().unique(), // webhook idempotency key
  amountMinorUnits: integer("amount_minor_units").notNull(),
  currency: text("currency").notNull().default("GHS"),
  status: text("status").notNull(), // raw Paystack event status
  rawPayload: jsonb("raw_payload"),
  receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
});

export const provisioningJobStatusEnum = pgEnum("provisioning_job_status", [
  "queued",
  "running",
  "succeeded",
  "failed",
]);

export const provisioningJobs = pgTable("provisioning_jobs", {
  id: uuid("id").primaryKey().defaultRandom(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id),
  status: provisioningJobStatusEnum("status").notNull().default("queued"),
  step: text("step"), // human-readable current step, for debugging a stuck/failed job
  error: text("error"),
  startedAt: timestamp("started_at", { withTimezone: true }),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
});

export const superAdmins = pgTable("super_admins", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
