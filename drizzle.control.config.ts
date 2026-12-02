import { defineConfig } from "drizzle-kit";

export default defineConfig({
  schema: "./db/control-schema/schema.ts",
  out: "./db/migrations/control",
  dialect: "postgresql",
  dbCredentials: {
    url: process.env.CONTROL_DATABASE_URL ??
      "postgresql://broadview:broadview_dev_password@localhost:5432/broadview_control",
  },
});
