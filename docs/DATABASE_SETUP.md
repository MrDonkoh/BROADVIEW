# BROADVIEW — Database Setup

BROADVIEW stores data in Postgres, with one database per tenant plus a shared
control-plane database for tenant/billing records — not Cloud Firestore (the
Firebase Admin/Auth integration this codebase started with has been removed).

- Control-plane schema: `db/control-schema/schema.ts`
- Per-tenant schema: `db/tenant-schema/schema.ts`
- Migrations: `db/migrations/control/` and `db/migrations/tenant/`

Employees sign in with corporate usernames (e.g., `sysadmin`, `authorizer.one`,
`dist.admin.a`); each username is normalized and mapped to an internal auth
identity (`{normalizedUsername}@auth.broadview.internal`, in
`src/lib/server/rbac.ts`). Password hashes live in the tenant's own database —
never in plaintext, and never shared across tenants.

See the schema files above for the full table list (offices, users, roles,
clients, loans, loan products, documents, authorizations, repayment
schedules, receipts, audit logs, system/branding settings, etc.) and the
project's own setup instructions for provisioning a local Postgres instance.
