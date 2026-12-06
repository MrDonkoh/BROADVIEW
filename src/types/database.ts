/**
 * BROADVIEW — multi-tenant lending management platform
 * Typed Firestore Database Models & Domain Schema
 *
 * Covers all 18 required collections:
 * 1. offices
 * 2. users
 * 3. roles
 * 4. clients
 * 5. groups
 * 6. loans
 * 7. loanProducts
 * 8. documents
 * 9. authorizations
 * 10. repaymentSchedules
 * 11. collections
 * 12. receipts
 * 13. fieldVisits
 * 14. announcements
 * 15. notifications
 * 16. auditLogs
 * 17. officeSequences
 * 18. systemSettings
 */

export type FirestoreCollectionName =
  | "offices"
  | "users"
  | "roles"
  | "clients"
  | "groups"
  | "loans"
  | "loanProducts"
  | "documents"
  | "authorizations"
  | "repaymentSchedules"
  | "collections"
  | "receipts"
  | "fieldVisits"
  | "announcements"
  | "notifications"
  | "auditLogs"
  | "officeSequences"
  | "systemSettings";

export type RoleId =
  | "SYSTEM_ADMIN"
  | "REGIONAL_AUTHORIZER"
  | "DISTRICT_ADMIN"
  | "REGIONAL_MONITORING_OFFICER"
  | "ACCOUNTS_OFFICER"
  | "DISTRICT_OFFICER"
  | "FIELD_OFFICER"
  | "READ_ONLY_STAFF";

export type OfficeType = "REGIONAL" | "DISTRICT";

export type OfficeStatus = "ACTIVE" | "INACTIVE" | "MAINTENANCE";

export type AccountStatus = "ACTIVE" | "SUSPENDED" | "LOCKED";

export type AuthorizerSlot = 1 | 2 | 3;

/**
 * 1. Collection: `offices`
 */
export interface OfficeRecord {
  id: string; // e.g., "REG-HQ", "DIST-A", "DIST-B", ...
  officeId: string; // Self-referential officeId for consistent office-level querying
  officeName: string; // e.g., "Head Office", "Branch A"
  officeType: OfficeType;
  officeCode: string; // e.g., "GAR-HQ-00", "GAR-DO-A"
  location: string; // e.g., "Ministries Enclave, Accra"
  parentOfficeId: string | null; // null for Regional HQ, "REG-HQ" for District Offices
  officeAdministratorId: string | null;
  officeAdministratorName: string;
  staffMembers: string[]; // Array of staff user IDs assigned to this office
  staffCount: number;
  officeStatus: OfficeStatus;
  contactPhone?: string;
  displayOrder?: number; // position in the organisational structure (set by the System Administrator)
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  isDemoData: boolean;
}

/**
 * 2. Collection: `users`
 * Note: Passwords are NEVER stored in Firestore. Authentication uses Firebase Auth
 * via deterministic internal email mapping (`{username}@auth.grims.internal`).
 */
export interface UserRecord {
  id: string; // Matches Firebase Auth UID
  uid: string;
  username: string; // Normalized corporate username (e.g., "kwame.mensah")
  internalAuthEmail: string; // Mapped internal Firebase Auth identity (e.g., "kwame.mensah@auth.grims.internal")
  fullName: string;
  employeeId: string; // e.g., "GRIMS-ADM-001", "GRIMS-RA-001", "GRIMS-DOA-001"
  officeId: string; // Assigned Office ID ("REG-HQ", "DIST-A", etc.)
  officeName: string;
  position: string; // Job title / institutional designation
  role: RoleId;
  /** When set, the person holds a custom role built on `role` (the access level). */
  customRoleId?: string | null;
  status: AccountStatus;
  isRegionalAuthorizer: boolean;
  authorizerSlot?: AuthorizerSlot | null; // 1, 2, or 3 for the 3 designated Regional Authorizers
  authorizerTitle?: string | null; // Individually identifiable title for Regional Authorizers
  mustChangePassword: boolean; // True when created or reset with a temporary password
  passwordChangedAt: string | null;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  isDemoData: boolean;
}

/**
 * 3. Collection: `roles`
 */
export interface RoleDefinitionRecord {
  id: RoleId;
  roleId: RoleId;
  roleName: string;
  scope: "REGIONAL_WIDE" | "OFFICE_SCOPED";
  description: string;
  permissions: {
    canAccessAllOffices: boolean;
    canManageStaff: boolean;
    canManageOffices: boolean;
    canUploadDocuments: boolean;
    canAuthorizeDocuments: boolean;
    canEditProtectedDocuments: boolean;
    canDeleteDocuments: boolean;
    canSoftDeleteDocuments: boolean;
    canViewAuditLogs: boolean;
    canManageSystemSettings: boolean;
  };
  updatedAt: string;
}

/**
 * 4. Collection: `clients`
 */
export interface ClientRecord {
  id: string;
  clientCode: string; // e.g., "GAR-CL-A-001"
  fullName: string;
  ghanaCardNumberMasked: string; // Demo masked ID e.g., "GHA-000000001-X"
  phone: string;
  tradeSector: string;
  groupId: string | null;
  officeId: string;
  officeName: string;
  assignedOfficerId: string;
  status: "ACTIVE" | "INACTIVE" | "PENDING_VERIFICATION";
  registeredAt: string;
  isDemoData: boolean;
}

/**
 * 5. Collection: `groups`
 */
export interface SolidarityGroupRecord {
  id: string;
  groupCode: string;
  groupName: string;
  officeId: string;
  leaderClientId: string;
  memberCount: number;
  meetingDay: string;
  status: "ACTIVE" | "INACTIVE";
  createdAt: string;
  isDemoData: boolean;
}

/**
 * 6. Collection: `loans`
 */
export interface LoanRecord {
  id: string;
  loanReference: string; // e.g., "LN-2026-DOA-001"
  clientId: string;
  clientName: string;
  productId: string;
  productName: string;
  officeId: string;
  officeName: string;
  principalAmountGhs: number;
  outstandingBalanceGhs: number;
  interestRateAnnualPct: number;
  tenureMonths: number;
  status: "ACTIVE" | "PENDING_APPROVAL" | "CLOSED" | "ARREARS";
  disbursedAt: string;
  maturityDate: string;
  isDemoData: boolean;
}

/**
 * 7. Collection: `loanProducts`
 */
export interface LoanProductRecord {
  id: string;
  productCode: string;
  productName: string;
  category: "SME_WORKING_CAPITAL" | "GROUP_SOLIDARITY" | "AGRO_TRADE" | "MARKET_VENDOR";
  minAmountGhs: number;
  maxAmountGhs: number;
  defaultInterestRatePct: number;
  maxTenureMonths: number;
  status: "ACTIVE" | "ARCHIVED";
  isDemoData: boolean;
}

/**
 * 8. Collection: `documents`
 *
 * Stage Two Phase 2A Schema:
 * - Preserves backward compatibility with Stage One `PENDING` status and legacy categories.
 * - Keeps Upload Lifecycle (`uploadStatus`), Authorization Status (`status`),
 *   Security Scan Status (`securityScanStatus`), Soft Deletion (`softDeleteState`),
 *   Malware Quarantine (`quarantineState`), and Configurable Category-Based Retention
 *   (`appliedRetentionPolicy` + `retentionHolds`) strictly separate.
 */
export type DocumentAuthorizationStatus =
  | "PENDING_REVIEW" // Canonical initial status for all Stage Two uploads & replacements
  | "PENDING" // Legacy Stage One status retained for backward compatibility
  | "APPROVED"
  | "REJECTED"
  | "CORRECTION_REQUESTED"
  | "SOFT_DELETED";

export type StageTwoDocumentCategory =
  | "CLIENT_IDENTIFICATION"
  | "CLIENT_APPLICATION_FORM"
  | "PASSPORT_PHOTOGRAPH"
  | "GUARANTOR_DOCUMENT"
  | "LOAN_APPLICATION"
  | "LOAN_AGREEMENT"
  | "DISBURSEMENT_DOCUMENT"
  | "REPAYMENT_COLLECTION_SUPPORT"
  | "ASSET_FINANCING_DOCUMENT"
  | "VEHICLE_TRICYCLE_MOTORBIKE_DOC"
  | "SEWING_HAIRDRYER_PURCHASE_DOC"
  | "FIELD_VISIT_REPORT"
  | "OTHER_ADMIN_FINANCIAL_DOC";

export type LegacyStageOneDocumentCategory =
  | "KYC_DOSSIER"
  | "LOAN_APPLICATION"
  | "COLLATERAL_VALUATION"
  | "DISBURSEMENT_VOUCHER"
  | "RECONCILIATION_SHEET"
  | "COMPLIANCE_REPORT";

export type DocumentCategory =
  | StageTwoDocumentCategory
  | LegacyStageOneDocumentCategory;

/**
 * Distinct storage folder groups:
 * - Operational category groups (01..05)
 * - Soft-delete archive (06_SOFT_DELETED_ARCHIVE) — strictly separate from malware quarantine
 * - Malware / unscanned quarantine folders (_QUARANTINE_UNSCANNED_HOLD, _QUARANTINE_MALWARE_SUSPICIOUS)
 */
export type VaultFolderGroup =
  | "01_CLIENT_KYC_AND_IDENTITY"
  | "02_LOAN_ORIGINATION_AND_AGREEMENTS"
  | "03_COLLECTIONS_AND_DISBURSEMENTS"
  | "04_ASSET_AND_CHATTEL_FINANCING"
  | "05_FIELD_AND_ADMIN_GOVERNANCE"
  | "06_SOFT_DELETED_ARCHIVE"
  | "_QUARANTINE_UNSCANNED_HOLD"
  | "_QUARANTINE_MALWARE_SUSPICIOUS";

export type SupportedDocumentExtension =
  | ".pdf"
  | ".doc"
  | ".docx"
  | ".xls"
  | ".xlsx"
  | ".ppt"
  | ".pptx"
  | ".jpg"
  | ".jpeg"
  | ".png"
  | ".webp";

export type SupportedDocumentFormatFamily =
  | "PDF"
  | "WORD_LEGACY_OLE"
  | "WORD_OOXML"
  | "EXCEL_LEGACY_OLE"
  | "EXCEL_OOXML"
  | "POWERPOINT_LEGACY_OLE"
  | "POWERPOINT_OOXML"
  | "IMAGE";

export type StorageBackendType =
  | "GOOGLE_DRIVE"
  | "LOCAL_VAULT"
  | "LEGACY_SEED";

/**
 * Separate Upload Lifecycle Status (independent of authorization status and malware scan status)
 */
export type UploadLifecycleStatus =
  | "INTENT_CREATED" // Firestore upload intent written before binary upload begins
  | "UPLOADING" // Binary transfer in progress
  | "COMPLETED" // Binary storage and Firestore metadata commitment verified
  | "FAILED_STORAGE" // Storage write failed; never shown as a valid operational document
  | "ORPHAN_RECOVERY_PENDING" // Storage write succeeded, metadata commit interrupted
  | "ABANDONED_EXPIRED"; // Expired intent cleaned up by reconciliation

/**
 * Separate Security Scan Status (structural parsing is never represented as antivirus clearance)
 */
export type SecurityScanStatus =
  | "UNSCANNED_PENDING" // Initial state prior to scan hook
  | "SCANNING" // Antivirus scan in progress
  | "UNSCANNED_STRUCTURAL_PASS" // Dev/Test mode only: passed structural checks; external AV not run
  | "CLEAN" // Verified clean by external antivirus scanner
  | "QUARANTINED_UNSCANNED" // Production mode: external AV unavailable; held in quarantine
  | "QUARANTINED_SUSPICIOUS" // Flagged by structural or antivirus check; held in malware quarantine
  | "QUARANTINE_PURGED"; // Confirmed malicious binary permanently purged by SYSTEM_ADMIN

/**
 * Configurable Category-Based Retention Policy & Legal/Audit Hold Models
 * Note: Retention periods are configurable institutional policies (e.g., provisional 7-year
 * configuration for selected financial categories subject to GRIMS management / legal confirmation)
 * and are never hard-coded as universal statutory mandates or used for automatic unapproved deletion.
 */
export type RetentionStartTrigger =
  | "UPLOAD_DATE"
  | "AUTHORIZATION_DATE"
  | "LOAN_CLOSURE_DATE"
  | "LAST_TRANSACTION_DATE"
  | "MANUAL_EFFECTIVE_DATE";

export type RetentionHoldType =
  | "LEGAL_HOLD"
  | "AUDIT_HOLD"
  | "DISPUTE_HOLD"
  | "INVESTIGATION_HOLD";

export interface DocumentRetentionHold {
  holdId: string;
  holdType: RetentionHoldType;
  isActive: boolean;
  reason: string;
  referenceNumber?: string | null;
  placedByUserId: string;
  placedByStaffId: string;
  placedByName: string;
  placedAt: string;
  releasedByUserId?: string | null;
  releasedByName?: string | null;
  releasedAt?: string | null;
  releaseJustification?: string | null;
}

export interface CategoryRetentionPolicyRule {
  policyId: string;
  category: DocumentCategory;
  retentionDurationDays: number;
  retentionStartTrigger: RetentionStartTrigger;
  isProvisionalPolicy: boolean;
  policyBasisNotes: string;
  requireExplicitAdminDeletionAfterExpiry: true;
  updatedAt: string;
  updatedBy: string;
}

export interface AppliedDocumentRetentionPolicySnapshot {
  policyId: string;
  category: DocumentCategory;
  retentionDurationDays: number;
  retentionStartTrigger: RetentionStartTrigger;
  retentionStartDate: string | null; // Null when awaiting future trigger event (e.g., LOAN_CLOSURE_DATE)
  retentionUntil: string | null; // Calculated ISO-8601 expiry once retentionStartDate is known
  isProvisionalPolicy: boolean;
  appliedAt: string;
  appliedByUserId: string;
}

/**
 * Separate Soft-Deletion State (uses 06_SOFT_DELETED_ARCHIVE, never malware quarantine)
 */
export interface DocumentSoftDeleteState {
  isSoftDeleted: boolean;
  softDeletedAt: string | null;
  softDeletedById: string | null;
  softDeletedByName: string | null;
  softDeleteReason: string | null;
  preSoftDeleteStatus: DocumentAuthorizationStatus | null;
  archiveStorageFolderId?: string | null;
  archiveStoragePath?: string | null;
  restoredAt?: string | null;
  restoredById?: string | null;
  restoredByName?: string | null;
  restoreRemarks?: string | null;
}

/**
 * Separate Malware / Security Quarantine State
 */
export interface DocumentQuarantineState {
  isQuarantined: boolean;
  quarantineType:
    | "NONE"
    | "UNSCANNED_HOLD"
    | "MALWARE_SUSPICIOUS"
    | "STRUCTURAL_ANOMALY";
  quarantineReason: string | null;
  quarantinedAt: string | null;
  quarantineStorageFolderId?: string | null;
  quarantineStoragePath?: string | null;
  scannerEngine?: string | null;
  lastScannedAt?: string | null;
  releasedByAdminId?: string | null;
  releasedAt?: string | null;
  releaseScanReference?: string | null;
}

/**
 * Historical Version Snapshot preserved when a CORRECTION_REQUESTED document is replaced
 */
export interface DocumentVersionSnapshot {
  versionNumber: number;
  originalFileName: string;
  storedFileName: string;
  fileType: string;
  fileExtension: string;
  fileSizeBytes: number;
  checksumSha256: string;
  storageProvider: StorageBackendType;
  storageFileId: string | null;
  storageFolderId: string | null;
  storagePath: string | null;
  securityScanStatus: SecurityScanStatus;
  uploadedBy: string;
  uploadedByName: string;
  uploadedByEmployeeId: string;
  uploadedAt: string;
  supersededAt: string;
  supersededByUserId: string;
  supersededReason: string;
}

/**
 * Key details read off an uploaded loan form (the Application for Small Loans
 * and the forms that accompany it), shown on the document so staff do not have to read
 * the whole scan. Every field may be null when the form does not carry it.
 */
export interface DocumentCaseSummary {
  loanNumber: string | null;
  clientName: string | null;
  clientType: "INDIVIDUAL" | "GROUP" | null;
  productCode: string | null;
  officeId: string | null;
  creditOfficer: string | null;
  contactPerson: string | null;
  phone: string | null;
  gender: string | null;
  beneficiaries: number | null;
  businessActivity: string | null;
  municipalDistrict: string | null;
  constituency: string | null;
  location: string | null;
  gpsAddress: string | null;
  guarantor: string | null;
  assetRegNo: string | null;
  accountNo: string | null;
  loanAmount: number | null;
  ratePerMonthPercent: number | null;
  tenureMonths: number | null;
  deposit: number | null;
  disbursementDate: string | null;
  firstDueDate: string | null;
  confidenceNotes: string | null;
  /** How the summary came to be: read automatically, or corrected by a member of staff. */
  readAt: string;
  readByName: string | null;
  editedAt?: string | null;
  editedByName?: string | null;
}

export interface DocumentRecord {
  id: string;
  documentCode: string; // e.g., "DOC-GAR-2026-001"
  title: string;
  category: DocumentCategory;
  categoryGroup?: VaultFolderGroup;
  description: string;

  // File Identity, Format & Integrity
  fileName: string; // Preserved for Stage One compatibility
  originalFileName?: string;
  storedFileName?: string;
  fileType: string; // Canonical verified MIME type
  declaredMimeType?: string;
  fileExtension?: string;
  formatFamily?: SupportedDocumentFormatFamily;
  fileSizeBytes: number;
  checksumSha256?: string | null; // SHA-256 integrity digest (not a claim of authenticity/malware clearance)

  // Office & Relational Entity References
  officeId: string;
  officeName: string;
  clientId?: string | null;
  clientReference?: string | null;
  loanId?: string | null;
  loanReference?: string | null;
  collectionId?: string | null;
  fieldVisitId?: string | null;

  /** Loan product this document belongs to; also the vault folder it is filed under. */
  productCode?: string | null;
  /**
   * The key details read off the loan form when the document was uploaded, so a reviewer
   * can see the case at a glance instead of paging through the scan. A suggestion only:
   * the form itself remains the record of truth.
   */
  caseSummary?: DocumentCaseSummary | null;

  // Storage Provider References (Never public URLs)
  storageProvider?: StorageBackendType;
  storageFileId?: string | null;
  storageFolderId?: string | null;
  storagePath?: string | null;

  // Separate Upload Lifecycle Status
  uploadStatus?: UploadLifecycleStatus;
  idempotencyKey?: string | null;
  uploadIntentCreatedAt?: string | null;
  uploadCompletedAt?: string | null;

  // Separate Security Scan & Quarantine Status
  securityScanStatus?: SecurityScanStatus;
  securityScanSummary?: string | null;
  isQuarantined?: boolean;
  quarantineState?: DocumentQuarantineState;

  // Versioning & Replacement Lineage
  versionNumber?: number;
  previousVersionId?: string | null;
  previousVersions?: DocumentVersionSnapshot[];

  // Uploader & Authorization State
  uploadedBy: string; // User ID
  uploadedByName: string;
  uploadedByEmployeeId: string;
  uploadedByRole?: RoleId;
  status: DocumentAuthorizationStatus;
  isProtected: boolean; // True once uploaded/submitted; district staff cannot edit or delete
  authorizedById: string | null;
  authorizedByName: string | null;
  authorizedByEmployeeId?: string | null;
  authorizedBySlot: AuthorizerSlot | null;
  authorizationNotes: string | null;
  authorizedAt: string | null;
  lastAuthorizationId?: string | null;
  lastEditedById: string | null;
  lastEditedByName: string | null;

  // Separate Soft-Delete State
  softDeleteState?: DocumentSoftDeleteState;

  // Configurable Retention Policy Snapshot & Active Holds
  appliedRetentionPolicy?: AppliedDocumentRetentionPolicySnapshot;
  retentionUntil?: string | null;
  hasActiveHold?: boolean;
  retentionHolds?: DocumentRetentionHold[];

  createdAt: string;
  updatedAt: string;
  isDemoData: boolean;
}

/**
 * 9. Collection: `authorizations`
 */
export type AuthorizationDecisionType =
  | "APPROVE"
  | "REJECT"
  | "REQUEST_CORRECTION"
  | "EDIT_RECORD"
  | "SOFT_DELETE"
  | "RESTORE";

export interface AuthorizationRecord {
  id: string;
  documentId: string;
  documentCode: string;
  documentTitle: string;
  officeId: string; // Office to which the target document belongs
  officeName: string;
  authorizerUserId: string;
  authorizerEmployeeId: string;
  authorizerName: string;
  authorizerSlot: AuthorizerSlot | null; // 1, 2, or 3 for the 3 designated Regional Authorizers
  decision: AuthorizationDecisionType;
  previousStatus: DocumentAuthorizationStatus;
  newStatus: DocumentAuthorizationStatus;
  remarks: string;
  timestamp: string;
  isDemoData: boolean;
}

/**
 * 10. Collection: `repaymentSchedules`
 */
export interface RepaymentScheduleRecord {
  id: string;
  loanId: string;
  loanReference: string;
  officeId: string;
  installmentNumber: number;
  dueDate: string;
  principalDueGhs: number;
  interestDueGhs: number;
  totalDueGhs: number;
  amountPaidGhs: number;
  status: "PAID" | "UPCOMING" | "PARTIAL" | "OVERDUE";
  isDemoData: boolean;
}

/**
 * 11. Collection: `collections`
 */
export interface CollectionRecord {
  id: string;
  collectionReference: string; // e.g., "COL-2026-DOA-001"
  loanId: string;
  loanReference: string;
  clientId: string;
  clientName: string;
  officeId: string;
  officeName: string;
  amountGhs: number;
  paymentChannel: "CASH_TELLER" | "FIELD_COLLECTION" | "BANK_DEPOSIT";
  recordedById: string;
  recordedByName: string;
  collectedAt: string;
  status: "POSTED" | "PENDING_VERIFICATION";
  isDemoData: boolean;
}

/**
 * 12. Collection: `receipts`
 */
export interface ReceiptRecord {
  id: string;
  receiptNumber: string; // e.g., "RCP-GAR-2026-001"
  collectionId: string;
  officeId: string;
  clientId: string;
  clientName: string;
  amountGhs: number;
  issuedById: string;
  issuedAt: string;
  isDemoData: boolean;
}

/**
 * 13. Collection: `fieldVisits`
 */
export interface FieldVisitRecord {
  id: string;
  visitCode: string;
  officeId: string;
  officeName: string;
  fieldOfficerId: string;
  fieldOfficerName: string;
  clientId: string;
  clientName: string;
  purpose: "PRE_DISBURSEMENT_INSPECTION" | "GROUP_MEETING" | "REPAYMENT_FOLLOWUP";
  locality: string;
  summaryNotes: string;
  visitedAt: string;
  status: "COMPLETED" | "SCHEDULED";
  isDemoData: boolean;
}

/**
 * 14. Collection: `announcements`
 */
export interface AnnouncementRecord {
  id: string;
  title: string;
  body: string;
  officeId: string; // Originating office ("REG-HQ")
  targetOfficeId: string; // "ALL" or specific officeId
  priority: "STANDARD" | "IMPORTANT" | "DIRECTIVE";
  publishedById: string;
  publishedByName: string;
  publishedAt: string;
  isDemoData: boolean;
}

/**
 * 15. Collection: `notifications`
 */
export interface NotificationRecord {
  id: string;
  officeId: string;
  recipientUserId: string | "ALL_OFFICE" | "ALL_AUTHORIZERS";
  title: string;
  message: string;
  category: "AUTHORIZATION" | "SECURITY" | "ACCOUNT" | "SYSTEM";
  relatedRecordRef: string;
  isRead: boolean;
  createdAt: string;
  isDemoData: boolean;
}

/**
 * 16. Collection: `auditLogs`
 * Strictly append-only. Ordinary users cannot edit or delete audit records.
 */
export type AuditActionType =
  | "LOGIN_SUCCESS"
  | "LOGIN_FAILED"
  | "LOGIN_BLOCKED_SUSPENDED"
  | "LOGOUT"
  | "STAFF_ACCOUNT_CREATED"
  | "STAFF_ACCOUNT_SUSPENDED"
  | "STAFF_ACCOUNT_ACTIVATED"
  | "STAFF_ACCOUNT_DELETED"
  | "REPAYMENT_RECORDED"
  | "LEDGER_LOAN_CREATED"
  | "LEDGER_LOAN_UPDATED"
  | "LEDGER_LOAN_ARCHIVED"
  | "LEDGER_LOAN_RESTORED"
  | "LEDGER_LOAN_DELETED"
  | "UNIDENTIFIED_PAYMENT_ASSIGNED"
  | "OFFLINE_RECEIPT_VERIFIED"
  | "OFFLINE_RECEIPT_REJECTED"
  | "PHYSICAL_RECEIPTS_SUBMITTED"
  | "PHYSICAL_RECEIPTS_REVIEWED"
  | "PHYSICAL_RECEIPTS_POSTED"
  | "ANNOUNCEMENT_PUBLISHED"
  | "ANNOUNCEMENT_REMOVED"
  | "LEDGER_TEMPLATE_UPDATED"
  | "STAFF_KPI_TARGET_SET"
  | "STAFF_KPI_NOTE"
  | "STAFF_KPI_SNAPSHOT"
  | "ROLE_CATALOGUE_CHANGED"
  | "LEDGER_EXPORTED"
  | "RECEIPT_SMS_SENT"
  | "SYSTEM_BACKUP"
  | "PASSWORD_CHANGED"
  | "PASSWORD_RESET_BY_ADMIN"
  | "ACCOUNT_RECOVERY_REQUESTED"
  | "PERMISSION_CHANGED"
  | "OFFICE_CREATED"
  | "OFFICE_UPDATED"
  | "DOCUMENT_UPLOAD_INITIATED"
  | "DOCUMENT_UPLOADED"
  | "DOCUMENT_UPLOAD_FAILED"
  | "DOCUMENT_QUARANTINED"
  | "SECURITY_SCAN_RESULT"
  | "QUARANTINE_RELEASED"
  | "QUARANTINED_FILE_PURGED"
  | "DOCUMENT_PREVIEWED"
  | "DOCUMENT_DOWNLOADED"
  | "DOCUMENT_REPLACED"
  | "DOCUMENT_APPROVED"
  | "DOCUMENT_REJECTED"
  | "DOCUMENT_CORRECTION_REQUESTED"
  | "DOCUMENT_EDITED"
  | "DOCUMENT_DELETED"
  | "DOCUMENT_SOFT_DELETED"
  | "DOCUMENT_RESTORED"
  | "RETENTION_HOLD_PLACED"
  | "RETENTION_HOLD_RELEASED"
  | "RETENTION_POLICY_UPDATED"
  | "STORAGE_CONFIG_UPDATED"
  | "SYSTEM_CONFIG_RECOVERED"
  | "BACKUP_COMPLETED_VERIFIED"
  | "BACKUP_RESTORATION_COMPLETED"
  | "AUDIT_LOGS_CLEARED"
  | "GALLERY_PHOTO_ADDED"
  | "GALLERY_PHOTO_REMOVED"
  | "UNAUTHORIZED_ACCESS_ATTEMPT";

export interface AuditLogRecord {
  id: string;
  userId: string;
  staffId: string; // Employee ID (e.g., "GRIMS-ADM-001")
  userName: string;
  userRole: RoleId | "UNAUTHENTICATED";
  officeId: string;
  officeName: string;
  action: AuditActionType;
  recordReference: string; // e.g., "documents/DOC-GAR-2026-001"
  timestamp: string; // ISO-8601 UTC timestamp
  metadata: {
    summary: string;
    before?: Record<string, unknown> | null;
    after?: Record<string, unknown> | null;
    ipAddress?: string;
    userAgent?: string;
  };
}

/**
 * 17. Collection: `officeSequences`
 */
export interface OfficeSequenceRecord {
  id: string; // e.g., "SEQ-DIST-A"
  officeId: string;
  clientCounter: number;
  loanCounter: number;
  documentCounter: number;
  receiptCounter: number;
  updatedAt: string;
}

/**
 * 18. Collection: `systemSettings`
 * - `GLOBAL_CONFIG`: Non-sensitive institutional settings & configurable category retention policies.
 * - `STORAGE_VAULT_CONFIG`: Server-only / SYSTEM_ADMIN-only authoritative storage configuration
 *   (blocked from ordinary client reads in Firestore Security Rules and stripped from `/api/state`).
 */
export interface SystemSettingsRecord {
  id: string; // "GLOBAL_CONFIG"
  systemName: string;
  fullSystemTitle: string;
  regionalHeadquartersName: string;
  regionalHeadquartersCode: string;
  currencyCode: "GHS";
  currencySymbol: "GH₵";
  sessionTimeoutMinutes: number;
  requireTemporaryPasswordChange: boolean;
  publicRegistrationEnabled: false; // Strictly false per Stage One specification
  designatedAuthorizerCount: 3;
  environmentLabel: "DEVELOPMENT_DEMONSTRATION";
  retentionPolicies?: Record<DocumentCategory, CategoryRetentionPolicyRule>;
  updatedAt: string;
  updatedBy: string;
}

export interface StorageVaultConfigRecord {
  id: "STORAGE_VAULT_CONFIG";
  activeStorageProvider: StorageBackendType;
  vaultRootFolderId: string | null;
  vaultRootFolderName: string;
  subfolderCache: Record<string, string>;
  maxMultipartPayloadBytes: number;
  unscannedFilePolicy: "DEV_ALLOW_STRUCTURAL_PASS" | "PROD_QUARANTINE_UNTIL_CLEAN";
  lastHealthCheckAt: string | null;
  lastHealthStatus: "HEALTHY" | "UNCONFIGURED" | "DEGRADED" | "ERROR";
  updatedAt: string;
  updatedBy: string;
}

/**
 * Authenticated Session Payload
 */
export interface SessionUser {
  uid: string;
  username: string;
  fullName: string;
  employeeId: string;
  officeId: string;
  officeName: string;
  position: string;
  role: RoleId;
  status: AccountStatus;
  isRegionalAuthorizer: boolean;
  authorizerSlot: AuthorizerSlot | null;
  authorizerTitle: string | null;
  mustChangePassword: boolean;
  /** Set only on sessions minted by the admin "View as tenant" ticket flow. */
  isImpersonating?: boolean;
  /** Custom role (if any) and the display name shown for the person's role. */
  customRoleId?: string | null;
  roleLabel?: string;
  /** Modules a custom role may open (null/absent = the built-in role's normal modules). */
  allowedModules?: string[] | null;
  /** Granted by a custom role: Staff KPI access / posting announcements. */
  kpiAccess?: boolean;
  announceAccess?: boolean;
}
