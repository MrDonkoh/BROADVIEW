// Applies every .sql file in db/migrations/control, in order, to the
// control-plane database. Run after `npm run db:generate:control`.
import pg from "pg";
import { readdirSync, readFileSync } from "fs";
import path from "path";

const CONTROL_DATABASE_URL =
  process.env.CONTROL_DATABASE_URL ??
  "postgresql://broadview:broadview_dev_password@localhost:5432/broadview_control";

const MIGRATIONS_DIR = path.join(process.cwd(), "db", "migrations", "control");

async function main() {
  const client = new pg.Client({ connectionString: CONTROL_DATABASE_URL });
  await client.connect();

  const files = readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith(".sql"))
    .sort();

  for (const file of files) {
    console.log(`Applying ${file}...`);
    const sql = readFileSync(path.join(MIGRATIONS_DIR, file), "utf8");
    await client.query(sql);
  }

  console.log(`Applied ${files.length} migration file(s) to the control DB.`);
  await client.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
