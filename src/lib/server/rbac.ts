import type {
  AppliedDocumentRetentionPolicySnapshot,
  CategoryRetentionPolicyRule,
  DocumentAuthorizationStatus,
  DocumentCategory,
  DocumentRecord,
  LegacyStageOneDocumentCategory,
  RetentionStartTrigger,
  RoleDefinitionRecord,
  RoleId,
  SessionUser,
  StageTwoDocumentCategory,
  VaultFolderGroup,
} from "../../types/database";

const INTERNAL_AUTH_DOMAIN =
  process.env.NEXT_PUBLIC_INTERNAL_AUTH_DOMAIN || "auth.broadview.internal";

/**
 * Normalizes a corporate username into a canonical lowercase identifier.
 * Allowed characters: a-z, 0-9, '.', '_', '-'
 */
export function normalizeUsername(rawUsername: string): string {
  return rawUsername.trim().toLowerCase();
}

/**
 * Validates that a corporate username adheres to GRIMS security standards.
 */
export function isValidUsername(username: string): boolean {
  const normalized = normalizeUsername(username);
  return /^[a-z0-9._-]{3,40}$/.test(normalized);
}

/**
 * Deterministic, secure mapping from a corporate GRIMS username to an internal
 * Firebase Authentication email identity.
 *
 * This allows GRIMS employees to sign in with corporate usernames (e.g., "sysadmin",
 * "evelyn.mensah", "kwame.mensah") while leveraging Firebase Authentication's
 * native password hashing (scrypt) without storing plaintext passwords in Firestore.
 */
export function usernameToInternalAuthEmail(username: string): string {
  const normalized = normalizeUsername(username);
  if (!isValidUsername(normalized)) {
    throw new Error("Invalid corporate username format.");
  }
  return `${normalized}@${INTERNAL_AUTH_DOMAIN}`;
}

/**
 * Extracts the corporate username from an internal Firebase Authentication email.
 */
export function internalAuthEmailToUsername(email: string): string {
  const lower = email.trim().toLowerCase();
  const suffix = `@${INTERNAL_AUTH_DOMAIN}`;
  if (lower.endsWith(suffix)) {
    return lower.slice(0, -suffix.length);
  }
  return lower.split("@")[0] || lower;
}

/**
 * Canonical Role Matrix for GRIMS
 */
export const ROLE_DEFINITIONS: Record<RoleId, RoleDefinitionRecord> = {
  SYSTEM_ADMIN: {
    id: "SYSTEM_ADMIN",
    roleId: "SYSTEM_ADMIN",
    roleName: "System Administrator",
    scope: "REGIONAL_WIDE",
    description:
      "Full administrative authority over staff accounts, organizational hierarchy, role assignments, system settings, and protected records across all offices.",
    permissions: {
      canAccessAllOffices: true,
      canManageStaff: true,
      canManageOffices: true,
      canUploadDocuments: true,
      canAuthorizeDocuments: true,
      canEditProtectedDocuments: true,
      canDeleteDocuments: true,
      canSoftDeleteDocuments: true,
      canViewAuditLogs: true,
      canManageSystemSettings: true,
    },
    updatedAt: "2026-11-05T08:00:00.000Z",
  },
  REGIONAL_AUTHORIZER: {
    id: "REGIONAL_AUTHORIZER",
    roleId: "REGIONAL_AUTHORIZER",
    roleName: "Regional Authorizer",
    scope: "REGIONAL_WIDE",
    description:
      "Designated regional authority (3 identifiable seats) with cross-office access to review, approve, edit, reject, request corrections, and soft-delete documents across all District Offices.",
    permissions: {
      canAccessAllOffices: true,
      canManageStaff: false,
      canManageOffices: false,
      canUploadDocuments: true,
      canAuthorizeDocuments: true,
      canEditProtectedDocuments: true,
      canDeleteDocuments: false,
      canSoftDeleteDocuments: true,
      canViewAuditLogs: true,
      canManageSystemSettings: false,
    },
    updatedAt: "2026-11-05T08:00:00.000Z",
  },
  DISTRICT_ADMIN: {
    id: "DISTRICT_ADMIN",
    roleId: "DISTRICT_ADMIN",
    roleName: "District Administrator",
    scope: "OFFICE_SCOPED",
    description:
      "Manages operations within their single assigned District Office. Can view office staff, clients, loans, and office audit events, and upload documents for regional authorization.",
    permissions: {
      canAccessAllOffices: false,
      canManageStaff: false,
      canManageOffices: false,
      canUploadDocuments: true,
      canAuthorizeDocuments: false,
      canEditProtectedDocuments: false,
      canDeleteDocuments: false,
      canSoftDeleteDocuments: false,
      canViewAuditLogs: true,
      canManageSystemSettings: false,
    },
    updatedAt: "2026-11-05T08:00:00.000Z",
  },
  REGIONAL_MONITORING_OFFICER: {
    id: "REGIONAL_MONITORING_OFFICER",
    roleId: "REGIONAL_MONITORING_OFFICER",
    roleName: "Regional Monitoring Officer",
    scope: "REGIONAL_WIDE",
    description:
      "Monitors the Credit Officer Performance Scorecard region-wide: views the Staff KPI dashboard, sets targets and weights, adds monitoring comments and marks reviews, and publishes announcements. Read-only everywhere else — cannot alter or delete any other records.",
    permissions: {
      canAccessAllOffices: true,
      canManageStaff: false,
      canManageOffices: false,
      canUploadDocuments: false,
      canAuthorizeDocuments: false,
      canEditProtectedDocuments: false,
      canDeleteDocuments: false,
      canSoftDeleteDocuments: false,
      canViewAuditLogs: false,
      canManageSystemSettings: false,
    },
    updatedAt: "2026-11-13T00:00:00.000Z",
  },
  ACCOUNTS_OFFICER: {
    id: "ACCOUNTS_OFFICER",
    roleId: "ACCOUNTS_OFFICER",
    roleName: "Accounts Officer",
    scope: "OFFICE_SCOPED",
    description:
      "Handles financial schedules, collections, and accounting documentation restricted strictly to their assigned office. Cannot edit or delete protected documents.",
    permissions: {
      canAccessAllOffices: false,
      canManageStaff: false,
      canManageOffices: false,
      canUploadDocuments: true,
      canAuthorizeDocuments: false,
      canEditProtectedDocuments: false,
      canDeleteDocuments: false,
      canSoftDeleteDocuments: false,
      canViewAuditLogs: false,
      canManageSystemSettings: false,
    },
    updatedAt: "2026-11-05T08:00:00.000Z",
  },
  FIELD_OFFICER: {
    id: "FIELD_OFFICER",
    roleId: "FIELD_OFFICER",
    roleName: "District/Field Officer",
    scope: "OFFICE_SCOPED",
    description:
      "Conducts client onboarding, group visits, and document submissions within their assigned District Office. Restricted from accessing other District Offices or modifying protected records.",
    permissions: {
      canAccessAllOffices: false,
      canManageStaff: false,
      canManageOffices: false,
      canUploadDocuments: true,
      canAuthorizeDocuments: false,
      canEditProtectedDocuments: false,
      canDeleteDocuments: false,
      canSoftDeleteDocuments: false,
      canViewAuditLogs: false,
      canManageSystemSettings: false,
    },
    updatedAt: "2026-11-05T08:00:00.000Z",
  },
  DISTRICT_OFFICER: {
    id: "DISTRICT_OFFICER",
    roleId: "DISTRICT_OFFICER",
    roleName: "District Officer",
    scope: "OFFICE_SCOPED",
    description:
      "Executes district-level microfinance operations and document submissions within their assigned District Office. No staff or office administration and no regional authorization permissions.",
    permissions: {
      canAccessAllOffices: false,
      canManageStaff: false,
      canManageOffices: false,
      canUploadDocuments: true,
      canAuthorizeDocuments: false,
      canEditProtectedDocuments: false,
      canDeleteDocuments: false,
      canSoftDeleteDocuments: false,
      canViewAuditLogs: false,
      canManageSystemSettings: false,
    },
    updatedAt: "2026-11-05T08:00:00.000Z",
  },
  READ_ONLY_STAFF: {
    id: "READ_ONLY_STAFF",
    roleId: "READ_ONLY_STAFF",
    roleName: "Read-Only Staff",
    scope: "OFFICE_SCOPED",
    description:
      "Read-only access to permitted operational records within their assigned District Office. Cannot upload, approve, edit, archive, soft-delete, or hard-delete documents, and cannot create or modify records.",
    permissions: {
      canAccessAllOffices: false,
      canManageStaff: false,
      canManageOffices: false,
      canUploadDocuments: false,
      canAuthorizeDocuments: false,
      canEditProtectedDocuments: false,
      canDeleteDocuments: false,
      canSoftDeleteDocuments: false,
      canViewAuditLogs: false,
      canManageSystemSettings: false,
    },
    updatedAt: "2026-11-05T08:00:00.000Z",
  },
};

export const VALID_ROLE_IDS: RoleId[] = [
  "SYSTEM_ADMIN",
  "REGIONAL_AUTHORIZER",
  "DISTRICT_ADMIN",
  "REGIONAL_MONITORING_OFFICER",
  "ACCOUNTS_OFFICER",
  "DISTRICT_OFFICER",
  "FIELD_OFFICER",
  "READ_ONLY_STAFF",
];

/** Roles that may view and work with the Staff KPI scorecard (view, edit targets/weights, comment, review). */
export const KPI_ROLE_IDS: RoleId[] = ["SYSTEM_ADMIN", "REGIONAL_AUTHORIZER", "DISTRICT_ADMIN", "REGIONAL_MONITORING_OFFICER"];
export const canViewStaffKpis = (u: Pick<SessionUser, "role" | "status"> & { kpiAccess?: boolean }) =>
  u.status === "ACTIVE" && (KPI_ROLE_IDS.includes(u.role) || !!u.kpiAccess);
/** Edit scorecard targets/weights and add monitoring comments / mark reviewed. Same roster as viewing. */
export const canEditStaffKpis = (u: Pick<SessionUser, "role" | "status"> & { kpiAccess?: boolean }) => canViewStaffKpis(u);
export const canReviewKpis = (u: Pick<SessionUser, "role" | "status"> & { kpiAccess?: boolean }) => canViewStaffKpis(u);
/** Read-wide access to the loan ledger: administrators, authorizers and Regional Monitoring Officers. */
export const canReadAllLedgerOffices = (u: Pick<SessionUser, "role" | "status" | "isRegionalAuthorizer" | "authorizerSlot">) =>
  hasCrossOfficeAccess(u) || (u.status === "ACTIVE" && u.role === "REGIONAL_MONITORING_OFFICER");
/** Modules a Regional Monitoring Officer may open (monitor/read only; everything else is hidden). */
export const MONITORING_OFFICER_MODULES = ["DASHBOARD", "STAFF_KPI", "REPORTS_ANALYTICS", "COMMUNICATION_CENTRE"];

export function isValidRoleId(role: unknown): role is RoleId {
  return typeof role === "string" && VALID_ROLE_IDS.includes(role as RoleId);
}

/**
 * Checks whether a user is authorized to retrieve the staff roster:
 * - SYSTEM_ADMIN (all offices)
 * - REGIONAL_AUTHORIZER (all offices)
 * - DISTRICT_ADMIN (limited to their assigned office)
 */
export function canViewStaffRoster(
  user: Pick<
    SessionUser,
    "role" | "status" | "isRegionalAuthorizer" | "authorizerSlot"
  >
): boolean {
  if (user.status !== "ACTIVE") return false;
  if (hasCrossOfficeAccess(user)) return true;
  return user.role === "DISTRICT_ADMIN";
}

/**
 * Checks whether a user's role permits uploading documents to their permitted office.
 */
export function canUploadOfficeDocuments(
  user: Pick<SessionUser, "role" | "status">
): boolean {
  if (user.status !== "ACTIVE") return false;
  const def = ROLE_DEFINITIONS[user.role];
  return Boolean(def?.permissions.canUploadDocuments);
}

/**
 * Checks if a user has cross-office Regional authority (System Admin or one of the 3 Regional Authorizers)
 */
export function hasCrossOfficeAccess(
  user: Pick<SessionUser, "role" | "status" | "isRegionalAuthorizer" | "authorizerSlot">
): boolean {
  if (user.status !== "ACTIVE") return false;
  if (user.role === "SYSTEM_ADMIN") return true;
  if (
    user.role === "REGIONAL_AUTHORIZER" &&
    user.isRegionalAuthorizer &&
    (user.authorizerSlot === 1 || user.authorizerSlot === 2 || user.authorizerSlot === 3)
  ) {
    return true;
  }
  return false;
}

/**
 * Checks whether a user is permitted to read a record belonging to `recordOfficeId`.
 */
export function canAccessOfficeRecord(
  user: Pick<
    SessionUser,
    "role" | "status" | "officeId" | "isRegionalAuthorizer" | "authorizerSlot"
  >,
  recordOfficeId: string
): boolean {
  if (user.status !== "ACTIVE") return false;
  if (hasCrossOfficeAccess(user)) return true;
  return user.officeId === recordOfficeId;
}

/**
 * ============================================================================
 * Stage Two Phase 2A — Document Categories, Canonical Statuses & Retention Policy
 * ============================================================================
 */

export const STAGE_TWO_DOCUMENT_CATEGORIES: StageTwoDocumentCategory[] = [
  "CLIENT_IDENTIFICATION",
  "CLIENT_APPLICATION_FORM",
  "PASSPORT_PHOTOGRAPH",
  "GUARANTOR_DOCUMENT",
  "LOAN_APPLICATION",
  "LOAN_AGREEMENT",
  "DISBURSEMENT_DOCUMENT",
  "REPAYMENT_COLLECTION_SUPPORT",
  "ASSET_FINANCING_DOCUMENT",
  "VEHICLE_TRICYCLE_MOTORBIKE_DOC",
  "SEWING_HAIRDRYER_PURCHASE_DOC",
  "FIELD_VISIT_REPORT",
  "OTHER_ADMIN_FINANCIAL_DOC",
];

export const LEGACY_STAGE_ONE_DOCUMENT_CATEGORIES: LegacyStageOneDocumentCategory[] = [
  "KYC_DOSSIER",
  "LOAN_APPLICATION",
  "COLLATERAL_VALUATION",
  "DISBURSEMENT_VOUCHER",
  "RECONCILIATION_SHEET",
  "COMPLIANCE_REPORT",
];

export const VALID_DOCUMENT_CATEGORIES: DocumentCategory[] = [
  ...STAGE_TWO_DOCUMENT_CATEGORIES,
  "KYC_DOSSIER",
  "COLLATERAL_VALUATION",
  "DISBURSEMENT_VOUCHER",
  "RECONCILIATION_SHEET",
  "COMPLIANCE_REPORT",
];

export function isValidDocumentCategory(
  category: unknown
): category is DocumentCategory {
  return (
    typeof category === "string" &&
    VALID_DOCUMENT_CATEGORIES.includes(category as DocumentCategory)
  );
}

export interface DocumentCategoryDescriptor {
  id: DocumentCategory;
  label: string;
  folderGroup: Exclude<
    VaultFolderGroup,
    | "06_SOFT_DELETED_ARCHIVE"
    | "_QUARANTINE_UNSCANNED_HOLD"
    | "_QUARANTINE_MALWARE_SUSPICIOUS"
  >;
  isLegacyCategory: boolean;
  mappedCanonicalCategory: StageTwoDocumentCategory;
  provisionalRetentionDays: number;
  provisionalRetentionTrigger: RetentionStartTrigger;
  provisionalPolicyNotes: string;
}

export const DOCUMENT_CATEGORY_DESCRIPTORS: Record<
  DocumentCategory,
  DocumentCategoryDescriptor
> = {
  CLIENT_IDENTIFICATION: {
    id: "CLIENT_IDENTIFICATION",
    label: "Client Identification Document",
    folderGroup: "01_CLIENT_KYC_AND_IDENTITY",
    isLegacyCategory: false,
    mappedCanonicalCategory: "CLIENT_IDENTIFICATION",
    provisionalRetentionDays: 2555,
    provisionalRetentionTrigger: "LOAN_CLOSURE_DATE",
    provisionalPolicyNotes:
      "Provisional 7-year institutional policy from loan/account closure, subject to GRIMS management and legal/compliance confirmation.",
  },
  CLIENT_APPLICATION_FORM: {
    id: "CLIENT_APPLICATION_FORM",
    label: "Client Application & Onboarding Form",
    folderGroup: "01_CLIENT_KYC_AND_IDENTITY",
    isLegacyCategory: false,
    mappedCanonicalCategory: "CLIENT_APPLICATION_FORM",
    provisionalRetentionDays: 2555,
    provisionalRetentionTrigger: "UPLOAD_DATE",
    provisionalPolicyNotes:
      "Provisional 7-year institutional retention policy from upload date, subject to GRIMS management and legal/compliance confirmation.",
  },
  PASSPORT_PHOTOGRAPH: {
    id: "PASSPORT_PHOTOGRAPH",
    label: "Client / Guarantor Passport Photograph",
    folderGroup: "01_CLIENT_KYC_AND_IDENTITY",
    isLegacyCategory: false,
    mappedCanonicalCategory: "PASSPORT_PHOTOGRAPH",
    provisionalRetentionDays: 2555,
    provisionalRetentionTrigger: "LOAN_CLOSURE_DATE",
    provisionalPolicyNotes:
      "Provisional 7-year institutional retention policy from loan/account closure, subject to GRIMS management and legal/compliance confirmation.",
  },
  GUARANTOR_DOCUMENT: {
    id: "GUARANTOR_DOCUMENT",
    label: "Guarantor Identification & Undertaking Document",
    folderGroup: "01_CLIENT_KYC_AND_IDENTITY",
    isLegacyCategory: false,
    mappedCanonicalCategory: "GUARANTOR_DOCUMENT",
    provisionalRetentionDays: 2555,
    provisionalRetentionTrigger: "LOAN_CLOSURE_DATE",
    provisionalPolicyNotes:
      "Provisional 7-year institutional retention policy from loan closure, subject to GRIMS management and legal/compliance confirmation.",
  },
  LOAN_APPLICATION: {
    id: "LOAN_APPLICATION",
    label: "Loan Application & Credit Appraisal Dossier",
    folderGroup: "02_LOAN_ORIGINATION_AND_AGREEMENTS",
    isLegacyCategory: false,
    mappedCanonicalCategory: "LOAN_APPLICATION",
    provisionalRetentionDays: 2555,
    provisionalRetentionTrigger: "LOAN_CLOSURE_DATE",
    provisionalPolicyNotes:
      "Provisional 7-year institutional retention policy for credit files, subject to GRIMS management and legal/compliance confirmation.",
  },
  LOAN_AGREEMENT: {
    id: "LOAN_AGREEMENT",
    label: "Executed Loan Agreement & Facility Contract",
    folderGroup: "02_LOAN_ORIGINATION_AND_AGREEMENTS",
    isLegacyCategory: false,
    mappedCanonicalCategory: "LOAN_AGREEMENT",
    provisionalRetentionDays: 2555,
    provisionalRetentionTrigger: "LOAN_CLOSURE_DATE",
    provisionalPolicyNotes:
      "Provisional 7-year institutional retention policy for loan contracts, subject to GRIMS management and legal/compliance confirmation.",
  },
  DISBURSEMENT_DOCUMENT: {
    id: "DISBURSEMENT_DOCUMENT",
    label: "Loan Tranche Disbursement Document",
    folderGroup: "03_COLLECTIONS_AND_DISBURSEMENTS",
    isLegacyCategory: false,
    mappedCanonicalCategory: "DISBURSEMENT_DOCUMENT",
    provisionalRetentionDays: 2555,
    provisionalRetentionTrigger: "LAST_TRANSACTION_DATE",
    provisionalPolicyNotes:
      "Provisional 7-year institutional retention policy for financial disbursement records, subject to GRIMS management and legal/compliance confirmation.",
  },
  REPAYMENT_COLLECTION_SUPPORT: {
    id: "REPAYMENT_COLLECTION_SUPPORT",
    label: "Repayment & Collection Supporting Document",
    folderGroup: "03_COLLECTIONS_AND_DISBURSEMENTS",
    isLegacyCategory: false,
    mappedCanonicalCategory: "REPAYMENT_COLLECTION_SUPPORT",
    provisionalRetentionDays: 2555,
    provisionalRetentionTrigger: "LAST_TRANSACTION_DATE",
    provisionalPolicyNotes:
      "Provisional 7-year institutional retention policy for collection schedules and bank slips, subject to GRIMS management and legal/compliance confirmation.",
  },
  ASSET_FINANCING_DOCUMENT: {
    id: "ASSET_FINANCING_DOCUMENT",
    label: "Asset & Chattel Financing Document",
    folderGroup: "04_ASSET_AND_CHATTEL_FINANCING",
    isLegacyCategory: false,
    mappedCanonicalCategory: "ASSET_FINANCING_DOCUMENT",
    provisionalRetentionDays: 2555,
    provisionalRetentionTrigger: "LOAN_CLOSURE_DATE",
    provisionalPolicyNotes:
      "Provisional 7-year institutional retention policy for financed asset records, subject to GRIMS management and legal/compliance confirmation.",
  },
  VEHICLE_TRICYCLE_MOTORBIKE_DOC: {
    id: "VEHICLE_TRICYCLE_MOTORBIKE_DOC",
    label: "Vehicle, Tricycle (Aboboyaa) & Motorbike Ownership Document",
    folderGroup: "04_ASSET_AND_CHATTEL_FINANCING",
    isLegacyCategory: false,
    mappedCanonicalCategory: "VEHICLE_TRICYCLE_MOTORBIKE_DOC",
    provisionalRetentionDays: 2555,
    provisionalRetentionTrigger: "LOAN_CLOSURE_DATE",
    provisionalPolicyNotes:
      "Provisional 7-year institutional retention policy for DVLA/mobility title documents, subject to GRIMS management and legal/compliance confirmation.",
  },
  SEWING_HAIRDRYER_PURCHASE_DOC: {
    id: "SEWING_HAIRDRYER_PURCHASE_DOC",
    label: "Sewing Machine & Hairdryer Purchase / Trade Equipment Document",
    folderGroup: "04_ASSET_AND_CHATTEL_FINANCING",
    isLegacyCategory: false,
    mappedCanonicalCategory: "SEWING_HAIRDRYER_PURCHASE_DOC",
    provisionalRetentionDays: 2555,
    provisionalRetentionTrigger: "LOAN_CLOSURE_DATE",
    provisionalPolicyNotes:
      "Provisional 7-year institutional retention policy for vocational equipment financing invoices, subject to GRIMS management and legal/compliance confirmation.",
  },
  FIELD_VISIT_REPORT: {
    id: "FIELD_VISIT_REPORT",
    label: "Field Visit & Pre-Disbursement Verification Report",
    folderGroup: "05_FIELD_AND_ADMIN_GOVERNANCE",
    isLegacyCategory: false,
    mappedCanonicalCategory: "FIELD_VISIT_REPORT",
    provisionalRetentionDays: 1825,
    provisionalRetentionTrigger: "UPLOAD_DATE",
    provisionalPolicyNotes:
      "Provisional 5-year institutional retention policy for field inspection logs, configurable by SYSTEM_ADMIN.",
  },
  OTHER_ADMIN_FINANCIAL_DOC: {
    id: "OTHER_ADMIN_FINANCIAL_DOC",
    label: "Other Administrative & Financial Document",
    folderGroup: "05_FIELD_AND_ADMIN_GOVERNANCE",
    isLegacyCategory: false,
    mappedCanonicalCategory: "OTHER_ADMIN_FINANCIAL_DOC",
    provisionalRetentionDays: 1825,
    provisionalRetentionTrigger: "UPLOAD_DATE",
    provisionalPolicyNotes:
      "Provisional 5-year institutional retention policy for general administrative records, configurable by SYSTEM_ADMIN.",
  },
  // Legacy Stage One Categories (retained without data loss)
  KYC_DOSSIER: {
    id: "KYC_DOSSIER",
    label: "KYC & Identity Verification Dossier (Legacy)",
    folderGroup: "01_CLIENT_KYC_AND_IDENTITY",
    isLegacyCategory: true,
    mappedCanonicalCategory: "CLIENT_IDENTIFICATION",
    provisionalRetentionDays: 2555,
    provisionalRetentionTrigger: "LOAN_CLOSURE_DATE",
    provisionalPolicyNotes:
      "Legacy Stage One KYC category mapped to 01_CLIENT_KYC_AND_IDENTITY with provisional 7-year retention.",
  },
  COLLATERAL_VALUATION: {
    id: "COLLATERAL_VALUATION",
    label: "Collateral & Chattel Valuation (Legacy)",
    folderGroup: "04_ASSET_AND_CHATTEL_FINANCING",
    isLegacyCategory: true,
    mappedCanonicalCategory: "ASSET_FINANCING_DOCUMENT",
    provisionalRetentionDays: 2555,
    provisionalRetentionTrigger: "LOAN_CLOSURE_DATE",
    provisionalPolicyNotes:
      "Legacy Stage One Collateral category mapped to 04_ASSET_AND_CHATTEL_FINANCING with provisional 7-year retention.",
  },
  DISBURSEMENT_VOUCHER: {
    id: "DISBURSEMENT_VOUCHER",
    label: "Tranche Disbursement Voucher (Legacy)",
    folderGroup: "03_COLLECTIONS_AND_DISBURSEMENTS",
    isLegacyCategory: true,
    mappedCanonicalCategory: "DISBURSEMENT_DOCUMENT",
    provisionalRetentionDays: 2555,
    provisionalRetentionTrigger: "LAST_TRANSACTION_DATE",
    provisionalPolicyNotes:
      "Legacy Stage One Disbursement category mapped to 03_COLLECTIONS_AND_DISBURSEMENTS with provisional 7-year retention.",
  },
  RECONCILIATION_SHEET: {
    id: "RECONCILIATION_SHEET",
    label: "Treasury & Cashbook Reconciliation (Legacy)",
    folderGroup: "03_COLLECTIONS_AND_DISBURSEMENTS",
    isLegacyCategory: true,
    mappedCanonicalCategory: "REPAYMENT_COLLECTION_SUPPORT",
    provisionalRetentionDays: 2555,
    provisionalRetentionTrigger: "LAST_TRANSACTION_DATE",
    provisionalPolicyNotes:
      "Legacy Stage One Reconciliation category mapped to 03_COLLECTIONS_AND_DISBURSEMENTS with provisional 7-year retention.",
  },
  COMPLIANCE_REPORT: {
    id: "COMPLIANCE_REPORT",
    label: "Field & Regulatory Compliance Report (Legacy)",
    folderGroup: "05_FIELD_AND_ADMIN_GOVERNANCE",
    isLegacyCategory: true,
    mappedCanonicalCategory: "FIELD_VISIT_REPORT",
    provisionalRetentionDays: 1825,
    provisionalRetentionTrigger: "UPLOAD_DATE",
    provisionalPolicyNotes:
      "Legacy Stage One Compliance category mapped to 05_FIELD_AND_ADMIN_GOVERNANCE with provisional 5-year retention.",
  },
};

export function getVaultFolderGroupForCategory(
  category: DocumentCategory
): VaultFolderGroup {
  return (
    DOCUMENT_CATEGORY_DESCRIPTORS[category]?.folderGroup ||
    "05_FIELD_AND_ADMIN_GOVERNANCE"
  );
}

export const CANONICAL_DOCUMENT_AUTHORIZATION_STATUSES: DocumentAuthorizationStatus[] =
  [
    "PENDING_REVIEW",
    "APPROVED",
    "REJECTED",
    "CORRECTION_REQUESTED",
    "SOFT_DELETED",
  ];

export const VALID_DOCUMENT_AUTHORIZATION_STATUSES: DocumentAuthorizationStatus[] =
  [
    "PENDING_REVIEW",
    "PENDING",
    "APPROVED",
    "REJECTED",
    "CORRECTION_REQUESTED",
    "SOFT_DELETED",
  ];

/**
 * Returns true if the document is awaiting Regional Authorizer review,
 * supporting both Stage Two `PENDING_REVIEW` and legacy Stage One `PENDING`.
 */
export function isPendingReviewStatus(
  status: DocumentAuthorizationStatus | string
): boolean {
  return status === "PENDING_REVIEW" || status === "PENDING";
}

/**
 * Normalizes legacy `PENDING` to canonical `PENDING_REVIEW` for workflow comparisons.
 */
export function normalizeAuthorizationStatus(
  status: DocumentAuthorizationStatus
): DocumentAuthorizationStatus {
  return status === "PENDING" ? "PENDING_REVIEW" : status;
}

/**
 * Builds the default configurable category-based retention policy dictionary.
 * All policies are explicitly marked `isProvisionalPolicy: true` until confirmed
 * by GRIMS management or its legal/compliance adviser.
 */
export function buildDefaultCategoryRetentionPolicies(
  updatedAt = "2026-11-05T08:00:00.000Z",
  updatedBy = "usr-sysadmin-001"
): Record<DocumentCategory, CategoryRetentionPolicyRule> {
  const result = {} as Record<DocumentCategory, CategoryRetentionPolicyRule>;
  for (const cat of VALID_DOCUMENT_CATEGORIES) {
    const desc = DOCUMENT_CATEGORY_DESCRIPTORS[cat];
    result[cat] = {
      policyId: `RET-POL-${cat}`,
      category: cat,
      retentionDurationDays: desc.provisionalRetentionDays,
      retentionStartTrigger: desc.provisionalRetentionTrigger,
      isProvisionalPolicy: true,
      policyBasisNotes: desc.provisionalPolicyNotes,
      requireExplicitAdminDeletionAfterExpiry: true,
      updatedAt,
      updatedBy,
    };
  }
  return result;
}

/**
 * Computes the immutable retention policy snapshot recorded on a document at creation
 * or trigger resolution time, ensuring subsequent policy edits do not silently rewrite
 * historical retention decisions.
 */
export function buildAppliedRetentionPolicySnapshot(params: {
  category: DocumentCategory;
  actorUid: string;
  appliedAtIso: string;
  triggerEventDateIso?: string | null;
  configuredPolicies?: Partial<
    Record<DocumentCategory, CategoryRetentionPolicyRule>
  >;
}): AppliedDocumentRetentionPolicySnapshot {
  const defaultPolicies = buildDefaultCategoryRetentionPolicies(
    params.appliedAtIso,
    params.actorUid
  );
  const rule =
    params.configuredPolicies?.[params.category] ||
    defaultPolicies[params.category];

  // If the trigger is UPLOAD_DATE, the start date is immediately known (`appliedAtIso`).
  // For event-driven triggers (e.g., LOAN_CLOSURE_DATE) where the event has not occurred yet,
  // `retentionStartDate` is null unless `triggerEventDateIso` is provided; if omitted, we still
  // compute a baseline minimum `retentionUntil` from `appliedAtIso` so the record is protected
  // from premature deletion while awaiting closure.
  const effectiveStartIso =
    params.triggerEventDateIso !== undefined
      ? params.triggerEventDateIso
      : rule.retentionStartTrigger === "UPLOAD_DATE"
      ? params.appliedAtIso
      : params.appliedAtIso;

  const retentionUntil = effectiveStartIso
    ? new Date(
        new Date(effectiveStartIso).getTime() +
          rule.retentionDurationDays * 86_400_000
      ).toISOString()
    : null;

  return {
    policyId: rule.policyId,
    category: rule.category,
    retentionDurationDays: rule.retentionDurationDays,
    retentionStartTrigger: rule.retentionStartTrigger,
    retentionStartDate:
      rule.retentionStartTrigger === "UPLOAD_DATE"
        ? params.appliedAtIso
        : params.triggerEventDateIso ?? null,
    retentionUntil,
    isProvisionalPolicy: rule.isProvisionalPolicy,
    appliedAt: params.appliedAtIso,
    appliedByUserId: params.actorUid,
  };
}

/**
 * Evaluates whether a document is protected against permanent deletion (`HARD_DELETE`)
 * due to an active legal/audit/dispute/investigation hold or an unexpired retention period.
 * Rechecks both `hasActiveHold` and the authoritative `retentionHolds` array, as well as
 * `retentionUntil`, `appliedRetentionPolicy`, and the authoritative category policy.
 */
export function checkDocumentDeletionRetentionGate(
  doc: Pick<
    DocumentRecord,
    | "category"
    | "createdAt"
    | "retentionUntil"
    | "hasActiveHold"
    | "retentionHolds"
    | "appliedRetentionPolicy"
  >,
  nowIso: string = new Date().toISOString(),
  configuredPolicies?: Partial<
    Record<DocumentCategory, CategoryRetentionPolicyRule>
  >
): {
  canDeletePermanently: boolean;
  blockedByActiveHold: boolean;
  blockedByActiveRetention: boolean;
  reason: string | null;
} {
  const activeHolds = (doc.retentionHolds || []).filter((h) => h.isActive);
  const hasHold = Boolean(doc.hasActiveHold) || activeHolds.length > 0;
  if (hasHold) {
    const holdTypes =
      activeHolds.map((h) => h.holdType).join(", ") || "ACTIVE_HOLD";
    return {
      canDeletePermanently: false,
      blockedByActiveHold: true,
      blockedByActiveRetention: false,
      reason: `Permanent deletion blocked: Document is subject to an active hold (${holdTypes}).`,
    };
  }

  // If an event-driven retention policy (e.g., LOAN_CLOSURE_DATE) has not yet triggered
  // and no explicit retentionUntil has been resolved, block permanent deletion.
  if (
    doc.appliedRetentionPolicy &&
    doc.appliedRetentionPolicy.retentionStartTrigger !== "UPLOAD_DATE" &&
    !doc.appliedRetentionPolicy.retentionStartDate &&
    !doc.retentionUntil &&
    !doc.appliedRetentionPolicy.retentionUntil
  ) {
    return {
      canDeletePermanently: false,
      blockedByActiveHold: false,
      blockedByActiveRetention: true,
      reason: `Permanent deletion blocked: Retention trigger event (${doc.appliedRetentionPolicy.retentionStartTrigger}) has not yet resolved.`,
    };
  }

  let effectiveRetentionUntil =
    doc.retentionUntil || doc.appliedRetentionPolicy?.retentionUntil || null;

  // Fallback to authoritative category retention policy measured from createdAt if missing on legacy record
  if (!effectiveRetentionUntil && doc.category && doc.createdAt) {
    const fallbackSnapshot = buildAppliedRetentionPolicySnapshot({
      category: doc.category,
      actorUid: "system-retention-verifier",
      appliedAtIso: doc.createdAt,
      configuredPolicies,
    });
    effectiveRetentionUntil = fallbackSnapshot.retentionUntil;
  }

  if (
    effectiveRetentionUntil &&
    new Date(effectiveRetentionUntil).getTime() > new Date(nowIso).getTime()
  ) {
    return {
      canDeletePermanently: false,
      blockedByActiveHold: false,
      blockedByActiveRetention: true,
      reason: `Permanent deletion blocked: Document retention period remains active until ${effectiveRetentionUntil}.`,
    };
  }

  return {
    canDeletePermanently: true,
    blockedByActiveHold: false,
    blockedByActiveRetention: false,
    reason: null,
  };
}

/**
 * Server-authoritative fields on `DocumentRecord` that ordinary clients are never
 * permitted to set or override directly in upload or mutation request payloads.
 */
export const SERVER_AUTHORITATIVE_DOCUMENT_FIELDS = [
  "id",
  "documentCode",
  "storedFileName",
  "checksumSha256",
  "storageProvider",
  "storageFileId",
  "storageFolderId",
  "storagePath",
  "uploadStatus",
  "uploadIntentCreatedAt",
  "uploadCompletedAt",
  "securityScanStatus",
  "securityScanSummary",
  "isQuarantined",
  "quarantineState",
  "versionNumber",
  "previousVersionId",
  "previousVersions",
  "uploadedBy",
  "uploadedByName",
  "uploadedByEmployeeId",
  "uploadedByRole",
  "status",
  "isProtected",
  "authorizedById",
  "authorizedByName",
  "authorizedByEmployeeId",
  "authorizedBySlot",
  "authorizationNotes",
  "authorizedAt",
  "lastAuthorizationId",
  "lastEditedById",
  "lastEditedByName",
  "softDeleteState",
  "appliedRetentionPolicy",
  "retentionUntil",
  "hasActiveHold",
  "retentionHolds",
  "createdAt",
  "updatedAt",
] as const;

/**
 * Detects any server-authoritative fields present in a client-supplied request payload.
 */
export function detectForbiddenClientDocumentFields(
  payload: Record<string, unknown> | null | undefined
): string[] {
  if (!payload || typeof payload !== "object") return [];
  const forbidden: string[] = [];
  for (const field of SERVER_AUTHORITATIVE_DOCUMENT_FIELDS) {
    if (field in payload && payload[field] !== undefined) {
      forbidden.push(field);
    }
  }
  return forbidden;
}

/**
 * Validates the state consistency of a `DocumentRecord` across:
 * - `uploadStatus`
 * - `status`
 * - `securityScanStatus`
 * - `isQuarantined`
 * - `quarantineState`
 * - `softDeleteState`
 * - `retentionUntil`
 * - `hasActiveHold`
 */
export function validateDocumentStateConsistency(doc: DocumentRecord): {
  valid: boolean;
  errors: string[];
} {
  const errors: string[] = [];

  // 1. uploadStatus vs status
  if (doc.uploadStatus && doc.uploadStatus !== "COMPLETED") {
    if (doc.status === "APPROVED") {
      errors.push(
        `Inconsistent state: Document with uploadStatus '${doc.uploadStatus}' cannot have status 'APPROVED'.`
      );
    }
  }

  // 2. isQuarantined vs quarantineState vs securityScanStatus
  const qFlag = Boolean(doc.isQuarantined);
  const qStateFlag = Boolean(doc.quarantineState?.isQuarantined);
  if (doc.quarantineState && qFlag !== qStateFlag) {
    errors.push(
      `Inconsistent state: isQuarantined (${qFlag}) does not match quarantineState.isQuarantined (${qStateFlag}).`
    );
  }
  if (qFlag) {
    if (doc.quarantineState && doc.quarantineState.quarantineType === "NONE") {
      errors.push(
        "Inconsistent state: Quarantined document cannot have quarantineType 'NONE'."
      );
    }
    if (doc.securityScanStatus === "CLEAN") {
      errors.push(
        "Inconsistent state: Quarantined document cannot have securityScanStatus 'CLEAN'."
      );
    }
  } else {
    if (
      doc.quarantineState &&
      doc.quarantineState.quarantineType !== "NONE"
    ) {
      errors.push(
        `Inconsistent state: Non-quarantined document has quarantineType '${doc.quarantineState.quarantineType}'.`
      );
    }
    if (
      doc.securityScanStatus === "QUARANTINED_UNSCANNED" ||
      doc.securityScanStatus === "QUARANTINED_SUSPICIOUS"
    ) {
      errors.push(
        `Inconsistent state: Document with securityScanStatus '${doc.securityScanStatus}' must have isQuarantined = true.`
      );
    }
  }

  // 3. status === APPROVED vs quarantine & securityScanStatus
  if (doc.status === "APPROVED") {
    if (qFlag || qStateFlag) {
      errors.push(
        "Inconsistent state: Quarantined document cannot be in 'APPROVED' status."
      );
    }
    if (
      doc.securityScanStatus &&
      doc.securityScanStatus !== "CLEAN" &&
      doc.securityScanStatus !== "UNSCANNED_STRUCTURAL_PASS"
    ) {
      errors.push(
        `Inconsistent state: Document with securityScanStatus '${doc.securityScanStatus}' cannot be 'APPROVED'.`
      );
    }
  }

  // 4. status === SOFT_DELETED vs softDeleteState
  if (doc.status === "SOFT_DELETED") {
    if (!doc.softDeleteState?.isSoftDeleted) {
      errors.push(
        "Inconsistent state: Document with status 'SOFT_DELETED' must have softDeleteState.isSoftDeleted = true."
      );
    }
    if (
      doc.softDeleteState?.archiveStoragePath &&
      !doc.softDeleteState.archiveStoragePath.includes("06_SOFT_DELETED_ARCHIVE")
    ) {
      errors.push(
        "Inconsistent state: Soft-deleted document archive path must reference '06_SOFT_DELETED_ARCHIVE'."
      );
    }
  } else if (doc.softDeleteState?.isSoftDeleted) {
    errors.push(
      `Inconsistent state: Document with status '${doc.status}' cannot have softDeleteState.isSoftDeleted = true.`
    );
  }

  // 5. retentionUntil vs appliedRetentionPolicy
  if (
    doc.appliedRetentionPolicy &&
    doc.retentionUntil !== doc.appliedRetentionPolicy.retentionUntil
  ) {
    errors.push(
      `Inconsistent state: Document retentionUntil (${doc.retentionUntil}) does not match appliedRetentionPolicy.retentionUntil (${doc.appliedRetentionPolicy.retentionUntil}).`
    );
  }

  // 6. hasActiveHold vs retentionHolds
  const activeHoldExists = Boolean(
    (doc.retentionHolds || []).some((h) => h.isActive)
  );
  if (Boolean(doc.hasActiveHold) !== activeHoldExists) {
    errors.push(
      `Inconsistent state: hasActiveHold (${Boolean(
        doc.hasActiveHold
      )}) does not match active entries in retentionHolds (${activeHoldExists}).`
    );
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}
