// One-off local-dev seed: a "starter" billing plan and a super-admin login
// for the control-plane DB. Run after migrations: `node scripts/seed-control-db.mjs`.
import pg from "pg";
import crypto from "crypto";

const CONTROL_DATABASE_URL =
  process.env.CONTROL_DATABASE_URL ??
  "postgresql://broadview:broadview_dev_password@localhost:5432/broadview_control";

const ADMIN_EMAIL = process.env.SEED_ADMIN_EMAIL ?? "admin@example.com";
const ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD ?? "ChangeMe123!";

function hashPasswordScrypt(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derivedKey = crypto.scryptSync(password, salt, 64).toString("hex");
  return `scrypt$${salt}$${derivedKey}`;
}

async function main() {
  const client = new pg.Client({ connectionString: CONTROL_DATABASE_URL });
  await client.connect();

  await client.query(
    `insert into plans (code, name, price_minor_units, currency, billing_interval, is_active)
     values ('starter', 'Starter', 50000, 'GHS', 'monthly', true)
     on conflict (code) do nothing`
  );

  await client.query(
    `insert into super_admins (email, password_hash)
     values ($1, $2)
     on conflict (email) do nothing`,
    [ADMIN_EMAIL.toLowerCase(), hashPasswordScrypt(ADMIN_PASSWORD)]
  );

  console.log(`Seeded "starter" plan and super admin ${ADMIN_EMAIL} (password: ${ADMIN_PASSWORD})`);
  console.log("Change SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD env vars to pick your own before running in anything but local dev.");

  await client.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
