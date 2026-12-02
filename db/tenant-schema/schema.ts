import {
  pgTable,
  pgSequence,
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
// Phase 2 reworks loans/collections/receipts to match GRIMS's REAL
// ledger-workbook model (src/lib/shared/ledger.ts, src/lib/server/
// ledger-store.ts) rather than Phase 1's placeholder Firestore-era shape.
// Key difference from Phase 1: a loan's balance/arrears/status are NOT
// stored columns — they're computed on read from principal/rate/tenure +
// its collections (see src/lib/tenant/ledger.ts's computeLoan(), a direct
// port of the legacy computeLedgerLoan()). `clients` IS normalized here
// (the legacy system embeds client fields on every loan row instead) —
// that's a deliberate improvement, not a compatibility gap.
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
  signatureImageRef: text("signature_image_ref"), // saved officer signature, reused across collections
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  createdBy: text("created_by").notNull(),
});

export const groups = pgTable("groups", {
  id: text("id").primaryKey(),
  groupCode: text("group_code").notNull().unique(),
  groupName: text("group_name").notNull(),
  officeId: text("office_id").notNull().references(() => offices.id),
  leaderClientId: text("leader_client_id"),
  chairpersonName: text("chairperson_name"),
  chairpersonPhone: text("chairperson_phone"),
  memberCount: integer("member_count").notNull().default(0),
  meetingDay: text("meeting_day"),
  status: text("status").notNull().default("ACTIVE"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Normalized client entity — the legacy ledger embeds these fields on
 * every loan row instead (a client with 3 loans = 3 repeated rows). This
 * is a deliberate improvement: one client, many loans.
 */
export const clients = pgTable("clients", {
  id: text("id").primaryKey(),
  clientCode: text("client_code").notNull().unique(),
  fullName: text("full_name").notNull(),
  contactPerson: text("contact_person"),
  phone: text("phone").notNull(),
  gender: text("gender"),
  ghanaCardNumberMasked: text("ghana_card_number_masked"),
  tradeSector: text("trade_sector"),
  guarantorName: text("guarantor_name"),
  guarantorPhone: text("guarantor_phone"),
  groupId: text("group_id").references(() => groups.id),
  municipalDistrict: text("municipal_district"),
  constituency: text("constituency"),
  location: text("location"),
  gpsLat: numeric("gps_lat", { precision: 9, scale: 6 }),
  gpsLng: numeric("gps_lng", { precision: 9, scale: 6 }),
  officeId: text("office_id").notNull().references(() => offices.id),
  assignedOfficerId: text("assigned_officer_id").references(() => users.id),
  kycStatus: text("kyc_status").notNull().default("PENDING"), // PENDING | VERIFIED | REJECTED
  kycDocumentRef: text("kyc_document_ref"),
  status: text("status").notNull().default("ACTIVE"), // ACTIVE | INACTIVE | PENDING_VERIFICATION
  registeredAt: timestamp("registered_at", { withTimezone: true }).notNull().defaultNow(),
});

export const loanProducts = pgTable("loan_products", {
  id: text("id").primaryKey(),
  productCode: text("product_code").notNull().unique(),
  productName: text("product_name").notNull(),
  category: text("category").notNull(),
  minAmountGhs: numeric("min_amount_ghs", { precision: 14, scale: 2 }).notNull(),
  maxAmountGhs: numeric("max_amount_ghs", { precision: 14, scale: 2 }).notNull(),
  defaultInterestRatePerMonthPct: numeric("default_interest_rate_per_month_pct", {
    precision: 6,
    scale: 3,
  }).notNull(),
  maxTenureMonths: integer("max_tenure_months").notNull(),
  status: text("status").notNull().default("ACTIVE"),
});

/**
 * A loan's INPUT fields only — principal, rate, tenure, disbursement date.
 * Balance, arrears and day-to-day status are deliberately NOT stored here;
 * they're computed from these fields + the loan's collections by
 * computeLoan() in src/lib/tenant/ledger.ts, a direct port of GRIMS's
 * computeLedgerLoan(). Storing a running balance invites it to drift out
 * of sync with the real payment history — the legacy system never stored
 * one either, for the same reason.
 */
export const loans = pgTable("loans", {
  id: text("id").primaryKey(),
  loanNumber: text("loan_number").notNull().unique(), // e.g. "LN-2026-BR-A-001"
  clientId: text("client_id").notNull().references(() => clients.id),
  productId: text("product_id").notNull().references(() => loanProducts.id),
  officeId: text("office_id").notNull().references(() => offices.id),
  assignedOfficerId: text("assigned_officer_id").references(() => users.id),
  principalAmountGhs: numeric("principal_amount_ghs", { precision: 14, scale: 2 }).notNull(),
  ratePerMonthPct: numeric("rate_per_month_pct", { precision: 6, scale: 3 }),
  agreedInterestGhs: numeric("agreed_interest_ghs", { precision: 14, scale: 2 }), // flat override (e.g. vehicle/asset loans with a fixed instalment plan)
  tenureMonths: integer("tenure_months").notNull(),
  // Lifecycle: APPLIED -> PENDING_AUTHORIZATION -> APPROVED -> DISBURSED ->
  // CLOSED, or WRITTEN_OFF from APPLIED/PENDING_AUTHORIZATION/APPROVED.
  // "ACTIVE"/"IN ARREARS" are NOT stored statuses — they're computed from
  // DISBURSED loans by computeLoan() based on payment history.
  status: text("status").notNull().default("APPLIED"),
  appliedAt: timestamp("applied_at", { withTimezone: true }).notNull().defaultNow(),
  // Office-level review step (APPLIED -> PENDING_AUTHORIZATION).
  officeReviewedById: text("office_reviewed_by_id").references(() => users.id),
  officeReviewedAt: timestamp("office_reviewed_at", { withTimezone: true }),
  // Regional Authorizer sign-off (PENDING_AUTHORIZATION -> APPROVED).
  approvedById: text("approved_by_id").references(() => users.id),
  approvedAt: timestamp("approved_at", { withTimezone: true }),
  disbursedAt: timestamp("disbursed_at", { withTimezone: true }),
  closedAt: timestamp("closed_at", { withTimezone: true }),
  createdBy: text("created_by").notNull(),
});

/** Audit trail for a written-off loan — no GL integration yet, just the record. */
export const loanWriteoffs = pgTable("loan_writeoffs", {
  id: text("id").primaryKey(),
  loanId: text("loan_id").notNull().references(() => loans.id),
  reason: text("reason").notNull(),
  approvedById: text("approved_by_id").notNull().references(() => users.id),
  approvedAt: timestamp("approved_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * One row per payment/collection against a loan — this IS the legacy
 * `LedgerPayment`, with mobile money promoted from "a method label with a
 * manually-typed reference" to a real Paystack-integrated channel.
 */
export const collections = pgTable("collections", {
  id: text("id").primaryKey(),
  collectionReference: text("collection_reference").notNull().unique(),
  loanId: text("loan_id").notNull().references(() => loans.id),
  clientId: text("client_id").notNull().references(() => clients.id),
  officeId: text("office_id").notNull().references(() => offices.id),
  amountGhs: numeric("amount_ghs", { precision: 14, scale: 2 }).notNull(),
  method: text("method").notNull(), // CASH | MOMO | BANK_DEPOSIT | CHEQUE
  momoProvider: text("momo_provider"), // mtn | vod | atl — set when method = MOMO
  momoReference: text("momo_reference"),
  paystackReference: text("paystack_reference").unique(), // set once a real Paystack mobile-money charge/transfer confirms; unique so a retried webhook delivery can't double-post the same charge
  officerSignatureRef: text("officer_signature_ref"),
  gpsLat: numeric("gps_lat", { precision: 9, scale: 6 }),
  gpsLng: numeric("gps_lng", { precision: 9, scale: 6 }),
  recordedById: text("recorded_by_id").notNull().references(() => users.id),
  collectedAt: timestamp("collected_at", { withTimezone: true }).notNull().defaultNow(),
  // POSTED immediately for office-entered/paper-receipt payments; offline
  // field entries land as PENDING_REVIEW until an office user verifies them.
  reviewStatus: text("review_status").notNull().default("POSTED"), // POSTED | PENDING_REVIEW | VERIFIED | REJECTED
  offlineId: text("offline_id").unique(), // dedup key for offline-synced entries — unique so a retried sync can't double-post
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

// Race-safe receipt numbering (year-keyed, like the legacy system, but via
// a real Postgres sequence instead of an in-memory counter racing between
// concurrent requests). nextReceiptNumber() in src/lib/tenant/ledger.ts
// calls nextval() on this and formats it with the tenant's branding prefix.
export const receiptNumberSeq = pgSequence("receipt_number_seq", {
  startWith: 1,
  increment: 1,
  minValue: 1,
});

// Phase 3 — KYC/loan document vault. Files live on local disk under a
// tenant-scoped vault directory (see src/lib/tenant/storage.ts); this row
// never stores the bytes, only where to find them and what the security
// pipeline (src/lib/tenant/document-security/) decided about them.
export const documents = pgTable("documents", {
  id: text("id").primaryKey(),
  category: text("category").notNull(), // KYC_ID | LOAN_AGREEMENT | COLLATERAL | OTHER
  relatedClientId: text("related_client_id").references(() => clients.id),
  relatedLoanId: text("related_loan_id").references(() => loans.id),
  officeId: text("office_id").notNull().references(() => offices.id),
  fileName: text("file_name").notNull(),
  mimeType: text("mime_type").notNull(),
  sizeBytes: integer("size_bytes").notNull(),
  storagePath: text("storage_path").notNull(),
  checksumSha256: text("checksum_sha256").notNull(),
  status: text("status").notNull().default("PENDING_REVIEW"), // PENDING_REVIEW | APPROVED | REJECTED | QUARANTINED
  uploadedById: text("uploaded_by_id").notNull().references(() => users.id),
  authorizedById: text("authorized_by_id").references(() => users.id),
  authorizedAt: timestamp("authorized_at", { withTimezone: true }),
  retentionCategory: text("retention_category"),
  retentionHoldUntil: timestamp("retention_hold_until", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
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
  // Underwriting cap: a client's total open principal across all their
  // loans may not exceed this when set. NULL = no cap configured (never
  // silently blocks a tenant that hasn't opted into one).
  maxClientExposureGhs: numeric("max_client_exposure_ghs", { precision: 14, scale: 2 }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// --- Reserved for a later phase (schema only, not yet used by the app) ----
// documents, authorizations, fieldVisits, announcements, notifications,
// officeSequences, full systemSettings — see src/types/database.ts for the
// original GRIMS shape these should mirror when ported.
