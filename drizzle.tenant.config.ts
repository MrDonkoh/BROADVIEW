import { defineConfig } from "drizzle-kit";

// Used only to GENERATE the tenant migration SQL (drizzle-kit generate).
// At runtime, these migrations are applied to each tenant's own database by
// src/lib/provisioning/create-tenant.ts, not by this config — a tenant's
// database often doesn't exist yet when this file is loaded.
export default defineConfig({
  schema: "./db/tenant-schema/schema.ts",
  out: "./db/migrations/tenant",
  dialect: "postgresql",
  dbCredentials: {
    url: process.env.CONTROL_DATABASE_URL ??
      "postgresql://broadview:broadview_dev_password@localhost:5432/broadview_control",
  },
});
