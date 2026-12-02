import {
  pgTable,
  text,
  timestamp,
  integer,
  numeric,
  boolean,
  jsonb,
} from "drizzle-orm/pg-core";

// ---------------------------------------------------------------------------
// Tenant schema — lives inside EACH tenant's own database
// (broadview_tenant_<slug>). One tenant can never query another tenant's
// data because there is no shared connection: the app looks up a tenant's
// db connection string from the control-plane DB and opens a dedicated
// client for it (see src/lib/tenant/db.ts).
//
// This is Phase 1's proof slice: offices, users, clients, groups, loans,
// loan products, repayment schedules, collections, receipts, audit logs,
// and branding settings are fully modeled here because the ledger/loans
// module is being ported end-to-end onto Postgres in this phase.
//
// Documents vault, comms, field visits, announcements, notifications,
// office sequences and full system settings mirror GRIMS's
// GrimsDatabaseState shape (src/types/database.ts) but are NOT wired into
// the app yet — they're reserved here as a schema target for a later phase.
// ---------------------------------------------------------------------------

export const offices = pgTable("offices", {
  id: text("id").primaryKey(), // e.g. "HQ", "BR-A"
  officeName: text("office_name").notNull(),
  officeType: text("office_type").notNull(),
  officeCode: text("office_code").notNull(),
  location: text("location").notNull(),
  parentOfficeId: text("parent_office_id"),
  officeAdministratorId: text("office_administrator_id"),
  officeAdministratorName: text("office_administrator_name"),
  officeStatus: text("office_status").notNull().default("ACTIVE"),
  contactPhone: text("contact_phone"),
  displayOrder: integer("display_order"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  createdBy: text("created_by").notNull(),
});

export const users = pgTable("users", {
  id: text("id").primaryKey(),
  username: text("username").notNull().unique(),
  passwordHash: text("password_hash").notNull(), // scrypt hash, resolved directly — no Firebase mapping
  fullName: text("full_name").notNull(),
  employeeId: text("employee_id").notNull(),
  officeId: text("office_id").references(() => offices.id),
  officeName: text("office_name"),
  position: text("position"),
  role: text("role").notNull(), // RoleId — see src/lib/server/rbac.ts
  customRoleId: text("custom_role_id"),
  status: text("status").notNull().default("ACTIVE"),
  isRegionalAuthorizer: boolean("is_regional_authorizer").notNull().default(false),
  authorizerSlot: integer("authorizer_slot"),
  authorizerTitle: text("authorizer_title"),
  mustChangePassword: boolean("must_change_password").notNull().default(true),
  passwordChangedAt: timestamp("password_changed_at", { withTimezone: true }),
  lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  createdBy: text("created_by").notNull(),
});

export const clients = pgTable("clients", {
  id: text("id").primaryKey(),
  clientCode: text("client_code").notNull().unique(),
  fullName: text("full_name").notNull(),
  ghanaCardNumberMasked: text("ghana_card_number_masked"),
  phone: text("phone").notNull(),
  tradeSector: text("trade_sector"),
  groupId: text("group_id").references(() => groups.id),
  officeId: text("office_id").notNull().references(() => offices.id),
  officeName: text("office_name"),
  assignedOfficerId: text("assigned_officer_id").references(() => users.id),
  status: text("status").notNull().default("ACTIVE"),
  registeredAt: timestamp("registered_at", { withTimezone: true }).notNull().defaultNow(),
});

export const groups = pgTable("groups", {
  id: text("id").primaryKey(),
  groupCode: text("group_code").notNull().unique(),
  groupName: text("group_name").notNull(),
  officeId: text("office_id").notNull().references(() => offices.id),
  leaderClientId: text("leader_client_id"),
  memberCount: integer("member_count").notNull().default(0),
  meetingDay: text("meeting_day"),
  status: text("status").notNull().default("ACTIVE"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const loanProducts = pgTable("loan_products", {
  id: text("id").primaryKey(),
  productCode: text("product_code").notNull().unique(),
  productName: text("product_name").notNull(),
  category: text("category").notNull(),
  minAmountGhs: numeric("min_amount_ghs", { precision: 14, scale: 2 }).notNull(),
  maxAmountGhs: numeric("max_amount_ghs", { precision: 14, scale: 2 }).notNull(),
  defaultInterestRatePct: numeric("default_interest_rate_pct", { precision: 6, scale: 3 }).notNull(),
  maxTenureMonths: integer("max_tenure_months").notNull(),
  status: text("status").notNull().default("ACTIVE"),
});

export const loans = pgTable("loans", {
  id: text("id").primaryKey(),
  loanReference: text("loan_reference").notNull().unique(),
  clientId: text("client_id").notNull().references(() => clients.id),
  productId: text("product_id").notNull().references(() => loanProducts.id),
  officeId: text("office_id").notNull().references(() => offices.id),
  principalAmountGhs: numeric("principal_amount_ghs", { precision: 14, scale: 2 }).notNull(),
  outstandingBalanceGhs: numeric("outstanding_balance_ghs", { precision: 14, scale: 2 }).notNull(),
  interestRateAnnualPct: numeric("interest_rate_annual_pct", { precision: 6, scale: 3 }).notNull(),
  tenureMonths: integer("tenure_months").notNull(),
  status: text("status").notNull().default("PENDING_APPROVAL"),
  disbursedAt: timestamp("disbursed_at", { withTimezone: true }),
  maturityDate: timestamp("maturity_date", { withTimezone: true }),
});

export const repaymentSchedules = pgTable("repayment_schedules", {
  id: text("id").primaryKey(),
  loanId: text("loan_id").notNull().references(() => loans.id),
  installmentNumber: integer("installment_number").notNull(),
  dueDate: timestamp("due_date", { withTimezone: true }).notNull(),
  principalDueGhs: numeric("principal_due_ghs", { precision: 14, scale: 2 }).notNull(),
  interestDueGhs: numeric("interest_due_ghs", { precision: 14, scale: 2 }).notNull(),
  totalDueGhs: numeric("total_due_ghs", { precision: 14, scale: 2 }).notNull(),
  amountPaidGhs: numeric("amount_paid_ghs", { precision: 14, scale: 2 }).notNull().default("0"),
  status: text("status").notNull().default("UPCOMING"),
});

export const collections = pgTable("collections", {
  id: text("id").primaryKey(),
  collectionReference: text("collection_reference").notNull().unique(),
  loanId: text("loan_id").notNull().references(() => loans.id),
  clientId: text("client_id").notNull().references(() => clients.id),
  officeId: text("office_id").notNull().references(() => offices.id),
  amountGhs: numeric("amount_ghs", { precision: 14, scale: 2 }).notNull(),
  paymentChannel: text("payment_channel").notNull(),
  recordedById: text("recorded_by_id").notNull().references(() => users.id),
  collectedAt: timestamp("collected_at", { withTimezone: true }).notNull().defaultNow(),
  status: text("status").notNull().default("POSTED"),
});

export const receipts = pgTable("receipts", {
  id: text("id").primaryKey(),
  receiptNumber: text("receipt_number").notNull().unique(),
  collectionId: text("collection_id").notNull().references(() => collections.id),
  officeId: text("office_id").notNull().references(() => offices.id),
  clientId: text("client_id").notNull().references(() => clients.id),
  amountGhs: numeric("amount_ghs", { precision: 14, scale: 2 }).notNull(),
  issuedById: text("issued_by_id").notNull().references(() => users.id),
  issuedAt: timestamp("issued_at", { withTimezone: true }).notNull().defaultNow(),
});

export const auditLogs = pgTable("audit_logs", {
  id: text("id").primaryKey(),
  actorId: text("actor_id"),
  actionType: text("action_type").notNull(),
  targetType: text("target_type"),
  targetId: text("target_id"),
  detail: jsonb("detail"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Per-tenant brand/config, replacing GRIMS's hardcoded MASLOC values. */
export const brandingSettings = pgTable("branding_settings", {
  id: text("id").primaryKey().default("default"), // singleton row
  companyDisplayName: text("company_display_name").notNull(),
  logoUrl: text("logo_url"),
  primaryColor: text("primary_color").notNull().default("#1f4e3d"), // Ledger design default
  currencyCode: text("currency_code").notNull().default("GHS"),
  receiptNumberPrefix: text("receipt_number_prefix").notNull().default("TXN"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// --- Reserved for a later phase (schema only, not yet used by the app) ----
// documents, authorizations, fieldVisits, announcements, notifications,
// officeSequences, systemSettings — see src/types/database.ts for the
// original GRIMS shape these should mirror when ported.
