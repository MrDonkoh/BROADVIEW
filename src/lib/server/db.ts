import fs from "fs";
import path from "path";
import { deleteFromLocalVault } from "./storage/local-vault";
import { DEFAULT_LOAN_PRODUCTS } from "../shared/loan-products";
import type {
  AuditActionType,
  AuditLogRecord,
  AuthorizerSlot,
  AuthorizationDecisionType,
  AuthorizationRecord,
  CategoryRetentionPolicyRule,
  DocumentAuthorizationStatus,
  DocumentCaseSummary,
  DocumentCategory,
  DocumentRecord,
  DocumentRetentionHold,
  OfficeRecord,
  OfficeStatus,
  RetentionHoldType,
  RetentionStartTrigger,
  RoleId,
  SessionUser,
  StorageBackendType,
  StorageVaultConfigRecord,
  SystemSettingsRecord,
  UserRecord,
} from "../../types/database";
import { getCustomRole, roleRenames } from "./custom-roles.ts";
import {
  buildAppliedRetentionPolicySnapshot,
  buildDefaultCategoryRetentionPolicies,
  canAccessOfficeRecord,
  canUploadOfficeDocuments,
  canViewStaffRoster,
  checkDocumentDeletionRetentionGate,
  getVaultFolderGroupForCategory,
  hasCrossOfficeAccess,
  ROLE_DEFINITIONS,
  isPendingReviewStatus,
  isValidDocumentCategory,
  isValidRoleId,
  isValidUsername,
  normalizeUsername,
  usernameToInternalAuthEmail,
  validateDocumentStateConsistency,
} from "./rbac.ts";
import {
  generateTemporaryPassword,
  hashPasswordScrypt,
  verifyPasswordScrypt,
} from "./crypto-auth.ts";
import {
  buildInitialDemoDatabase,
  type GrimsDatabaseState,
  INITIAL_DEMO_AUTH_CREDENTIALS,
} from "./seed-data.ts";
import {
  type AntivirusScannerAdapter,
  ClamAvInstreamAdapter,
  evaluateDocumentSecurityAndQuarantine,
  inspectAndValidateDocumentBuffer,
  sanitizeAndValidateFilename,
  SUPPORTED_FORMAT_REGISTRY,
} from "./document-security/index.ts";

const DATA_DIR = path.join(process.cwd(), ".data");
const DB_FILE_PATH = path.join(DATA_DIR, "grims-store.json");
const AUTH_VAULT_PATH = path.join(DATA_DIR, "grims-auth-vault.json");

interface LocalAuthVault {
  passwordHashesByUid: Record<string, string>;
  updatedAt: string;
}

let memoryDbCache: GrimsDatabaseState | null = null;
let memoryVaultCache: LocalAuthVault | null = null;

function ensureDataDirectory(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

export function loadDatabaseState(): GrimsDatabaseState {
  if (memoryDbCache) {
    return memoryDbCache;
  }
  ensureDataDirectory();
  if (fs.existsSync(DB_FILE_PATH)) {
    try {
      const raw = fs.readFileSync(DB_FILE_PATH, "utf8");
      memoryDbCache = JSON.parse(raw) as GrimsDatabaseState;
      return memoryDbCache;
    } catch {
      // Fall through to rebuild
    }
  }
  const initial = buildInitialDemoDatabase();
  memoryDbCache = initial;
  fs.writeFileSync(DB_FILE_PATH, JSON.stringify(initial, null, 2), "utf8");
  return initial;
}

export function saveDatabaseState(state: GrimsDatabaseState): void {
  ensureDataDirectory();
  memoryDbCache = state;
  fs.writeFileSync(DB_FILE_PATH, JSON.stringify(state, null, 2), "utf8");
}

function loadAuthVault(): LocalAuthVault {
  if (memoryVaultCache) {
    return memoryVaultCache;
  }
  ensureDataDirectory();
  if (fs.existsSync(AUTH_VAULT_PATH)) {
    try {
      const raw = fs.readFileSync(AUTH_VAULT_PATH, "utf8");
      memoryVaultCache = JSON.parse(raw) as LocalAuthVault;
      return memoryVaultCache;
    } catch {
      // Rebuild below
    }
  }
  const passwordHashesByUid: Record<string, string> = {};
  for (const [uid, plainPassword] of Object.entries(INITIAL_DEMO_AUTH_CREDENTIALS)) {
    passwordHashesByUid[uid] = hashPasswordScrypt(plainPassword);
  }
  const initialVault: LocalAuthVault = {
    passwordHashesByUid,
    updatedAt: new Date().toISOString(),
  };
  memoryVaultCache = initialVault;
  fs.writeFileSync(AUTH_VAULT_PATH, JSON.stringify(initialVault, null, 2), "utf8");
  return initialVault;
}

function saveAuthVault(vault: LocalAuthVault): void {
  ensureDataDirectory();
  vault.updatedAt = new Date().toISOString();
  memoryVaultCache = vault;
  fs.writeFileSync(AUTH_VAULT_PATH, JSON.stringify(vault, null, 2), "utf8");
}

/**
 * Resets the database & auth vault back to initial seeded demo state (useful for automated tests).
 */
export function resetDatabaseToInitialSeed(): void {
  memoryDbCache = null;
  memoryVaultCache = null;
  if (fs.existsSync(DB_FILE_PATH)) fs.unlinkSync(DB_FILE_PATH);
  if (fs.existsSync(AUTH_VAULT_PATH)) fs.unlinkSync(AUTH_VAULT_PATH);
  loadDatabaseState();
  loadAuthVault();
}

export function toSessionUser(user: UserRecord): SessionUser {
  const custom = getCustomRole(user.customRoleId);
  return {
    customRoleId: custom ? custom.id : null,
    roleLabel: custom ? custom.name : roleRenames()[user.role] || ROLE_DEFINITIONS[user.role]?.roleName || user.role,
    allowedModules: custom ? custom.modules : null,
    kpiAccess: !!custom && custom.modules.includes("STAFF_KPI"),
    announceAccess: !!custom && custom.announce,
    uid: user.uid,
    username: user.username,
    fullName: user.fullName,
    employeeId: user.employeeId,
    officeId: user.officeId,
    officeName: user.officeName,
    position: user.position,
    role: user.role,
    status: user.status,
    isRegionalAuthorizer: user.isRegionalAuthorizer,
    authorizerSlot: user.authorizerSlot ?? null,
    authorizerTitle: user.authorizerTitle ?? null,
    mustChangePassword: user.mustChangePassword,
  };
}

/**
 * Appends an immutable audit log entry to the `auditLogs` collection.
 */
export async function appendAuditLog(params: {
  userId: string;
  staffId: string;
  userName: string;
  userRole: RoleId | "UNAUTHENTICATED";
  officeId: string;
  officeName: string;
  action: AuditActionType;
  recordReference: string;
  summary: string;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
  ipAddress?: string;
  userAgent?: string;
}): Promise<AuditLogRecord> {
  const db = loadDatabaseState();
  const entry: AuditLogRecord = {
    id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    userId: params.userId,
    staffId: params.staffId,
    userName: params.userName,
    userRole: params.userRole,
    officeId: params.officeId,
    officeName: params.officeName,
    action: params.action,
    recordReference: params.recordReference,
    timestamp: new Date().toISOString(),
    metadata: {
      summary: params.summary,
      before: params.before ?? null,
      after: params.after ?? null,
      ipAddress: params.ipAddress || "127.0.0.1",
      userAgent: params.userAgent || "GRIMS-Enterprise-Client",
    },
  };

  db.auditLogs.unshift(entry);
  saveDatabaseState(db);

  return entry;
}

/**
 * The one person allowed to clear audit logs. Everyone else — every other System
 * Administrator included — is refused. Set GRIMS_LOG_CLEAR_USERNAME to move the
 * authority to another account (use the username, e.g. "emmanuel.donkoh").
 */
export const LOG_CLEAR_USERNAME = (process.env.GRIMS_LOG_CLEAR_USERNAME || "emmanuel.donkoh").trim().toLowerCase();

export function canClearAuditLogs(user: Pick<SessionUser, "username" | "status">): boolean {
  return user.status === "ACTIVE" && (user.username || "").trim().toLowerCase() === LOG_CLEAR_USERNAME;
}

/**
 * Clears audit log entries. Only the authorised person (see canClearAuditLogs) may do
 * this. A single "logs cleared" entry is written afterwards and survives, so there is
 * always a record of who cleared the logs, when, and how many were removed. With
 * `before` set, only entries strictly older than that ISO date are removed.
 */
export async function clearAuditLogs(
  actor: SessionUser,
  opts: { before?: string | null; reason?: string } = {}
): Promise<{ ok: true; removed: number; kept: number } | { ok: false; status: number; message: string }> {
  if (!canClearAuditLogs(actor)) {
    await appendAuditLog({
      userId: actor.uid,
      staffId: actor.employeeId,
      userName: actor.fullName,
      userRole: actor.role,
      officeId: actor.officeId,
      officeName: actor.officeName,
      action: "UNAUTHORIZED_ACCESS_ATTEMPT",
      recordReference: "auditLogs/clear",
      summary: `Blocked attempt to clear audit logs by ${actor.fullName} (${actor.role}). Only the authorised log custodian may clear logs.`,
    });
    return { ok: false, status: 403, message: "Only the authorised log custodian can clear audit logs." };
  }

  const db = loadDatabaseState();
  const before = opts.before ? new Date(opts.before) : null;
  if (opts.before && Number.isNaN(before!.getTime())) {
    return { ok: false, status: 400, message: "The cut-off date could not be read." };
  }
  const total = db.auditLogs.length;
  const kept = before
    ? db.auditLogs.filter((l) => new Date(l.timestamp).getTime() >= before!.getTime())
    : [];
  const removed = total - kept.length;
  db.auditLogs = kept;
  saveDatabaseState(db);

  // This record is written after the clear, so it is never itself removed.
  await appendAuditLog({
    userId: actor.uid,
    staffId: actor.employeeId,
    userName: actor.fullName,
    userRole: actor.role,
    officeId: actor.officeId,
    officeName: actor.officeName,
    action: "AUDIT_LOGS_CLEARED",
    recordReference: "auditLogs/clear",
    summary: `${actor.fullName} cleared ${removed} audit log ${removed === 1 ? "entry" : "entries"}${before ? ` older than ${opts.before!.slice(0, 10)}` : " (all)"}. ${kept.length} kept.${opts.reason ? ` Reason: ${opts.reason}` : ""}`,
  });

  return { ok: true, removed, kept: kept.length };
}

/**
 * Looks up a live UserRecord by UID.
 */
export function getUserRecordByUid(uid: string): UserRecord | null {
  const db = loadDatabaseState();
  return db.users.find((u) => u.uid === uid) || null;
}

/** How many staff accounts hold a given custom role. */
export function countStaffOnCustomRole(customRoleId: string): number {
  return loadDatabaseState().users.filter((u) => u.customRoleId === customRoleId).length;
}

/**
 * Looks up a live UserRecord by corporate username.
 */
export function getUserRecordByUsername(username: string): UserRecord | null {
  const normalized = normalizeUsername(username);
  const db = loadDatabaseState();
  return db.users.find((u) => u.username === normalized) || null;
}

/**
 * Authenticates a corporate username and password.
 * Enforces account suspension blocking and records all login outcomes in `auditLogs`.
 */
export async function authenticateCorporateUser(params: {
  username: string;
  password: string;
  ipAddress?: string;
  userAgent?: string;
}): Promise<
  | { ok: true; user: SessionUser }
  | {
      ok: false;
      code: "INVALID_CREDENTIALS" | "ACCOUNT_SUSPENDED" | "OFFICE_INACTIVE";
      message: string;
    }
> {
  const normalizedUsername = normalizeUsername(params.username);
  const user = getUserRecordByUsername(normalizedUsername);

  if (!user) {
    await appendAuditLog({
      userId: "UNAUTHENTICATED",
      staffId: "UNKNOWN",
      userName: normalizedUsername || "unknown",
      userRole: "UNAUTHENTICATED",
      officeId: "REG-HQ",
      officeName: "Head Office",
      action: "LOGIN_FAILED",
      recordReference: `auth/username:${normalizedUsername}`,
      summary: `Failed sign-in attempt for non-existent corporate username '${normalizedUsername}'.`,
      ipAddress: params.ipAddress,
      userAgent: params.userAgent,
    });
    return {
      ok: false,
      code: "INVALID_CREDENTIALS",
      message: "Invalid corporate username or password.",
    };
  }

  const vault = loadAuthVault();
  const storedHash = vault.passwordHashesByUid[user.uid];
  const passwordValid = storedHash
    ? verifyPasswordScrypt(params.password, storedHash)
    : false;

  if (!passwordValid) {
    await appendAuditLog({
      userId: user.uid,
      staffId: user.employeeId,
      userName: user.fullName,
      userRole: user.role,
      officeId: user.officeId,
      officeName: user.officeName,
      action: "LOGIN_FAILED",
      recordReference: `users/${user.uid}`,
      summary: `Failed sign-in attempt (invalid password) for '${user.username}' (${user.employeeId}).`,
      ipAddress: params.ipAddress,
      userAgent: params.userAgent,
    });
    return {
      ok: false,
      code: "INVALID_CREDENTIALS",
      message: "Invalid corporate username or password.",
    };
  }

  if (user.status !== "ACTIVE") {
    await appendAuditLog({
      userId: user.uid,
      staffId: user.employeeId,
      userName: user.fullName,
      userRole: user.role,
      officeId: user.officeId,
      officeName: user.officeName,
      action: "LOGIN_BLOCKED_SUSPENDED",
      recordReference: `users/${user.uid}`,
      summary: `Blocked sign-in attempt for suspended/locked account '${user.username}' (${user.employeeId}).`,
      before: { status: user.status },
      after: { accessBlocked: true },
      ipAddress: params.ipAddress,
      userAgent: params.userAgent,
    });
    return {
      ok: false,
      code: "ACCOUNT_SUSPENDED",
      message:
        "Your GRIMS corporate account is currently suspended. Please contact the Regional System Administrator.",
    };
  }

  const db = loadDatabaseState();
  const assignedOffice = db.offices.find((o) => o.id === user.officeId);
  if (
    assignedOffice &&
    assignedOffice.officeStatus === "INACTIVE" &&
    user.role !== "SYSTEM_ADMIN"
  ) {
    await appendAuditLog({
      userId: user.uid,
      staffId: user.employeeId,
      userName: user.fullName,
      userRole: user.role,
      officeId: user.officeId,
      officeName: user.officeName,
      action: "LOGIN_BLOCKED_SUSPENDED",
      recordReference: `offices/${user.officeId}`,
      summary: `Blocked sign-in because assigned office '${assignedOffice.officeName}' is INACTIVE.`,
      ipAddress: params.ipAddress,
      userAgent: params.userAgent,
    });
    return {
      ok: false,
      code: "OFFICE_INACTIVE",
      message: `Access restricted: Assigned office (${assignedOffice.officeName}) is currently inactive.`,
    };
  }

  const now = new Date().toISOString();
  user.lastLoginAt = now;
  user.updatedAt = now;
  saveDatabaseState(db);

  await appendAuditLog({
    userId: user.uid,
    staffId: user.employeeId,
    userName: user.fullName,
    userRole: user.role,
    officeId: user.officeId,
    officeName: user.officeName,
    action: "LOGIN_SUCCESS",
    recordReference: `users/${user.uid}`,
    summary: `Successful corporate sign-in by ${user.fullName} (${user.employeeId}, ${user.role}) for ${user.officeName}.`,
    after: {
      mustChangePassword: user.mustChangePassword,
      lastLoginAt: now,
    },
    ipAddress: params.ipAddress,
    userAgent: params.userAgent,
  });

  return {
    ok: true,
    user: toSessionUser(user),
  };
}

/**
 * Changes the authenticated user's password and clears `mustChangePassword`.
 */
export async function changeUserPassword(params: {
  uid: string;
  currentPassword: string;
  newPassword: string;
}): Promise<{ ok: true; user: SessionUser } | { ok: false; message: string }> {
  const db = loadDatabaseState();
  const user = db.users.find((u) => u.uid === params.uid);
  if (!user || user.status !== "ACTIVE") {
    return { ok: false, message: "Active staff account not found." };
  }

  const vault = loadAuthVault();
  const storedHash = vault.passwordHashesByUid[user.uid];
  if (!storedHash || !verifyPasswordScrypt(params.currentPassword, storedHash)) {
    return { ok: false, message: "Current password verification failed." };
  }

  if (params.newPassword.length < 8) {
    return {
      ok: false,
      message: "New password must be at least 8 characters long.",
    };
  }
  if (params.newPassword === params.currentPassword) {
    return {
      ok: false,
      message: "New password must differ from your temporary or current password.",
    };
  }
  if (
    !/[A-Z]/.test(params.newPassword) ||
    !/[a-z]/.test(params.newPassword) ||
    !/[0-9]/.test(params.newPassword)
  ) {
    return {
      ok: false,
      message:
        "New password must include uppercase, lowercase, and numeric characters.",
    };
  }

  vault.passwordHashesByUid[user.uid] = hashPasswordScrypt(params.newPassword);
  saveAuthVault(vault);

  const prevMustChange = user.mustChangePassword;
  const now = new Date().toISOString();
  user.mustChangePassword = false;
  user.passwordChangedAt = now;
  user.updatedAt = now;
  saveDatabaseState(db);

  await appendAuditLog({
    userId: user.uid,
    staffId: user.employeeId,
    userName: user.fullName,
    userRole: user.role,
    officeId: user.officeId,
    officeName: user.officeName,
    action: "PASSWORD_CHANGED",
    recordReference: `users/${user.uid}`,
    summary: `Password changed by ${user.fullName} (${user.employeeId}). Mandatory rotation cleared.`,
    before: { mustChangePassword: prevMustChange },
    after: { mustChangePassword: false, passwordChangedAt: now },
  });

  return { ok: true, user: toSessionUser(user) };
}

/**
 * Records an administrator-controlled account recovery request from the login page.
 */
export async function submitAccountRecoveryRequest(params: {
  username: string;
  employeeId: string;
  reason: string;
}): Promise<{ ok: boolean; message: string }> {
  const user = getUserRecordByUsername(params.username);
  const normalizedEmpId = params.employeeId.trim().toUpperCase();

  if (!user || user.employeeId.toUpperCase() !== normalizedEmpId) {
    await appendAuditLog({
      userId: "UNAUTHENTICATED",
      staffId: normalizedEmpId || "UNKNOWN",
      userName: normalizeUsername(params.username) || "unknown",
      userRole: "UNAUTHENTICATED",
      officeId: "REG-HQ",
      officeName: "Head Office",
      action: "ACCOUNT_RECOVERY_REQUESTED",
      recordReference: `recovery/unmatched:${ normalizeUsername(params.username) }`,
      summary: `Unmatched account recovery request submitted for username '${normalizeUsername(params.username)}' / Employee ID '${normalizedEmpId}'.`,
    });
    return {
      ok: true,
      message:
        "Your recovery request has been logged for verification by the Regional System Administrator.",
    };
  }

  const db = loadDatabaseState();
  db.notifications.unshift({
    id: `notif-rec-${Date.now()}`,
    officeId: "REG-HQ",
    recipientUserId: "usr-sysadmin-001",
    title: `Account Recovery Request: ${user.fullName} (${user.employeeId})`,
    message: `Staff member ${user.fullName} (${user.username}, ${user.officeName}) requested an administrator-controlled password reset. Reason: ${params.reason.slice(0, 240)}`,
    category: "SECURITY",
    relatedRecordRef: `users/${user.uid}`,
    isRead: false,
    createdAt: new Date().toISOString(),
    isDemoData: true,
  });
  saveDatabaseState(db);

  await appendAuditLog({
    userId: user.uid,
    staffId: user.employeeId,
    userName: user.fullName,
    userRole: user.role,
    officeId: user.officeId,
    officeName: user.officeName,
    action: "ACCOUNT_RECOVERY_REQUESTED",
    recordReference: `users/${user.uid}`,
    summary: `Account recovery request submitted for ${user.fullName} (${user.employeeId}) and routed to System Administrator.`,
    after: { reason: params.reason.slice(0, 240) },
  });

  return {
    ok: true,
    message:
      "Your recovery request has been routed to the Regional System Administrator and recorded in the security audit trail.",
  };
}

/**
 * Creates a new staff account (System Administrator only).
 * Generates a secure temporary password and requires password change on first login.
 */
export async function createStaffAccountByAdmin(
  actor: SessionUser,
  input: {
    username: string;
    fullName: string;
    employeeId: string;
    officeId: string;
    position: string;
    role: RoleId;
    customRoleId?: string | null;
    authorizerSlot?: AuthorizerSlot | null;
  }
): Promise<
  | { ok: true; user: UserRecord; temporaryPassword: string }
  | { ok: false; status: number; message: string }
> {
  if (actor.role !== "SYSTEM_ADMIN" || actor.status !== "ACTIVE") {
    await appendAuditLog({
      userId: actor.uid,
      staffId: actor.employeeId,
      userName: actor.fullName,
      userRole: actor.role,
      officeId: actor.officeId,
      officeName: actor.officeName,
      action: "UNAUTHORIZED_ACCESS_ATTEMPT",
      recordReference: "users/create",
      summary: `Unauthorized attempt by ${actor.fullName} (${actor.role}) to create a staff account.`,
    });
    return {
      ok: false,
      status: 403,
      message: "Forbidden: Only an authorized System Administrator can create staff accounts.",
    };
  }

  const normalizedUsername = normalizeUsername(input.username);
  if (!isValidUsername(normalizedUsername)) {
    return {
      ok: false,
      status: 400,
      message:
        "Username must be 3–40 characters using lowercase letters, numbers, dots, hyphens, or underscores.",
    };
  }

  const fullName = input.fullName.trim();
  const employeeId = input.employeeId.trim().toUpperCase();
  const position = input.position.trim();

  if (!fullName || !employeeId || !position || !input.officeId) {
    return {
      ok: false,
      status: 400,
      message: "Full name, Employee ID, Office assignment, and Position are required.",
    };
  }

  if (!isValidRoleId(input.role)) {
    return {
      ok: false,
      status: 400,
      message: `Invalid system role '${String(input.role)}'.`,
    };
  }

  const db = loadDatabaseState();
  if (db.users.some((u) => u.username === normalizedUsername)) {
    return {
      ok: false,
      status: 409,
      message: `Corporate username '${normalizedUsername}' is already assigned.`,
    };
  }
  if (db.users.some((u) => u.employeeId.toUpperCase() === employeeId)) {
    return {
      ok: false,
      status: 409,
      message: `Employee ID '${employeeId}' is already assigned to another staff member.`,
    };
  }

  const office = db.offices.find((o) => o.id === input.officeId);
  if (!office) {
    return {
      ok: false,
      status: 404,
      message: `Assigned office '${input.officeId}' does not exist.`,
    };
  }

  const isRegionalAuthorizer = input.role === "REGIONAL_AUTHORIZER";
  const authorizerSlot: AuthorizerSlot | null = isRegionalAuthorizer
    ? input.authorizerSlot || 1
    : null;

  const temporaryPassword = generateTemporaryPassword();
  const uid = `usr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const internalAuthEmail = usernameToInternalAuthEmail(normalizedUsername);
  const now = new Date().toISOString();

  const newUser: UserRecord = {
    id: uid,
    uid,
    username: normalizedUsername,
    internalAuthEmail,
    fullName,
    employeeId,
    officeId: office.id,
    officeName: office.officeName,
    position,
    role: input.role,
    customRoleId: input.customRoleId || null,
    status: "ACTIVE",
    isRegionalAuthorizer,
    authorizerSlot,
    authorizerTitle: isRegionalAuthorizer
      ? `Regional Authorizer ${authorizerSlot} — ${position}`
      : null,
    mustChangePassword: true,
    passwordChangedAt: null,
    lastLoginAt: null,
    createdAt: now,
    updatedAt: now,
    createdBy: actor.uid,
    isDemoData: false,
  };

  // Store salted scrypt hash in auth vault (never in Firestore user record)
  const vault = loadAuthVault();
  vault.passwordHashesByUid[uid] = hashPasswordScrypt(temporaryPassword);
  saveAuthVault(vault);

  db.users.unshift(newUser);
  if (!office.staffMembers.includes(uid)) {
    office.staffMembers.push(uid);
    office.staffCount = office.staffMembers.length;
    office.updatedAt = now;
  }
  saveDatabaseState(db);

  await appendAuditLog({
    userId: actor.uid,
    staffId: actor.employeeId,
    userName: actor.fullName,
    userRole: actor.role,
    officeId: actor.officeId,
    officeName: actor.officeName,
    action: "STAFF_ACCOUNT_CREATED",
    recordReference: `users/${uid}`,
    summary: `System Administrator created staff account '${normalizedUsername}' (${employeeId} — ${fullName}) assigned to ${office.officeName} with role ${input.role}.`,
    before: null,
    after: {
      uid,
      username: normalizedUsername,
      employeeId,
      officeId: office.id,
      role: input.role,
      mustChangePassword: true,
    },
  });

  return { ok: true, user: newUser, temporaryPassword };
}

/**
 * Permanently deletes a staff account. SYSTEM_ADMIN only.
 * - Unused accounts: deleted after a reason is given.
 * - Accounts with history (signed in, uploaded/approved documents, audit actions):
 *   also deletable, but the administrator must re-type the account's Employee ID to
 *   confirm. Their past documents and audit entries are NOT removed — those records
 *   keep the person's name, so history stays readable. Login is revoked immediately.
 * - You cannot delete yourself or the last active System Administrator.
 */
export async function deleteStaffAccountByAdmin(
  actor: SessionUser,
  targetUid: string,
  reason: string,
  confirmEmployeeId?: string
): Promise<
  | { ok: true; deleted: { uid: string; fullName: string; employeeId: string; hadHistory: boolean } }
  | {
      ok: false;
      status: number;
      message: string;
      requiresConfirmation?: boolean;
      usage?: string[];
    }
> {
  if (actor.role !== "SYSTEM_ADMIN" || actor.status !== "ACTIVE") {
    await appendAuditLog({
      userId: actor.uid,
      staffId: actor.employeeId,
      userName: actor.fullName,
      userRole: actor.role,
      officeId: actor.officeId,
      officeName: actor.officeName,
      action: "UNAUTHORIZED_ACCESS_ATTEMPT",
      recordReference: `users/${targetUid}`,
      summary: `Unauthorized attempt by ${actor.fullName} (${actor.role}) to delete staff account ${targetUid}.`,
    });
    return {
      ok: false,
      status: 403,
      message: "Forbidden: Only the System Administrator can delete staff accounts.",
    };
  }

  const trimmedReason = (reason || "").trim();
  if (trimmedReason.length < 5) {
    return {
      ok: false,
      status: 400,
      message: "Please give a reason for deleting this account (at least 5 characters).",
    };
  }

  if (actor.uid === targetUid) {
    return { ok: false, status: 400, message: "You cannot delete your own account." };
  }

  const db = loadDatabaseState();
  const target = db.users.find((u) => u.uid === targetUid);
  if (!target) {
    return { ok: false, status: 404, message: "Staff account not found." };
  }

  if (target.role === "SYSTEM_ADMIN" && target.status === "ACTIVE") {
    const otherActiveAdmins = db.users.filter(
      (u) => u.uid !== targetUid && u.role === "SYSTEM_ADMIN" && u.status === "ACTIVE"
    ).length;
    if (otherActiveAdmins === 0) {
      return {
        ok: false,
        status: 409,
        message: "This is the last active System Administrator and cannot be deleted.",
      };
    }
  }

  // Has the account ever been used?
  const usageReasons: string[] = [];
  if (target.lastLoginAt) usageReasons.push("has signed in before");
  if (db.auditLogs.some((l) => l.userId === targetUid)) {
    usageReasons.push("has actions recorded in the audit log");
  }
  const needle = `"${targetUid}"`;
  const skip = new Set(["users", "auditLogs", "offices"]);
  for (const [key, coll] of Object.entries(db as unknown as Record<string, unknown>)) {
    if (skip.has(key) || !Array.isArray(coll)) continue;
    if (coll.some((rec) => JSON.stringify(rec).includes(needle))) {
      const labels: Record<string, string> = {
        documents: "appears on documents (uploaded, approved or edited)",
        authorizations: "has made authorization decisions",
        clients: "is linked to client records",
        loans: "is linked to loan records",
        collections: "is linked to collection records",
        receipts: "is linked to receipts",
        fieldVisits: "is linked to field visits",
        announcements: "has posted announcements",
        notifications: "has notifications",
        systemSettings: "is referenced in system settings",
      };
      usageReasons.push(labels[key] || `is referenced in ${key}`);
    }
  }
  const hadHistory = usageReasons.length > 0;
  if (
    hadHistory &&
    (confirmEmployeeId || "").trim().toUpperCase() !== target.employeeId.toUpperCase()
  ) {
    return {
      ok: false,
      status: 409,
      requiresConfirmation: true,
      usage: usageReasons,
      message: `${target.fullName}'s account ${usageReasons.join(
        ", "
      )}. Deleting it removes the account and all access, but their past documents and audit entries stay on record under their name. Type the Employee ID ${target.employeeId} to confirm.`,
    };
  }

  const now = new Date().toISOString();
  const snapshot = {
    uid: target.uid,
    username: target.username,
    fullName: target.fullName,
    employeeId: target.employeeId,
    officeId: target.officeId,
    officeName: target.officeName,
    position: target.position,
    role: target.role,
    status: target.status,
  };

  db.users = db.users.filter((u) => u.uid !== targetUid);
  for (const office of db.offices) {
    if (office.staffMembers?.includes(targetUid)) {
      office.staffMembers = office.staffMembers.filter((id) => id !== targetUid);
      office.staffCount = office.staffMembers.length;
      office.updatedAt = now;
    }
    if (office.officeAdministratorId === targetUid) {
      office.officeAdministratorId = null;
      office.officeAdministratorName = "To be assigned";
    }
  }
  saveDatabaseState(db);

  const vault = loadAuthVault();
  if (vault.passwordHashesByUid[targetUid]) {
    delete vault.passwordHashesByUid[targetUid];
    saveAuthVault(vault);
  }

  await appendAuditLog({
    userId: actor.uid,
    staffId: actor.employeeId,
    userName: actor.fullName,
    userRole: actor.role,
    officeId: actor.officeId,
    officeName: actor.officeName,
    action: "STAFF_ACCOUNT_DELETED",
    recordReference: `users/${targetUid}`,
    summary: `System Administrator permanently deleted ${
      hadHistory ? "" : "unused "
    }staff account '${snapshot.username}' (${snapshot.employeeId} — ${snapshot.fullName}, ${snapshot.officeName}). Reason: ${trimmedReason}`,
    before: { ...snapshot, accountHistory: usageReasons },
    after: null,
  });

  return {
    ok: true,
    deleted: {
      uid: snapshot.uid,
      fullName: snapshot.fullName,
      employeeId: snapshot.employeeId,
      hadHistory,
    },
  };
}

/**
 * Updates a staff account's status (ACTIVE / SUSPENDED), role, or office assignment.
 * Restricted strictly to SYSTEM_ADMIN. Users cannot elevate their own permissions or change their own office.
 */
export async function updateStaffAccountByAdmin(
  actor: SessionUser,
  targetUid: string,
  updates: {
    status?: "ACTIVE" | "SUSPENDED";
    role?: RoleId;
    customRoleId?: string | null;
    officeId?: string;
    position?: string;
    authorizerSlot?: AuthorizerSlot | null;
  }
): Promise<
  | { ok: true; user: UserRecord }
  | { ok: false; status: number; message: string }
> {
  if (actor.role !== "SYSTEM_ADMIN" || actor.status !== "ACTIVE") {
    await appendAuditLog({
      userId: actor.uid,
      staffId: actor.employeeId,
      userName: actor.fullName,
      userRole: actor.role,
      officeId: actor.officeId,
      officeName: actor.officeName,
      action: "UNAUTHORIZED_ACCESS_ATTEMPT",
      recordReference: `users/${targetUid}`,
      summary: `Unauthorized attempt by ${actor.fullName} (${actor.role}) to modify staff account ${targetUid}.`,
    });
    return {
      ok: false,
      status: 403,
      message: "Forbidden: Only the System Administrator can modify staff accounts or permissions.",
    };
  }

  const db = loadDatabaseState();
  const target = db.users.find((u) => u.uid === targetUid);
  if (!target) {
    return { ok: false, status: 404, message: "Target staff account not found." };
  }

  if (actor.uid === targetUid && updates.status === "SUSPENDED") {
    return {
      ok: false,
      status: 400,
      message: "System Administrator cannot suspend their own active session account.",
    };
  }

  const beforeSnapshot = {
    status: target.status,
    role: target.role,
    officeId: target.officeId,
    officeName: target.officeName,
    position: target.position,
    isRegionalAuthorizer: target.isRegionalAuthorizer,
    authorizerSlot: target.authorizerSlot,
  };

  let auditAction: AuditActionType = "PERMISSION_CHANGED";
  const now = new Date().toISOString();

  if (updates.status && updates.status !== target.status) {
    target.status = updates.status;
    auditAction =
      updates.status === "SUSPENDED"
        ? "STAFF_ACCOUNT_SUSPENDED"
        : "STAFF_ACCOUNT_ACTIVATED";
  }

  if (updates.officeId && updates.officeId !== target.officeId) {
    const newOffice = db.offices.find((o) => o.id === updates.officeId);
    if (!newOffice) {
      return { ok: false, status: 404, message: "Target office not found." };
    }
    const oldOffice = db.offices.find((o) => o.id === target.officeId);
    if (oldOffice) {
      oldOffice.staffMembers = oldOffice.staffMembers.filter(
        (id) => id !== target.uid
      );
      oldOffice.staffCount = oldOffice.staffMembers.length;
    }
    if (!newOffice.staffMembers.includes(target.uid)) {
      newOffice.staffMembers.push(target.uid);
      newOffice.staffCount = newOffice.staffMembers.length;
    }
    target.officeId = newOffice.id;
    target.officeName = newOffice.officeName;
  }

  if (updates.role !== undefined && !isValidRoleId(updates.role)) {
    return {
      ok: false,
      status: 400,
      message: `Invalid system role '${String(updates.role)}'.`,
    };
  }

  if (updates.role && updates.customRoleId !== undefined) {
    target.customRoleId = updates.customRoleId || null;
  }
  if (updates.role && updates.role !== target.role) {
    target.role = updates.role;
    target.isRegionalAuthorizer = updates.role === "REGIONAL_AUTHORIZER";
    target.authorizerSlot =
      updates.role === "REGIONAL_AUTHORIZER"
        ? updates.authorizerSlot || target.authorizerSlot || 1
        : null;
  } else if (
    target.role === "REGIONAL_AUTHORIZER" &&
    updates.authorizerSlot !== undefined
  ) {
    target.authorizerSlot = updates.authorizerSlot;
  }

  if (updates.position) {
    target.position = updates.position.trim();
  }

  target.updatedAt = now;
  saveDatabaseState(db);

  const afterSnapshot = {
    status: target.status,
    role: target.role,
    customRoleId: target.customRoleId || null,
    officeId: target.officeId,
    officeName: target.officeName,
    position: target.position,
    isRegionalAuthorizer: target.isRegionalAuthorizer,
    authorizerSlot: target.authorizerSlot,
  };

  await appendAuditLog({
    userId: actor.uid,
    staffId: actor.employeeId,
    userName: actor.fullName,
    userRole: actor.role,
    officeId: actor.officeId,
    officeName: actor.officeName,
    action: auditAction,
    recordReference: `users/${target.uid}`,
    summary: `Updated account ${target.username} (${target.employeeId}): ${auditAction}.`,
    before: beforeSnapshot,
    after: afterSnapshot,
  });

  return { ok: true, user: target };
}

/**
 * Resets a staff member's password to a newly generated temporary password
 * and forces password rotation on next login (System Administrator only).
 */
export async function resetStaffPasswordByAdmin(
  actor: SessionUser,
  targetUid: string
): Promise<
  | { ok: true; user: UserRecord; temporaryPassword: string }
  | { ok: false; status: number; message: string }
> {
  if (actor.role !== "SYSTEM_ADMIN" || actor.status !== "ACTIVE") {
    await appendAuditLog({
      userId: actor.uid,
      staffId: actor.employeeId,
      userName: actor.fullName,
      userRole: actor.role,
      officeId: actor.officeId,
      officeName: actor.officeName,
      action: "UNAUTHORIZED_ACCESS_ATTEMPT",
      recordReference: `users/${targetUid}`,
      summary: `Blocked unauthorized attempt by ${actor.fullName} (${actor.role}, ${actor.officeName}) to reset password for account ${targetUid}.`,
    });
    return {
      ok: false,
      status: 403,
      message: "Forbidden: Only the System Administrator can reset staff passwords.",
    };
  }

  const db = loadDatabaseState();
  const target = db.users.find((u) => u.uid === targetUid);
  if (!target) {
    return { ok: false, status: 404, message: "Target staff account not found." };
  }

  const temporaryPassword = generateTemporaryPassword();
  const vault = loadAuthVault();
  vault.passwordHashesByUid[target.uid] = hashPasswordScrypt(temporaryPassword);
  saveAuthVault(vault);

  const now = new Date().toISOString();
  target.mustChangePassword = true;
  target.updatedAt = now;
  saveDatabaseState(db);

  await appendAuditLog({
    userId: actor.uid,
    staffId: actor.employeeId,
    userName: actor.fullName,
    userRole: actor.role,
    officeId: actor.officeId,
    officeName: actor.officeName,
    action: "PASSWORD_RESET_BY_ADMIN",
    recordReference: `users/${target.uid}`,
    summary: `System Administrator issued temporary password reset for ${target.fullName} (${target.employeeId}). Forced change on next login enabled.`,
    before: { mustChangePassword: false },
    after: { mustChangePassword: true, resetAt: now },
  });

  return { ok: true, user: target, temporaryPassword };
}

/**
 * Creates or updates an Office in the organizational hierarchy (System Administrator only).
 */
export async function createOrUpdateOfficeByAdmin(
  actor: SessionUser,
  input: {
    id?: string;
    officeName: string;
    officeCode: string;
    location: string;
    officeAdministratorId?: string | null;
    officeStatus?: OfficeStatus;
    contactPhone?: string;
  }
): Promise<
  | { ok: true; office: OfficeRecord; created: boolean }
  | { ok: false; status: number; message: string }
> {
  if (actor.role !== "SYSTEM_ADMIN" || actor.status !== "ACTIVE") {
    await appendAuditLog({
      userId: actor.uid,
      staffId: actor.employeeId,
      userName: actor.fullName,
      userRole: actor.role,
      officeId: actor.officeId,
      officeName: actor.officeName,
      action: "UNAUTHORIZED_ACCESS_ATTEMPT",
      recordReference: input.id ? `offices/${input.id}` : "offices/create",
      summary: `Blocked unauthorized attempt by ${actor.fullName} (${actor.role}, ${actor.officeName}) to create or modify office '${input.officeName}'.`,
    });
    return {
      ok: false,
      status: 403,
      message: "Forbidden: Only the System Administrator can configure offices.",
    };
  }

  const db = loadDatabaseState();
  const now = new Date().toISOString();
  const adminUser = input.officeAdministratorId
    ? db.users.find((u) => u.uid === input.officeAdministratorId)
    : null;

  if (input.id) {
    const existing = db.offices.find((o) => o.id === input.id);
    if (!existing) {
      return { ok: false, status: 404, message: "Office not found." };
    }
    const before = {
      officeName: existing.officeName,
      officeCode: existing.officeCode,
      location: existing.location,
      officeStatus: existing.officeStatus,
      officeAdministratorName: existing.officeAdministratorName,
    };

    existing.officeName = input.officeName.trim() || existing.officeName;
    existing.officeCode = input.officeCode.trim().toUpperCase() || existing.officeCode;
    existing.location = input.location.trim() || existing.location;
    if (input.officeStatus) existing.officeStatus = input.officeStatus;
    if (input.contactPhone !== undefined) existing.contactPhone = input.contactPhone;
    if (adminUser) {
      existing.officeAdministratorId = adminUser.uid;
      existing.officeAdministratorName = adminUser.fullName;
    }
    existing.updatedAt = now;

    // Sync officeName across users assigned to this office
    for (const u of db.users) {
      if (u.officeId === existing.id) {
        u.officeName = existing.officeName;
      }
    }
    saveDatabaseState(db);

    await appendAuditLog({
      userId: actor.uid,
      staffId: actor.employeeId,
      userName: actor.fullName,
      userRole: actor.role,
      officeId: actor.officeId,
      officeName: actor.officeName,
      action: "OFFICE_UPDATED",
      recordReference: `offices/${existing.id}`,
      summary: `Updated organizational configuration for ${existing.officeName} (${existing.officeCode}).`,
      before,
      after: {
        officeName: existing.officeName,
        officeCode: existing.officeCode,
        location: existing.location,
        officeStatus: existing.officeStatus,
        officeAdministratorName: existing.officeAdministratorName,
      },
    });

    return { ok: true, office: existing, created: false };
  }

  const suffix = input.officeCode
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(-4);
  const newOfficeId = `DIST-${suffix || Date.now().toString().slice(-3)}`;

  if (db.offices.some((o) => o.id === newOfficeId || o.officeCode === input.officeCode.trim().toUpperCase())) {
    return {
      ok: false,
      status: 409,
      message: "An office with that code or identifier already exists.",
    };
  }

  const newOffice: OfficeRecord = {
    id: newOfficeId,
    officeId: newOfficeId,
    officeName: input.officeName.trim(),
    officeType: "DISTRICT",
    officeCode: input.officeCode.trim().toUpperCase(),
    location: input.location.trim(),
    parentOfficeId: "REG-HQ",
    officeAdministratorId: adminUser ? adminUser.uid : null,
    officeAdministratorName: adminUser ? adminUser.fullName : "Unassigned",
    staffMembers: adminUser ? [adminUser.uid] : [],
    staffCount: adminUser ? 1 : 0,
    officeStatus: input.officeStatus || "ACTIVE",
    contactPhone: input.contactPhone || "+233 30 200 0000",
    createdAt: now,
    updatedAt: now,
    createdBy: actor.uid,
    isDemoData: false,
  };

  db.offices.push(newOffice);
  db.officeSequences.push({
    id: `SEQ-${newOffice.id}`,
    officeId: newOffice.id,
    clientCounter: 1,
    loanCounter: 1,
    documentCounter: 1,
    receiptCounter: 1,
    updatedAt: now,
  });
  saveDatabaseState(db);

  await appendAuditLog({
    userId: actor.uid,
    staffId: actor.employeeId,
    userName: actor.fullName,
    userRole: actor.role,
    officeId: actor.officeId,
    officeName: actor.officeName,
    action: "OFFICE_CREATED",
    recordReference: `offices/${newOffice.id}`,
    summary: `Configured new District Office '${newOffice.officeName}' (${newOffice.officeCode}) under Head Office.`,
    before: null,
    after: {
      officeId: newOffice.id,
      officeName: newOffice.officeName,
      officeCode: newOffice.officeCode,
      location: newOffice.location,
    },
  });

  return { ok: true, office: newOffice, created: true };
}

/**
 * Uploads a document to the GRIMS Document Vault.
 * District employees are strictly constrained to their own `actor.officeId`.
 *
 * Phase 2B Security Pipeline Integration:
 * - Always validates and sanitizes `fileName` (path traversal, null bytes, prohibited macro/executable/script extensions, double-extension spoofing).
 * - When `fileBuffer` is supplied, executes the full Phase 2B Document Security Engine:
 *   1. File identification, declared MIME verification, and magic-byte signature validation.
 *   2. Deep structural validation (`pdf-lib`, `cfb`, `fflate` + `fast-xml-parser`, `sharp`) with resource limits, macro detection, and encryption rejection.
 *   3. Cryptographic SHA-256 integrity hashing over actual file bytes.
 *   4. ClamAV `zINSTREAM` antivirus scanning and hybrid dev/prod quarantine decision logic.
 *   5. Sets `uploadStatus` to `"UPLOADING"` (unless `storageCommitVerified` is explicitly confirmed by the storage layer in Phase 2C), ensuring `uploadStatus` cannot become `COMPLETED` merely because validation passed.
 *   6. Records immutable security audit events (`DOCUMENT_UPLOAD_INITIATED`, `SECURITY_SCAN_RESULT`, `DOCUMENT_QUARANTINED`, `DOCUMENT_UPLOAD_FAILED`, `DOCUMENT_UPLOADED`).
 */
function detectSupportedImageType(
  buf: Buffer
): { mime: string; ext: string } | null {
  if (buf.byteLength >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff)
    return { mime: "image/jpeg", ext: ".jpg" };
  if (
    buf.byteLength >= 8 &&
    buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47
  )
    return { mime: "image/png", ext: ".png" };
  if (
    buf.byteLength >= 12 &&
    buf.subarray(0, 4).toString("ascii") === "RIFF" &&
    buf.subarray(8, 12).toString("ascii") === "WEBP"
  )
    return { mime: "image/webp", ext: ".webp" };
  return null;
}

export async function uploadDocumentRecord(
  actor: SessionUser,
  input: {
    title: string;
    category: DocumentCategory;
    description: string;
    fileName: string;
    fileType?: string;
    fileSizeBytes?: number;
    officeId?: string;
    clientReference?: string | null;
    loanReference?: string | null;
    /** Loan product; decides the vault folder the file is filed under. */
    productCode?: string | null;
    fileBuffer?: Buffer;
    scannerAdapter?: AntivirusScannerAdapter | null;
    environmentPolicyOverride?:
      | "DEV_ALLOW_STRUCTURAL_PASS"
      | "PROD_QUARANTINE_UNTIL_CLEAN";
    storageCommitVerified?: boolean;
  }
): Promise<
  | { ok: true; document: DocumentRecord; quarantined?: boolean }
  | { ok: false; status: number; message: string; failureCode?: string | null }
> {
  if (actor.status !== "ACTIVE" || !canUploadOfficeDocuments(actor)) {
    await appendAuditLog({
      userId: actor.uid,
      staffId: actor.employeeId,
      userName: actor.fullName,
      userRole: actor.role,
      officeId: actor.officeId,
      officeName: actor.officeName,
      action: "UNAUTHORIZED_ACCESS_ATTEMPT",
      recordReference: `offices/${input.officeId || actor.officeId}/documents`,
      summary: `Blocked document upload attempt by ${actor.fullName} (${actor.role}, ${actor.officeName}): role does not have document upload permission.`,
    });
    return {
      ok: false,
      status: 403,
      message:
        "Forbidden: Your assigned role (Read-Only Staff) does not permit uploading or creating documents.",
    };
  }

  const targetOfficeId = input.officeId || actor.officeId;
  // District/ordinary staff CANNOT upload documents to another office!
  if (!hasCrossOfficeAccess(actor) && targetOfficeId !== actor.officeId) {
    await appendAuditLog({
      userId: actor.uid,
      staffId: actor.employeeId,
      userName: actor.fullName,
      userRole: actor.role,
      officeId: actor.officeId,
      officeName: actor.officeName,
      action: "UNAUTHORIZED_ACCESS_ATTEMPT",
      recordReference: `offices/${targetOfficeId}/documents`,
      summary: `Blocked cross-office document upload attempt by ${actor.fullName} (${actor.officeId}) targeting office ${targetOfficeId}.`,
    });
    return {
      ok: false,
      status: 403,
      message:
        "Access denied: District staff can only upload documents belonging to their assigned District Office.",
    };
  }

  if (!isValidDocumentCategory(input.category)) {
    return {
      ok: false,
      status: 400,
      message: `Invalid document category '${String(input.category)}'.`,
    };
  }

  const db = loadDatabaseState();
  const office = db.offices.find((o) => o.id === targetOfficeId);
  if (!office) {
    return { ok: false, status: 404, message: "Target office not found." };
  }

  const now = new Date().toISOString();
  const docNumber = db.documents.length + 1;
  const documentCode = `DOC-GAR-2026-${String(docNumber).padStart(3, "0")}`;
  const docId = `doc-gar-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

  const rawFileName = input.fileName.trim() || `${documentCode}.pdf`;
  const fnCheck = sanitizeAndValidateFilename(rawFileName);
  if (!fnCheck.valid || !fnCheck.descriptor || !fnCheck.sanitizedFileName) {
    await appendAuditLog({
      userId: actor.uid,
      staffId: actor.employeeId,
      userName: actor.fullName,
      userRole: actor.role,
      officeId: actor.officeId,
      officeName: actor.officeName,
      action: "DOCUMENT_UPLOAD_FAILED",
      recordReference: `documents/${docId}`,
      summary: `Rejected document upload '${rawFileName}' (${documentCode}): ${fnCheck.failureReason}`,
      after: {
        documentCode,
        fileName: rawFileName,
        failureCode: fnCheck.failureCode,
        failureReason: fnCheck.failureReason,
      },
    });
    return {
      ok: false,
      status: 422,
      message:
        fnCheck.failureReason || "Invalid or prohibited document filename.",
      failureCode: fnCheck.failureCode,
    };
  }

  const ext = fnCheck.descriptor.extension;
  const formatDescriptor = fnCheck.descriptor;
  const categoryGroup = getVaultFolderGroupForCategory(input.category);
  // Documents are filed under their loan product, so a whole product's paperwork sits
  // together in the vault. Anything uploaded without a product goes to UNSPECIFIED.
  const productCode =
    DEFAULT_LOAN_PRODUCTS.find((p) => p.code === input.productCode)?.code || null;
  const productFolder = productCode || "UNSPECIFIED_PRODUCT";
  let storedFileName = `${documentCode}_${office.id}_${input.category}_${now
    .slice(0, 10)
    .replace(/-/g, "")}${ext}`;

  const globalConfig =
    db.systemSettings.find((s) => s.id === "GLOBAL_CONFIG") ||
    db.systemSettings[0];
  const appliedRetentionPolicy = buildAppliedRetentionPolicySnapshot({
    category: input.category,
    actorUid: actor.uid,
    appliedAtIso: now,
    configuredPolicies: globalConfig?.retentionPolicies,
  });

  const effectivePolicy =
    input.environmentPolicyOverride ||
    (process.env.NODE_ENV === "production"
      ? "PROD_QUARANTINE_UNTIL_CLEAN"
      : db.storageVaultConfig?.unscannedFilePolicy ||
        "DEV_ALLOW_STRUCTURAL_PASS");

  // Phase 2B Binary Inspection & Malware Security Pipeline (when binary buffer is supplied)
  if (Buffer.isBuffer(input.fileBuffer)) {
    // Browsers sometimes send an empty or generic MIME type; fall back to the
    // canonical type for the extension (the binary signature is still verified).
    const rawDeclared = (input.fileType || "").split(";")[0]!.trim().toLowerCase();
    let declaredMime =
      !rawDeclared || rawDeclared === "application/octet-stream"
        ? formatDescriptor.canonicalMimeType
        : rawDeclared;
    let pipelineFileName = rawFileName;

    // Images are often saved with the wrong extension (e.g. a PNG named ".jpg").
    // If the real bytes are another supported image format, relabel instead of rejecting.
    if (formatDescriptor.containerKind === "IMAGE") {
      const realImageType = detectSupportedImageType(input.fileBuffer);
      if (realImageType && realImageType.mime !== formatDescriptor.canonicalMimeType) {
        pipelineFileName = rawFileName.replace(/\.[^.]+$/, realImageType.ext);
        declaredMime = realImageType.mime;
      } else if (realImageType) {
        declaredMime = realImageType.mime;
      }
    }

    await appendAuditLog({
      userId: actor.uid,
      staffId: actor.employeeId,
      userName: actor.fullName,
      userRole: actor.role,
      officeId: actor.officeId,
      officeName: actor.officeName,
      action: "DOCUMENT_UPLOAD_INITIATED",
      recordReference: `documents/${docId}`,
      summary: `Initiated binary security inspection for ${documentCode} ('${fnCheck.sanitizedFileName}', ${input.fileBuffer.byteLength} bytes).`,
      after: {
        documentCode,
        originalFileName: fnCheck.sanitizedFileName,
        declaredMimeType: declaredMime,
        byteLength: input.fileBuffer.byteLength,
        officeId: office.id,
        environmentPolicy: effectivePolicy,
      },
    });

    const scannerAdapter =
      input.scannerAdapter !== undefined && input.scannerAdapter !== null
        ? input.scannerAdapter
        : new ClamAvInstreamAdapter();

    const decision = await evaluateDocumentSecurityAndQuarantine({
      buffer: input.fileBuffer,
      fileName: pipelineFileName,
      declaredMimeType: declaredMime,
      scannerAdapter,
      environmentPolicy: effectivePolicy,
    });

    await appendAuditLog({
      userId: actor.uid,
      staffId: actor.employeeId,
      userName: actor.fullName,
      userRole: actor.role,
      officeId: actor.officeId,
      officeName: actor.officeName,
      action: "SECURITY_SCAN_RESULT",
      recordReference: `documents/${docId}`,
      summary: decision.securityScanSummary,
      after: {
        documentCode,
        checksumSha256: decision.validationOutcome.checksumSha256,
        structuralValid: decision.validationOutcome.valid,
        failureCode: decision.validationOutcome.failureCode,
        verifiedMimeType: decision.validationOutcome.detectedMimeType,
        verifiedExtension: decision.validationOutcome.extension,
        formatFamily: decision.validationOutcome.formatFamily,
        avVerdict: decision.antivirusResult?.verdict || null,
        avSignature: decision.antivirusResult?.signatureName || null,
        securityScanStatus: decision.securityScanStatus,
        isQuarantined: decision.isQuarantined,
        environmentPolicy: effectivePolicy,
      },
    });

    if (!decision.validationOutcome.valid && !decision.isQuarantined) {
      await appendAuditLog({
        userId: actor.uid,
        staffId: actor.employeeId,
        userName: actor.fullName,
        userRole: actor.role,
        officeId: actor.officeId,
        officeName: actor.officeName,
        action: "DOCUMENT_UPLOAD_FAILED",
        recordReference: `documents/${docId}`,
        summary: `Rejected binary upload '${rawFileName}' (${documentCode}): ${decision.validationOutcome.failureReason}`,
        after: {
          documentCode,
          originalFileName: fnCheck.sanitizedFileName,
          checksumSha256: decision.validationOutcome.checksumSha256,
          failureCode: decision.validationOutcome.failureCode,
          failureReason: decision.validationOutcome.failureReason,
        },
      });
      return {
        ok: false,
        status: 422,
        message:
          decision.validationOutcome.failureReason ||
          "Document failed server-side binary validation.",
        failureCode: decision.validationOutcome.failureCode,
      };
    }

    // Per Phase 2B specification: `uploadStatus` cannot become `COMPLETED` merely because validation passed;
    // completion depends on binary storage and metadata commitment in Phase 2C (`storageCommitVerified === true`).
    const resolvedUploadStatus = input.storageCommitVerified
      ? "COMPLETED"
      : "UPLOADING";
    const resolvedUploadCompletedAt = input.storageCommitVerified ? now : null;

    const quarantineFolderGroup =
      decision.quarantineFolderGroup ||
      (decision.quarantineType === "MALWARE_SUSPICIOUS"
        ? "_QUARANTINE_MALWARE_SUSPICIOUS"
        : "_QUARANTINE_UNSCANNED_HOLD");

    if (
      decision.validationOutcome.extension &&
      decision.validationOutcome.extension !== ext
    ) {
      storedFileName = storedFileName.replace(
        /\.[^.]+$/,
        String(decision.validationOutcome.extension)
      );
    }
    const binaryDocRecord: DocumentRecord = {
      id: docId,
      documentCode,
      title: input.title.trim(),
      category: input.category,
      categoryGroup,
      description: input.description.trim(),
      fileName: decision.validationOutcome.sanitizedFileName || fnCheck.sanitizedFileName,
      originalFileName: fnCheck.sanitizedFileName,
      storedFileName,
      fileType:
        decision.validationOutcome.detectedMimeType ||
        formatDescriptor.canonicalMimeType,
      declaredMimeType:
        decision.validationOutcome.declaredMimeType ||
        formatDescriptor.canonicalMimeType,
      fileExtension: decision.validationOutcome.extension || ext,
      formatFamily:
        decision.validationOutcome.formatFamily ||
        formatDescriptor.formatFamily,
      fileSizeBytes: decision.validationOutcome.fileSizeBytes,
      checksumSha256: decision.validationOutcome.checksumSha256,
      officeId: office.id,
      officeName: office.officeName,
      clientReference: input.clientReference || null,
      loanReference: input.loanReference || null,
      productCode,
      caseSummary: null,
      storageProvider: "LOCAL_VAULT",
      storageFileId: null,
      storageFolderId: null,
      storagePath: decision.isQuarantined
        ? `GRIMS_INSTITUTIONAL_VAULT/${quarantineFolderGroup}/${storedFileName}`
        : `GRIMS_INSTITUTIONAL_VAULT/${office.officeCode}/2026/${categoryGroup}/${productFolder}/${storedFileName}`,
      uploadStatus: resolvedUploadStatus,
      uploadIntentCreatedAt: now,
      uploadCompletedAt: resolvedUploadCompletedAt,
      securityScanStatus: decision.securityScanStatus,
      securityScanSummary: decision.securityScanSummary,
      isQuarantined: decision.isQuarantined,
      quarantineState: {
        isQuarantined: decision.isQuarantined,
        quarantineType: decision.quarantineType,
        quarantineReason: decision.quarantineReason,
        quarantinedAt: decision.isQuarantined ? now : null,
        quarantineStorageFolderId: decision.isQuarantined
          ? decision.quarantineType === "MALWARE_SUSPICIOUS"
            ? "quarantine-malware-suspicious"
            : "quarantine-unscanned-hold"
          : null,
        quarantineStoragePath: decision.isQuarantined
          ? `GRIMS_INSTITUTIONAL_VAULT/${quarantineFolderGroup}/${storedFileName}`
          : null,
        scannerEngine: decision.antivirusResult?.scannerEngine || null,
        lastScannedAt: decision.antivirusResult?.scannedAt || null,
        releasedByAdminId: null,
        releasedAt: null,
        releaseScanReference: null,
      },
      versionNumber: 1,
      previousVersionId: null,
      previousVersions: [],
      uploadedBy: actor.uid,
      uploadedByName: actor.fullName,
      uploadedByEmployeeId: actor.employeeId,
      uploadedByRole: actor.role,
      status: "PENDING_REVIEW",
      isProtected: true,
      authorizedById: null,
      authorizedByName: null,
      authorizedByEmployeeId: null,
      authorizedBySlot: null,
      authorizationNotes: null,
      authorizedAt: null,
      lastAuthorizationId: null,
      lastEditedById: null,
      lastEditedByName: null,
      softDeleteState: {
        isSoftDeleted: false,
        softDeletedAt: null,
        softDeletedById: null,
        softDeletedByName: null,
        softDeleteReason: null,
        preSoftDeleteStatus: null,
        archiveStorageFolderId: null,
        archiveStoragePath: null,
        restoredAt: null,
        restoredById: null,
        restoredByName: null,
        restoreRemarks: null,
      },
      appliedRetentionPolicy,
      retentionUntil: appliedRetentionPolicy.retentionUntil,
      hasActiveHold: false,
      retentionHolds: [],
      createdAt: now,
      updatedAt: now,
      isDemoData: false,
    };

    const consistencyCheck = validateDocumentStateConsistency(binaryDocRecord);
    if (!consistencyCheck.valid) {
      return {
        ok: false,
        status: 500,
        message: `Document state consistency error: ${consistencyCheck.errors.join(
          "; "
        )}`,
      };
    }

    db.documents.unshift(binaryDocRecord);
    saveDatabaseState(db);

    if (decision.isQuarantined) {
      await appendAuditLog({
        userId: actor.uid,
        staffId: actor.employeeId,
        userName: actor.fullName,
        userRole: actor.role,
        officeId: actor.officeId,
        officeName: actor.officeName,
        action: "DOCUMENT_QUARANTINED",
        recordReference: `documents/${docId}`,
        summary: `Quarantined document ${documentCode} ('${binaryDocRecord.title}') in ${quarantineFolderGroup}: ${decision.quarantineReason}`,
        before: null,
        after: {
          documentCode,
          title: binaryDocRecord.title,
          officeId: office.id,
          uploadStatus: binaryDocRecord.uploadStatus,
          securityScanStatus: binaryDocRecord.securityScanStatus,
          quarantineType: decision.quarantineType,
          quarantineReason: decision.quarantineReason,
          checksumSha256: binaryDocRecord.checksumSha256,
        },
      });
      return { ok: true, document: binaryDocRecord, quarantined: true };
    }

    await appendAuditLog({
      userId: actor.uid,
      staffId: actor.employeeId,
      userName: actor.fullName,
      userRole: actor.role,
      officeId: actor.officeId,
      officeName: actor.officeName,
      action: "DOCUMENT_UPLOADED",
      recordReference: `documents/${docId}`,
      summary: `Validated document ${documentCode} ('${binaryDocRecord.title}', SHA-256: ${binaryDocRecord.checksumSha256?.slice(0, 16)}...) for ${office.officeName} (uploadStatus=${binaryDocRecord.uploadStatus}, scanStatus=${binaryDocRecord.securityScanStatus}).`,
      before: null,
      after: {
        documentCode,
        title: binaryDocRecord.title,
        category: binaryDocRecord.category,
        officeId: office.id,
        status: binaryDocRecord.status,
        uploadStatus: binaryDocRecord.uploadStatus,
        securityScanStatus: binaryDocRecord.securityScanStatus,
        checksumSha256: binaryDocRecord.checksumSha256,
        retentionUntil: binaryDocRecord.retentionUntil,
      },
    });

    return { ok: true, document: binaryDocRecord, quarantined: false };
  }

  // Legacy / Stage One metadata-only demo upload path (when no binary buffer is provided):
  // Still enforces extension/MIME consistency against SUPPORTED_FORMAT_REGISTRY
  if (input.fileType) {
    const normalizedDeclaredMime =
      input.fileType.trim().toLowerCase().split(";")[0]?.trim() || "";
    if (
      normalizedDeclaredMime &&
      !formatDescriptor.acceptedDeclaredMimeTypes.includes(
        normalizedDeclaredMime
      )
    ) {
      await appendAuditLog({
        userId: actor.uid,
        staffId: actor.employeeId,
        userName: actor.fullName,
        userRole: actor.role,
        officeId: actor.officeId,
        officeName: actor.officeName,
        action: "DOCUMENT_UPLOAD_FAILED",
        recordReference: `documents/${docId}`,
        summary: `Rejected upload '${rawFileName}' (${documentCode}): declared MIME '${normalizedDeclaredMime}' does not match extension '${ext}'.`,
        after: {
          documentCode,
          fileName: rawFileName,
          declaredMimeType: normalizedDeclaredMime,
          extension: ext,
        },
      });
      return {
        ok: false,
        status: 422,
        message: `Declared MIME type '${normalizedDeclaredMime}' does not match extension '${ext}'.`,
        failureCode: "MIME_TYPE_MISMATCH",
      };
    }
  }

  const docRecord: DocumentRecord = {
    id: docId,
    documentCode,
    title: input.title.trim(),
    category: input.category,
    categoryGroup,
    description: input.description.trim(),
    fileName: fnCheck.sanitizedFileName,
    originalFileName: fnCheck.sanitizedFileName,
    storedFileName,
    fileType: input.fileType || formatDescriptor.canonicalMimeType,
    declaredMimeType: input.fileType || formatDescriptor.canonicalMimeType,
    fileExtension: ext,
    formatFamily: formatDescriptor.formatFamily,
    fileSizeBytes: input.fileSizeBytes || 512000,
    checksumSha256: null,
    officeId: office.id,
    officeName: office.officeName,
    clientReference: input.clientReference || null,
    loanReference: input.loanReference || null,
    productCode,
    caseSummary: null,
    storageProvider: "LOCAL_VAULT",
    storageFileId: null,
    storageFolderId: null,
    storagePath: `GRIMS_INSTITUTIONAL_VAULT/${office.officeCode}/2026/${categoryGroup}/${productFolder}/${storedFileName}`,
    uploadStatus: "COMPLETED",
    uploadIntentCreatedAt: now,
    uploadCompletedAt: now,
    securityScanStatus: "UNSCANNED_STRUCTURAL_PASS",
    securityScanSummary:
      "Development/test metadata record — external antivirus scanner not run.",
    isQuarantined: false,
    quarantineState: {
      isQuarantined: false,
      quarantineType: "NONE",
      quarantineReason: null,
      quarantinedAt: null,
      quarantineStorageFolderId: null,
      quarantineStoragePath: null,
      scannerEngine: null,
      lastScannedAt: null,
      releasedByAdminId: null,
      releasedAt: null,
      releaseScanReference: null,
    },
    versionNumber: 1,
    previousVersionId: null,
    previousVersions: [],
    uploadedBy: actor.uid,
    uploadedByName: actor.fullName,
    uploadedByEmployeeId: actor.employeeId,
    uploadedByRole: actor.role,
    status: "PENDING_REVIEW",
    isProtected: true,
    authorizedById: null,
    authorizedByName: null,
    authorizedByEmployeeId: null,
    authorizedBySlot: null,
    authorizationNotes: null,
    authorizedAt: null,
    lastAuthorizationId: null,
    lastEditedById: null,
    lastEditedByName: null,
    softDeleteState: {
      isSoftDeleted: false,
      softDeletedAt: null,
      softDeletedById: null,
      softDeletedByName: null,
      softDeleteReason: null,
      preSoftDeleteStatus: null,
      archiveStorageFolderId: null,
      archiveStoragePath: null,
      restoredAt: null,
      restoredById: null,
      restoredByName: null,
      restoreRemarks: null,
    },
    appliedRetentionPolicy,
    retentionUntil: appliedRetentionPolicy.retentionUntil,
    hasActiveHold: false,
    retentionHolds: [],
    createdAt: now,
    updatedAt: now,
    isDemoData: false,
  };

  const consistencyCheck = validateDocumentStateConsistency(docRecord);
  if (!consistencyCheck.valid) {
    return {
      ok: false,
      status: 500,
      message: `Document state consistency error: ${consistencyCheck.errors.join(
        "; "
      )}`,
    };
  }

  db.documents.unshift(docRecord);
  db.notifications.unshift({
    id: `notif-doc-${Date.now()}`,
    officeId: office.id,
    recipientUserId: "ALL_AUTHORIZERS",
    title: `New Document Pending Regional Authorization (${documentCode})`,
    message: `${actor.fullName} (${office.officeName}) uploaded '${docRecord.title}' for Regional Authorizer review.`,
    category: "AUTHORIZATION",
    relatedRecordRef: `documents/${docId}`,
    isRead: false,
    createdAt: now,
    isDemoData: true,
  });
  saveDatabaseState(db);

  await appendAuditLog({
    userId: actor.uid,
    staffId: actor.employeeId,
    userName: actor.fullName,
    userRole: actor.role,
    officeId: actor.officeId,
    officeName: actor.officeName,
    action: "DOCUMENT_UPLOADED",
    recordReference: `documents/${docId}`,
    summary: `Uploaded document ${documentCode} ('${docRecord.title}') for ${office.officeName}.`,
    before: null,
    after: {
      documentCode,
      title: docRecord.title,
      category: docRecord.category,
      officeId: office.id,
      status: docRecord.status,
      uploadStatus: docRecord.uploadStatus,
      securityScanStatus: docRecord.securityScanStatus,
      retentionUntil: docRecord.retentionUntil,
    },
  });

  return { ok: true, document: docRecord };
}

/**
 * Stores the details read off a document's loan form, so the case can be seen at a
 * glance without opening the scan. The summary is a reading aid, never the record of
 * truth, so it never changes the document's status or its authorization.
 */
export async function setDocumentCaseSummary(
  actor: SessionUser,
  documentId: string,
  summary: DocumentCaseSummary,
  opts: { edited?: boolean } = {}
): Promise<{ ok: true; document: DocumentRecord } | { ok: false; status: number; message: string }> {
  const db = loadDatabaseState();
  const doc = db.documents.find((d) => d.id === documentId);
  if (!doc) return { ok: false, status: 404, message: "Document not found." };
  if (!hasCrossOfficeAccess(actor) && doc.officeId !== actor.officeId) {
    return { ok: false, status: 403, message: "This document belongs to another office." };
  }
  const now = new Date().toISOString();
  doc.caseSummary = opts.edited
    ? { ...summary, editedAt: now, editedByName: actor.fullName }
    : summary;
  doc.updatedAt = now;
  saveDatabaseState(db);
  await appendAuditLog({
    userId: actor.uid,
    staffId: actor.employeeId,
    userName: actor.fullName,
    userRole: actor.role,
    officeId: actor.officeId,
    officeName: actor.officeName,
    action: "DOCUMENT_EDITED",
    recordReference: `documents/${documentId}`,
    summary: opts.edited
      ? `${actor.fullName} corrected the case summary on document ${doc.documentCode}.`
      : `Case summary read from the form on document ${doc.documentCode}.`,
  });
  return { ok: true, document: doc };
}

/**
 * Phase 2B -> Phase 2C Storage Provider Seam:
 * Transitions a validated document from `UPLOADING` to `COMPLETED` only after
 * binary storage persistence and SHA-256 integrity verification succeed.
 */
export async function confirmDocumentBinaryStorageCommitted(params: {
  documentId: string;
  storageProvider: StorageBackendType;
  storageFileId: string;
  storageFolderId: string;
  storagePath: string;
  verifiedChecksumSha256: string;
}): Promise<
  | { ok: true; document: DocumentRecord }
  | { ok: false; status: number; message: string }
> {
  const db = loadDatabaseState();
  const doc = db.documents.find((d) => d.id === params.documentId);
  if (!doc) {
    return { ok: false, status: 404, message: "Target document not found." };
  }

  if (
    doc.checksumSha256 &&
    doc.checksumSha256.toLowerCase() !==
      params.verifiedChecksumSha256.toLowerCase()
  ) {
    return {
      ok: false,
      status: 422,
      message:
        "Storage commitment rejected: Stored file SHA-256 digest does not match validated document digest.",
    };
  }

  const now = new Date().toISOString();
  doc.storageProvider = params.storageProvider;
  doc.storageFileId = params.storageFileId;
  doc.storageFolderId = params.storageFolderId;
  doc.storagePath = params.storagePath;
  doc.uploadStatus = "COMPLETED";
  doc.uploadCompletedAt = now;
  doc.updatedAt = now;
  saveDatabaseState(db);

  return { ok: true, document: doc };
}

/**
 * Enforces the Phase 2B security gate before any document preview or download:
 * 1. Verifies role and District Office isolation (`canAccessOfficeRecord`).
 * 2. Blocks soft-deleted documents (`423 Locked`).
 * 3. Blocks incomplete uploads where `uploadStatus !== "COMPLETED"` (`409 Conflict`).
 * 4. Blocks quarantined or unverified documents (`isQuarantined`, `QUARANTINED_SUSPICIOUS`, `QUARANTINED_UNSCANNED`, `QUARANTINE_PURGED`, `UNSCANNED_PENDING`, `SCANNING`) with `423 Locked`.
 * 5. Under production policy (`PROD_QUARANTINE_UNTIL_CLEAN`), requires `securityScanStatus === "CLEAN"` and blocks `UNSCANNED_STRUCTURAL_PASS` (`423 Locked`).
 * 6. Records immutable `DOCUMENT_PREVIEWED`, `DOCUMENT_DOWNLOADED`, or `UNAUTHORIZED_ACCESS_ATTEMPT` audit events.
 */
export async function checkDocumentPreviewAndDownloadGate(
  actor: SessionUser,
  input: {
    documentId: string;
    mode: "PREVIEW" | "DOWNLOAD";
    environmentPolicyOverride?:
      | "DEV_ALLOW_STRUCTURAL_PASS"
      | "PROD_QUARANTINE_UNTIL_CLEAN";
  }
): Promise<
  | {
      ok: true;
      document: DocumentRecord;
      securityBannerWarning: string | null;
    }
  | {
      ok: false;
      status: number;
      message: string;
    }
> {
  const db = loadDatabaseState();
  const doc = db.documents.find((d) => d.id === input.documentId);
  if (!doc) {
    return { ok: false, status: 404, message: "Target document not found." };
  }

  if (actor.status !== "ACTIVE" || !canAccessOfficeRecord(actor, doc.officeId)) {
    await appendAuditLog({
      userId: actor.uid,
      staffId: actor.employeeId,
      userName: actor.fullName,
      userRole: actor.role,
      officeId: actor.officeId,
      officeName: actor.officeName,
      action: "UNAUTHORIZED_ACCESS_ATTEMPT",
      recordReference: `documents/${doc.id}`,
      summary: `Blocked cross-office ${input.mode} attempt by ${actor.fullName} (${actor.officeId}) on document ${doc.documentCode} (${doc.officeId}).`,
    });
    return {
      ok: false,
      status: 403,
      message:
        "Forbidden: You do not have permission to preview or download documents belonging to another District Office.",
    };
  }

  if (doc.status === "SOFT_DELETED" || doc.softDeleteState?.isSoftDeleted) {
    await appendAuditLog({
      userId: actor.uid,
      staffId: actor.employeeId,
      userName: actor.fullName,
      userRole: actor.role,
      officeId: actor.officeId,
      officeName: actor.officeName,
      action: "UNAUTHORIZED_ACCESS_ATTEMPT",
      recordReference: `documents/${doc.id}`,
      summary: `Blocked ${input.mode} attempt on soft-deleted document ${doc.documentCode} by ${actor.fullName}.`,
    });
    return {
      ok: false,
      status: 423,
      message:
        "Locked: Soft-deleted documents in the archive cannot be opened through standard preview or download endpoints.",
    };
  }

  if (doc.uploadStatus && doc.uploadStatus !== "COMPLETED") {
    await appendAuditLog({
      userId: actor.uid,
      staffId: actor.employeeId,
      userName: actor.fullName,
      userRole: actor.role,
      officeId: actor.officeId,
      officeName: actor.officeName,
      action: "UNAUTHORIZED_ACCESS_ATTEMPT",
      recordReference: `documents/${doc.id}`,
      summary: `Blocked ${input.mode} attempt on incomplete document ${doc.documentCode} (uploadStatus=${doc.uploadStatus}).`,
    });
    return {
      ok: false,
      status: 409,
      message: `Conflict: Document binary storage commitment is not yet COMPLETED (current status: '${doc.uploadStatus}').`,
    };
  }

  const scanStatus = doc.securityScanStatus || "UNSCANNED_STRUCTURAL_PASS";
  if (
    doc.isQuarantined ||
    doc.quarantineState?.isQuarantined ||
    scanStatus === "QUARANTINED_SUSPICIOUS" ||
    scanStatus === "QUARANTINED_UNSCANNED" ||
    scanStatus === "QUARANTINE_PURGED" ||
    scanStatus === "UNSCANNED_PENDING" ||
    scanStatus === "SCANNING"
  ) {
    await appendAuditLog({
      userId: actor.uid,
      staffId: actor.employeeId,
      userName: actor.fullName,
      userRole: actor.role,
      officeId: actor.officeId,
      officeName: actor.officeName,
      action: "UNAUTHORIZED_ACCESS_ATTEMPT",
      recordReference: `documents/${doc.id}`,
      summary: `Blocked ${input.mode} attempt on quarantined/unverified document ${doc.documentCode} (securityScanStatus=${scanStatus}) by ${actor.fullName} (${actor.role}).`,
    });
    return {
      ok: false,
      status: 423,
      message:
        "Locked: Quarantined or unverified documents cannot be previewed or downloaded through standard endpoints.",
    };
  }

  const effectivePolicy =
    input.environmentPolicyOverride ||
    (process.env.NODE_ENV === "production"
      ? "PROD_QUARANTINE_UNTIL_CLEAN"
      : db.storageVaultConfig?.unscannedFilePolicy ||
        "DEV_ALLOW_STRUCTURAL_PASS");

  if (
    effectivePolicy === "PROD_QUARANTINE_UNTIL_CLEAN" &&
    scanStatus !== "CLEAN"
  ) {
    await appendAuditLog({
      userId: actor.uid,
      staffId: actor.employeeId,
      userName: actor.fullName,
      userRole: actor.role,
      officeId: actor.officeId,
      officeName: actor.officeName,
      action: "UNAUTHORIZED_ACCESS_ATTEMPT",
      recordReference: `documents/${doc.id}`,
      summary: `Blocked production ${input.mode} attempt on document ${doc.documentCode} because securityScanStatus is '${scanStatus}' (production requires CLEAN antivirus clearance).`,
    });
    return {
      ok: false,
      status: 423,
      message:
        "Locked: Production security policy requires a verified CLEAN antivirus scan before staff can preview or download a document.",
    };
  }

  await appendAuditLog({
    userId: actor.uid,
    staffId: actor.employeeId,
    userName: actor.fullName,
    userRole: actor.role,
    officeId: actor.officeId,
    officeName: actor.officeName,
    action:
      input.mode === "PREVIEW" ? "DOCUMENT_PREVIEWED" : "DOCUMENT_DOWNLOADED",
    recordReference: `documents/${doc.id}`,
    summary: `${actor.fullName} (${actor.role}) ${
      input.mode === "PREVIEW" ? "previewed" : "downloaded"
    } document ${doc.documentCode} (securityScanStatus=${scanStatus}).`,
    after: {
      documentCode: doc.documentCode,
      mode: input.mode,
      securityScanStatus: scanStatus,
      checksumSha256: doc.checksumSha256 ?? null,
    },
  });

  return {
    ok: true,
    document: doc,
    securityBannerWarning:
      scanStatus === "UNSCANNED_STRUCTURAL_PASS"
        ? "UNSCANNED_STRUCTURAL_PASS: Structural validation passed in development/testing mode; external antivirus scanning has not occurred."
        : null,
  };
}

/**
 * Audited `SYSTEM_ADMIN`-only quarantine management workflow:
 * - `RESCAN_AND_RELEASE`: Re-verifies structural validity, SHA-256 digest, and requires a verified `CLEAN` antivirus scan result before releasing quarantine.
 * - `PURGE_QUARANTINED`: Permanently purges the quarantined binary reference while preserving the metadata tombstone and recording `QUARANTINED_FILE_PURGED`.
 */
export async function manageQuarantinedDocumentByAdmin(
  actor: SessionUser,
  input: {
    documentId: string;
    operation: "RESCAN_AND_RELEASE" | "PURGE_QUARANTINED";
    remarks: string;
    fileBuffer?: Buffer;
    scannerAdapter?: AntivirusScannerAdapter | null;
  }
): Promise<
  | { ok: true; document: DocumentRecord }
  | { ok: false; status: number; message: string }
> {
  if (actor.role !== "SYSTEM_ADMIN" || actor.status !== "ACTIVE") {
    await appendAuditLog({
      userId: actor.uid,
      staffId: actor.employeeId,
      userName: actor.fullName,
      userRole: actor.role,
      officeId: actor.officeId,
      officeName: actor.officeName,
      action: "UNAUTHORIZED_ACCESS_ATTEMPT",
      recordReference: `documents/${input.documentId}/quarantine`,
      summary: `Blocked unauthorized attempt by ${actor.fullName} (${actor.role}) to execute '${input.operation}' on quarantined document ${input.documentId}.`,
    });
    return {
      ok: false,
      status: 403,
      message:
        "Forbidden: Only the System Administrator may rescan, release, or purge quarantined files.",
    };
  }

  const db = loadDatabaseState();
  const targetDoc = db.documents.find((d) => d.id === input.documentId);
  if (!targetDoc) {
    return { ok: false, status: 404, message: "Target document not found." };
  }

  if (!targetDoc.isQuarantined && !targetDoc.quarantineState?.isQuarantined) {
    return {
      ok: false,
      status: 409,
      message: "Conflict: Target document is not currently in quarantine.",
    };
  }

  const now = new Date().toISOString();

  if (input.operation === "RESCAN_AND_RELEASE") {
    if (!input.fileBuffer || !Buffer.isBuffer(input.fileBuffer)) {
      return {
        ok: false,
        status: 400,
        message:
          "Quarantined file buffer is required to execute RESCAN_AND_RELEASE.",
      };
    }

    const structural = await inspectAndValidateDocumentBuffer({
      buffer: input.fileBuffer,
      fileName: targetDoc.originalFileName || targetDoc.fileName,
      declaredMimeType: targetDoc.declaredMimeType || targetDoc.fileType,
    });

    if (!structural.valid) {
      await appendAuditLog({
        userId: actor.uid,
        staffId: actor.employeeId,
        userName: actor.fullName,
        userRole: actor.role,
        officeId: actor.officeId,
        officeName: actor.officeName,
        action: "SECURITY_SCAN_RESULT",
        recordReference: `documents/${targetDoc.id}`,
        summary: `Quarantine rescan failed structural validation for ${targetDoc.documentCode}: ${structural.failureReason}`,
        after: {
          documentCode: targetDoc.documentCode,
          failureCode: structural.failureCode,
          checksumSha256: structural.checksumSha256,
        },
      });
      return {
        ok: false,
        status: 422,
        message: `Quarantine release denied: File failed structural verification (${structural.failureReason}).`,
      };
    }

    if (
      targetDoc.checksumSha256 &&
      targetDoc.checksumSha256.toLowerCase() !==
        structural.checksumSha256.toLowerCase()
    ) {
      return {
        ok: false,
        status: 422,
        message:
          "Quarantine release denied: SHA-256 checksum mismatch against quarantined record.",
      };
    }

    const scanner =
      input.scannerAdapter !== undefined && input.scannerAdapter !== null
        ? input.scannerAdapter
        : new ClamAvInstreamAdapter();

    const avResult = await scanner.scanBuffer(input.fileBuffer);

    await appendAuditLog({
      userId: actor.uid,
      staffId: actor.employeeId,
      userName: actor.fullName,
      userRole: actor.role,
      officeId: actor.officeId,
      officeName: actor.officeName,
      action: "SECURITY_SCAN_RESULT",
      recordReference: `documents/${targetDoc.id}`,
      summary: `Quarantine rescan verdict for ${targetDoc.documentCode}: ${avResult.verdict} (${avResult.scannerEngine}).`,
      after: {
        documentCode: targetDoc.documentCode,
        verdict: avResult.verdict,
        signatureName: avResult.signatureName,
        scannerEngine: avResult.scannerEngine,
        checksumSha256: structural.checksumSha256,
      },
    });

    if (avResult.verdict !== "CLEAN") {
      if (avResult.verdict === "INFECTED") {
        targetDoc.securityScanStatus = "QUARANTINED_SUSPICIOUS";
        if (targetDoc.quarantineState) {
          targetDoc.quarantineState.quarantineType = "MALWARE_SUSPICIOUS";
          targetDoc.quarantineState.quarantineReason = `Antivirus detected '${avResult.signatureName || "MALWARE"}' during administrative rescan.`;
        }
      }
      if (targetDoc.quarantineState) {
        targetDoc.quarantineState.scannerEngine = avResult.scannerEngine;
        targetDoc.quarantineState.lastScannedAt = avResult.scannedAt;
      }
      targetDoc.updatedAt = now;
      saveDatabaseState(db);

      return {
        ok: false,
        status: 422,
        message: `Quarantine release denied: Release requires a verified CLEAN antivirus scan result (received '${avResult.verdict}').`,
      };
    }

    const office = db.offices.find((o) => o.id === targetDoc.officeId);
    const categoryGroup =
      targetDoc.categoryGroup ||
      getVaultFolderGroupForCategory(targetDoc.category);
    const releaseScanReference = `SCAN-REL-${Date.now()}`;

    targetDoc.isQuarantined = false;
    targetDoc.securityScanStatus = "CLEAN";
    targetDoc.securityScanSummary = `Released from quarantine by ${actor.fullName} after verified CLEAN antivirus scan (${avResult.scannerEngine}).`;
    targetDoc.checksumSha256 = structural.checksumSha256;
    targetDoc.storagePath = `GRIMS_INSTITUTIONAL_VAULT/${
      office?.officeCode || targetDoc.officeId
    }/2026/${categoryGroup}/${targetDoc.productCode || "UNSPECIFIED_PRODUCT"}/${
      targetDoc.storedFileName || targetDoc.fileName
    }`;
    targetDoc.quarantineState = {
      isQuarantined: false,
      quarantineType: "NONE",
      quarantineReason: null,
      quarantinedAt: targetDoc.quarantineState?.quarantinedAt ?? null,
      quarantineStorageFolderId: null,
      quarantineStoragePath: null,
      scannerEngine: avResult.scannerEngine,
      lastScannedAt: avResult.scannedAt,
      releasedByAdminId: actor.uid,
      releasedAt: now,
      releaseScanReference,
    };
    targetDoc.updatedAt = now;
    saveDatabaseState(db);

    await appendAuditLog({
      userId: actor.uid,
      staffId: actor.employeeId,
      userName: actor.fullName,
      userRole: actor.role,
      officeId: actor.officeId,
      officeName: actor.officeName,
      action: "QUARANTINE_RELEASED",
      recordReference: `documents/${targetDoc.id}`,
      summary: `Released document ${targetDoc.documentCode} from quarantine after verified CLEAN antivirus scan (${releaseScanReference}).`,
      after: {
        documentCode: targetDoc.documentCode,
        securityScanStatus: targetDoc.securityScanStatus,
        isQuarantined: false,
        releaseScanReference,
        checksumSha256: targetDoc.checksumSha256,
        remarks: input.remarks.trim(),
      },
    });

    return { ok: true, document: targetDoc };
  }

  // PURGE_QUARANTINED
  const activeHolds = (targetDoc.retentionHolds || []).filter((h) => h.isActive);
  if (targetDoc.hasActiveHold || activeHolds.length > 0) {
    return {
      ok: false,
      status: 409,
      message:
        "Conflict: Cannot purge quarantined binary while an active legal or investigation hold is placed on the document.",
    };
  }

  const prevScanStatus = targetDoc.securityScanStatus;
  targetDoc.isQuarantined = false;
  targetDoc.securityScanStatus = "QUARANTINE_PURGED";
  targetDoc.securityScanSummary = `Quarantined binary permanently purged by SYSTEM_ADMIN (${actor.fullName}): ${input.remarks.trim()}`;
  targetDoc.storageFileId = null;
  targetDoc.storagePath = null;
  targetDoc.status = "REJECTED";
  targetDoc.quarantineState = {
    isQuarantined: false,
    quarantineType: "NONE",
    quarantineReason: `PURGED: ${input.remarks.trim()}`,
    quarantinedAt: targetDoc.quarantineState?.quarantinedAt ?? null,
    quarantineStorageFolderId: null,
    quarantineStoragePath: null,
    scannerEngine: targetDoc.quarantineState?.scannerEngine ?? null,
    lastScannedAt: targetDoc.quarantineState?.lastScannedAt ?? null,
    releasedByAdminId: actor.uid,
    releasedAt: now,
    releaseScanReference: null,
  };
  targetDoc.updatedAt = now;
  saveDatabaseState(db);

  await appendAuditLog({
    userId: actor.uid,
    staffId: actor.employeeId,
    userName: actor.fullName,
    userRole: actor.role,
    officeId: actor.officeId,
    officeName: actor.officeName,
    action: "QUARANTINED_FILE_PURGED",
    recordReference: `documents/${targetDoc.id}`,
    summary: `System Administrator permanently purged quarantined binary for ${targetDoc.documentCode}: ${input.remarks.trim()}`,
    before: {
      securityScanStatus: prevScanStatus,
      isQuarantined: true,
    },
    after: {
      securityScanStatus: "QUARANTINE_PURGED",
      isQuarantined: false,
      storageFileId: null,
      status: targetDoc.status,
    },
  });

  return { ok: true, document: targetDoc };
}

/**
 * Regional Authorizer & System Administrator workflow for approving, rejecting,
 * requesting corrections, editing, restoring, or soft-deleting/deleting protected documents.
 *
 * District and ordinary employees are strictly blocked from editing or deleting protected documents.
 */
export async function mutateDocumentByAuthorizerOrAdmin(
  actor: SessionUser,
  input: {
    documentId: string;
    decision: AuthorizationDecisionType | "HARD_DELETE";
    remarks: string;
    updatedTitle?: string;
    updatedDescription?: string;
    updatedCategory?: DocumentCategory;
    /**
     * System Administrator only. Permanently deletes a document whose retention period
     * has not yet run out. A legal or investigation hold can never be overridden.
     */
    overrideRetention?: boolean;
  }
): Promise<
  | {
      ok: true;
      document: DocumentRecord | null;
      authorization: AuthorizationRecord | null;
    }
  | { ok: false; status: number; message: string }
> {
  const isAuthorizer =
    actor.role === "REGIONAL_AUTHORIZER" &&
    actor.isRegionalAuthorizer &&
    (actor.authorizerSlot === 1 ||
      actor.authorizerSlot === 2 ||
      actor.authorizerSlot === 3);
  const isSysAdmin = actor.role === "SYSTEM_ADMIN";

  if (actor.status !== "ACTIVE" || (!isAuthorizer && !isSysAdmin)) {
    await appendAuditLog({
      userId: actor.uid,
      staffId: actor.employeeId,
      userName: actor.fullName,
      userRole: actor.role,
      officeId: actor.officeId,
      officeName: actor.officeName,
      action: "UNAUTHORIZED_ACCESS_ATTEMPT",
      recordReference: `documents/${input.documentId}`,
      summary: `Blocked attempt by ${actor.fullName} (${actor.role}, ${actor.officeName}) to perform '${input.decision}' on protected document ${input.documentId}.`,
    });
    return {
      ok: false,
      status: 403,
      message:
        "Forbidden: District and ordinary staff cannot approve, edit, or delete protected documents. Only the three designated Regional Authorizers or the System Administrator may perform this action.",
    };
  }

  const db = loadDatabaseState();
  const docIndex = db.documents.findIndex((d) => d.id === input.documentId);
  if (docIndex === -1) {
    return { ok: false, status: 404, message: "Target document not found." };
  }
  const targetDoc = db.documents[docIndex]!;

  if (input.decision === "HARD_DELETE") {
    if (!isSysAdmin) {
      await appendAuditLog({
        userId: actor.uid,
        staffId: actor.employeeId,
        userName: actor.fullName,
        userRole: actor.role,
        officeId: actor.officeId,
        officeName: actor.officeName,
        action: "UNAUTHORIZED_ACCESS_ATTEMPT",
        recordReference: `documents/${input.documentId}`,
        summary: `Blocked HARD_DELETE attempt by ${actor.fullName} (${actor.role}, ${actor.officeName}) on document ${targetDoc.documentCode}: hard delete is restricted to SYSTEM_ADMIN.`,
      });
      return {
        ok: false,
        status: 403,
        message:
          "Forbidden: Only the System Administrator can permanently delete files. Regional Authorizers may use Soft-Delete.",
      };
    }

    const globalConfig =
      db.systemSettings.find((s) => s.id === "GLOBAL_CONFIG") ||
      db.systemSettings[0];
    const retentionGate = checkDocumentDeletionRetentionGate(
      targetDoc,
      new Date().toISOString(),
      globalConfig?.retentionPolicies
    );
    // A retention period may be set aside by the System Administrator, who is the
    // records custodian, as long as the override is deliberate and logged. A legal or
    // investigation hold is never overridable.
    const retentionOverridden =
      !retentionGate.canDeletePermanently &&
      retentionGate.blockedByActiveRetention &&
      !retentionGate.blockedByActiveHold &&
      input.overrideRetention === true;

    if (!retentionGate.canDeletePermanently && !retentionOverridden) {
      await appendAuditLog({
        userId: actor.uid,
        staffId: actor.employeeId,
        userName: actor.fullName,
        userRole: actor.role,
        officeId: actor.officeId,
        officeName: actor.officeName,
        action: "UNAUTHORIZED_ACCESS_ATTEMPT",
        recordReference: `documents/${input.documentId}`,
        summary: `Blocked HARD_DELETE on document ${targetDoc.documentCode}: ${retentionGate.reason}`,
      });
      return {
        ok: false,
        status: 409,
        message:
          (retentionGate.reason ||
            "Permanent deletion blocked by active retention policy or hold.") +
          (retentionGate.blockedByActiveHold
            ? " A document under an active hold can never be permanently deleted; lift the hold first."
            : " A System Administrator may set the retention period aside by confirming the override; the override is recorded in the audit log."),
      };
    }

    const before = {
      documentCode: targetDoc.documentCode,
      title: targetDoc.title,
      officeId: targetDoc.officeId,
      status: targetDoc.status,
    };
    // Erase the file itself, not just the record, so nothing is left in the vault.
    let fileErased = false;
    const vaultPath = targetDoc.storageFileId || targetDoc.storagePath;
    if (vaultPath) {
      try {
        fileErased = deleteFromLocalVault(vaultPath);
      } catch {
        /* the record still goes; the orphaned file is reported below */
      }
    }
    db.documents.splice(docIndex, 1);
    saveDatabaseState(db);

    await appendAuditLog({
      userId: actor.uid,
      staffId: actor.employeeId,
      userName: actor.fullName,
      userRole: actor.role,
      officeId: actor.officeId,
      officeName: actor.officeName,
      action: "DOCUMENT_DELETED",
      recordReference: `documents/${input.documentId}`,
      summary: `System Administrator permanently deleted document ${targetDoc.documentCode} (${targetDoc.title}). File ${fileErased ? "erased from the vault" : "was not found in the vault"}.${retentionOverridden ? ` RETENTION OVERRIDDEN: ${retentionGate.reason}` : ""} Reason: ${input.remarks?.trim() || "not given"}.`,
      before,
      after: null,
    });
    return { ok: true, document: null, authorization: null };
  }

  // Block authorization or operational mutations on incomplete or failed upload intents
  if (targetDoc.uploadStatus && targetDoc.uploadStatus !== "COMPLETED") {
    return {
      ok: false,
      status: 409,
      message: `Conflict: Cannot perform '${input.decision}' on a document with uploadStatus '${targetDoc.uploadStatus}'.`,
    };
  }

  // Soft-deleted documents must be restored via RESTORE before any other authorization or edit decision
  if (
    (targetDoc.status === "SOFT_DELETED" ||
      targetDoc.softDeleteState?.isSoftDeleted) &&
    input.decision !== "RESTORE"
  ) {
    return {
      ok: false,
      status: 409,
      message:
        "Conflict: Soft-deleted documents must be restored via RESTORE before approval, rejection, correction request, or metadata editing.",
    };
  }

  if (
    input.decision === "RESTORE" &&
    targetDoc.status !== "SOFT_DELETED" &&
    !targetDoc.softDeleteState?.isSoftDeleted
  ) {
    return {
      ok: false,
      status: 409,
      message: "Conflict: Only soft-deleted documents can be restored.",
    };
  }

  // Regional authorization must not release or approve a malware-quarantined or unverified document
  if (
    input.decision === "APPROVE" &&
    (targetDoc.isQuarantined ||
      targetDoc.quarantineState?.isQuarantined ||
      (targetDoc.securityScanStatus &&
        targetDoc.securityScanStatus !== "CLEAN" &&
        targetDoc.securityScanStatus !== "UNSCANNED_STRUCTURAL_PASS"))
  ) {
    return {
      ok: false,
      status: 409,
      message:
        "Conflict: Cannot approve a quarantined or unverified document. Malware or security quarantine can only be cleared through the audited administrative quarantine process.",
    };
  }

  const previousStatus: DocumentAuthorizationStatus = targetDoc.status;
  const beforeMetadata = {
    title: targetDoc.title,
    description: targetDoc.description,
    category: targetDoc.category,
    status: targetDoc.status,
    authorizationNotes: targetDoc.authorizationNotes,
  };

  let newStatus: DocumentAuthorizationStatus = targetDoc.status;
  let auditAction: AuditActionType = "DOCUMENT_EDITED";
  const now = new Date().toISOString();

  switch (input.decision) {
    case "APPROVE":
      newStatus = "APPROVED";
      auditAction = "DOCUMENT_APPROVED";
      break;
    case "REJECT":
      newStatus = "REJECTED";
      auditAction = "DOCUMENT_REJECTED";
      break;
    case "REQUEST_CORRECTION":
      newStatus = "CORRECTION_REQUESTED";
      auditAction = "DOCUMENT_CORRECTION_REQUESTED";
      break;
    case "SOFT_DELETE":
      newStatus = "SOFT_DELETED";
      auditAction = "DOCUMENT_SOFT_DELETED";
      targetDoc.softDeleteState = {
        isSoftDeleted: true,
        softDeletedAt: now,
        softDeletedById: actor.uid,
        softDeletedByName: actor.fullName,
        softDeleteReason: input.remarks.trim(),
        preSoftDeleteStatus: previousStatus,
        archiveStorageFolderId: "archive-06-soft-deleted",
        archiveStoragePath: `GRIMS_INSTITUTIONAL_VAULT/06_SOFT_DELETED_ARCHIVE/${
          targetDoc.storedFileName || targetDoc.fileName
        }`,
        restoredAt: null,
        restoredById: null,
        restoredByName: null,
        restoreRemarks: null,
      };
      break;
    case "RESTORE": {
      const candidateStatus =
        targetDoc.softDeleteState?.preSoftDeleteStatus &&
        targetDoc.softDeleteState.preSoftDeleteStatus !== "SOFT_DELETED"
          ? targetDoc.softDeleteState.preSoftDeleteStatus
          : "PENDING_REVIEW";
      // Never restore a quarantined document into APPROVED status
      newStatus =
        candidateStatus === "APPROVED" &&
        (targetDoc.isQuarantined || targetDoc.quarantineState?.isQuarantined)
          ? "PENDING_REVIEW"
          : candidateStatus;
      auditAction = "DOCUMENT_RESTORED";
      targetDoc.softDeleteState = {
        ...(targetDoc.softDeleteState || {
          softDeletedAt: null,
          softDeletedById: null,
          softDeletedByName: null,
          softDeleteReason: null,
          preSoftDeleteStatus: null,
          archiveStorageFolderId: null,
          archiveStoragePath: null,
        }),
        isSoftDeleted: false,
        restoredAt: now,
        restoredById: actor.uid,
        restoredByName: actor.fullName,
        restoreRemarks: input.remarks.trim(),
      };
      break;
    }
    case "EDIT_RECORD":
      auditAction = "DOCUMENT_EDITED";
      if (input.updatedTitle?.trim()) {
        targetDoc.title = input.updatedTitle.trim();
      }
      if (input.updatedDescription?.trim()) {
        targetDoc.description = input.updatedDescription.trim();
      }
      if (input.updatedCategory && isValidDocumentCategory(input.updatedCategory)) {
        targetDoc.category = input.updatedCategory;
        targetDoc.categoryGroup = getVaultFolderGroupForCategory(
          input.updatedCategory
        );
      }
      break;
  }

  targetDoc.status = newStatus;
  targetDoc.authorizedById = actor.uid;
  targetDoc.authorizedByName = actor.fullName;
  targetDoc.authorizedByEmployeeId = actor.employeeId;
  targetDoc.authorizedBySlot = actor.authorizerSlot ?? null;
  targetDoc.authorizationNotes = input.remarks.trim() || targetDoc.authorizationNotes;
  targetDoc.authorizedAt = now;
  targetDoc.lastEditedById = actor.uid;
  targetDoc.lastEditedByName = actor.fullName;
  targetDoc.updatedAt = now;

  // Synchronize retentionUntil with appliedRetentionPolicy.retentionUntil if present
  if (targetDoc.appliedRetentionPolicy) {
    if (
      targetDoc.retentionUntil !==
      targetDoc.appliedRetentionPolicy.retentionUntil
    ) {
      targetDoc.appliedRetentionPolicy.retentionUntil = targetDoc.retentionUntil ?? null;
    }
  }
  // Synchronize hasActiveHold with retentionHolds
  targetDoc.hasActiveHold = Boolean(
    (targetDoc.retentionHolds || []).some((h) => h.isActive)
  );

  const consistency = validateDocumentStateConsistency(targetDoc);
  if (!consistency.valid) {
    return {
      ok: false,
      status: 409,
      message: `State consistency check failed: ${consistency.errors.join("; ")}`,
    };
  }

  const authRecord: AuthorizationRecord = {
    id: `authz-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    documentId: targetDoc.id,
    documentCode: targetDoc.documentCode,
    documentTitle: targetDoc.title,
    officeId: targetDoc.officeId,
    officeName: targetDoc.officeName,
    authorizerUserId: actor.uid,
    authorizerEmployeeId: actor.employeeId,
    authorizerName: actor.fullName,
    authorizerSlot: actor.authorizerSlot ?? null,
    decision: input.decision,
    previousStatus,
    newStatus,
    remarks: input.remarks.trim(),
    timestamp: now,
    isDemoData: true,
  };
  targetDoc.lastAuthorizationId = authRecord.id;

  db.authorizations.unshift(authRecord);
  saveDatabaseState(db);

  await appendAuditLog({
    userId: actor.uid,
    staffId: actor.employeeId,
    userName: actor.fullName,
    userRole: actor.role,
    officeId: actor.officeId,
    officeName: actor.officeName,
    action: auditAction,
    recordReference: `documents/${targetDoc.id}`,
    summary: `${actor.fullName} (${
      actor.authorizerSlot
        ? `Regional Authorizer #${actor.authorizerSlot}`
        : "System Administrator"
    }) executed ${input.decision} on ${targetDoc.documentCode} (${targetDoc.officeName}).`,
    before: beforeMetadata,
    after: {
      title: targetDoc.title,
      description: targetDoc.description,
      category: targetDoc.category,
      status: targetDoc.status,
      authorizationNotes: targetDoc.authorizationNotes,
      authorizedBySlot: actor.authorizerSlot ?? null,
    },
  });

  return { ok: true, document: targetDoc, authorization: authRecord };
}

/**
 * Configures a category-based document retention policy rule (SYSTEM_ADMIN only).
 * Does not retroactively rewrite `appliedRetentionPolicy` snapshots on existing documents.
 */
export async function updateCategoryRetentionPolicyByAdmin(
  actor: SessionUser,
  input: {
    category: DocumentCategory;
    retentionDurationDays: number;
    retentionStartTrigger: RetentionStartTrigger;
    isProvisionalPolicy?: boolean;
    policyBasisNotes?: string;
  }
): Promise<
  | { ok: true; policy: CategoryRetentionPolicyRule }
  | { ok: false; status: number; message: string }
> {
  if (actor.role !== "SYSTEM_ADMIN" || actor.status !== "ACTIVE") {
    await appendAuditLog({
      userId: actor.uid,
      staffId: actor.employeeId,
      userName: actor.fullName,
      userRole: actor.role,
      officeId: actor.officeId,
      officeName: actor.officeName,
      action: "UNAUTHORIZED_ACCESS_ATTEMPT",
      recordReference: `systemSettings/GLOBAL_CONFIG/retentionPolicies/${input.category}`,
      summary: `Blocked unauthorized attempt by ${actor.fullName} (${actor.role}) to modify retention policy for ${input.category}.`,
    });
    return {
      ok: false,
      status: 403,
      message:
        "Forbidden: Only the System Administrator can configure category retention policies.",
    };
  }

  if (!isValidDocumentCategory(input.category)) {
    return { ok: false, status: 400, message: "Invalid document category." };
  }
  const validTriggers: RetentionStartTrigger[] = [
    "UPLOAD_DATE",
    "AUTHORIZATION_DATE",
    "LOAN_CLOSURE_DATE",
    "LAST_TRANSACTION_DATE",
    "MANUAL_EFFECTIVE_DATE",
  ];
  if (!validTriggers.includes(input.retentionStartTrigger)) {
    return {
      ok: false,
      status: 400,
      message: "Invalid retention start trigger.",
    };
  }
  if (
    !Number.isInteger(input.retentionDurationDays) ||
    input.retentionDurationDays < 1 ||
    input.retentionDurationDays > 36500
  ) {
    return {
      ok: false,
      status: 400,
      message: "Retention duration must be between 1 and 36,500 days.",
    };
  }

  const db = loadDatabaseState();
  const now = new Date().toISOString();
  const globalConfig =
    db.systemSettings.find((s) => s.id === "GLOBAL_CONFIG") ||
    db.systemSettings[0]!;
  if (!globalConfig.retentionPolicies) {
    globalConfig.retentionPolicies = buildDefaultCategoryRetentionPolicies(
      now,
      actor.uid
    );
  }

  const previousPolicy = globalConfig.retentionPolicies[input.category];
  const updatedRule: CategoryRetentionPolicyRule = {
    policyId: `RET-POL-${input.category}`,
    category: input.category,
    retentionDurationDays: input.retentionDurationDays,
    retentionStartTrigger: input.retentionStartTrigger,
    isProvisionalPolicy:
      input.isProvisionalPolicy ?? previousPolicy?.isProvisionalPolicy ?? true,
    policyBasisNotes:
      input.policyBasisNotes?.trim() ||
      previousPolicy?.policyBasisNotes ||
      "Configured by System Administrator.",
    requireExplicitAdminDeletionAfterExpiry: true,
    updatedAt: now,
    updatedBy: actor.uid,
  };

  globalConfig.retentionPolicies[input.category] = updatedRule;
  globalConfig.updatedAt = now;
  globalConfig.updatedBy = actor.uid;
  saveDatabaseState(db);

  await appendAuditLog({
    userId: actor.uid,
    staffId: actor.employeeId,
    userName: actor.fullName,
    userRole: actor.role,
    officeId: actor.officeId,
    officeName: actor.officeName,
    action: "RETENTION_POLICY_UPDATED",
    recordReference: `systemSettings/GLOBAL_CONFIG/retentionPolicies/${input.category}`,
    summary: `Updated retention policy for category ${input.category} (${input.retentionDurationDays} days from ${input.retentionStartTrigger}).`,
    before: previousPolicy ? { ...previousPolicy } : null,
    after: { ...updatedRule },
  });

  return { ok: true, policy: updatedRule };
}

/**
 * Updates the server-only `STORAGE_VAULT_CONFIG` record via the trusted backend
 * (SYSTEM_ADMIN only) and records an immutable `STORAGE_CONFIG_UPDATED` audit log entry.
 */
export async function updateStorageVaultConfigByAdmin(
  actor: SessionUser,
  input: {
    activeStorageProvider?: StorageBackendType;
    vaultRootFolderId?: string | null;
    vaultRootFolderName?: string;
    unscannedFilePolicy?:
      | "DEV_ALLOW_STRUCTURAL_PASS"
      | "PROD_QUARANTINE_UNTIL_CLEAN";
    maxMultipartPayloadBytes?: number;
  }
): Promise<
  | { ok: true; config: StorageVaultConfigRecord }
  | { ok: false; status: number; message: string }
> {
  if (actor.role !== "SYSTEM_ADMIN" || actor.status !== "ACTIVE") {
    await appendAuditLog({
      userId: actor.uid,
      staffId: actor.employeeId,
      userName: actor.fullName,
      userRole: actor.role,
      officeId: actor.officeId,
      officeName: actor.officeName,
      action: "UNAUTHORIZED_ACCESS_ATTEMPT",
      recordReference: "systemSettings/STORAGE_VAULT_CONFIG",
      summary: `Blocked unauthorized attempt by ${actor.fullName} (${actor.role}) to modify STORAGE_VAULT_CONFIG.`,
    });
    return {
      ok: false,
      status: 403,
      message:
        "Forbidden: Only the System Administrator can modify storage vault configuration.",
    };
  }

  const validProviders: StorageBackendType[] = [
    "GOOGLE_DRIVE",
    "LOCAL_VAULT",
    "LEGACY_SEED",
  ];
  if (
    input.activeStorageProvider &&
    !validProviders.includes(input.activeStorageProvider)
  ) {
    return {
      ok: false,
      status: 400,
      message: "Invalid storage provider.",
    };
  }

  const validScanPolicies = [
    "DEV_ALLOW_STRUCTURAL_PASS",
    "PROD_QUARANTINE_UNTIL_CLEAN",
  ] as const;
  if (
    input.unscannedFilePolicy &&
    !validScanPolicies.includes(input.unscannedFilePolicy)
  ) {
    return {
      ok: false,
      status: 400,
      message: "Invalid unscanned file policy.",
    };
  }

  if (
    input.maxMultipartPayloadBytes !== undefined &&
    (!Number.isInteger(input.maxMultipartPayloadBytes) ||
      input.maxMultipartPayloadBytes < 1_048_576 ||
      input.maxMultipartPayloadBytes > 52_428_800)
  ) {
    return {
      ok: false,
      status: 400,
      message:
        "maxMultipartPayloadBytes must be an integer between 1 MB (1,048,576) and 50 MB (52,428,800).",
    };
  }

  const db = loadDatabaseState();
  const now = new Date().toISOString();
  const existing = db.storageVaultConfig || {
    id: "STORAGE_VAULT_CONFIG" as const,
    activeStorageProvider: "LOCAL_VAULT" as const,
    vaultRootFolderId: null,
    vaultRootFolderName: "GRIMS_INSTITUTIONAL_VAULT",
    subfolderCache: {},
    maxMultipartPayloadBytes: 26_214_400,
    unscannedFilePolicy: "DEV_ALLOW_STRUCTURAL_PASS" as const,
    lastHealthCheckAt: now,
    lastHealthStatus: "HEALTHY" as const,
    updatedAt: now,
    updatedBy: actor.uid,
  };

  const beforeSnapshot = { ...existing };
  const updated: StorageVaultConfigRecord = {
    ...existing,
    activeStorageProvider:
      input.activeStorageProvider ?? existing.activeStorageProvider,
    vaultRootFolderId:
      input.vaultRootFolderId !== undefined
        ? input.vaultRootFolderId
        : existing.vaultRootFolderId,
    vaultRootFolderName:
      input.vaultRootFolderName?.trim() || existing.vaultRootFolderName,
    unscannedFilePolicy:
      input.unscannedFilePolicy ?? existing.unscannedFilePolicy,
    maxMultipartPayloadBytes:
      input.maxMultipartPayloadBytes ?? existing.maxMultipartPayloadBytes,
    updatedAt: now,
    updatedBy: actor.uid,
  };

  db.storageVaultConfig = updated;
  saveDatabaseState(db);

  await appendAuditLog({
    userId: actor.uid,
    staffId: actor.employeeId,
    userName: actor.fullName,
    userRole: actor.role,
    officeId: actor.officeId,
    officeName: actor.officeName,
    action: "STORAGE_CONFIG_UPDATED",
    recordReference: "systemSettings/STORAGE_VAULT_CONFIG",
    summary: `Updated STORAGE_VAULT_CONFIG (provider=${updated.activeStorageProvider}, unscannedPolicy=${updated.unscannedFilePolicy}).`,
    before: beforeSnapshot,
    after: { ...updated },
  });

  return { ok: true, config: updated };
}

/**
 * Protects essential system configuration records (`GLOBAL_CONFIG` and `STORAGE_VAULT_CONFIG`)
 * against deletion, while providing an audited `SYSTEM_ADMIN`-only default recovery process
 * (`RECOVER_DEFAULTS`).
 */
export async function deleteOrResetSystemSettingByAdmin(
  actor: SessionUser,
  input: {
    settingId: "GLOBAL_CONFIG" | "STORAGE_VAULT_CONFIG" | string;
    operation: "DELETE" | "RECOVER_DEFAULTS";
    justification?: string;
  }
): Promise<
  | {
      ok: true;
      recoveredSetting: SystemSettingsRecord | StorageVaultConfigRecord;
    }
  | { ok: false; status: number; message: string }
> {
  if (actor.role !== "SYSTEM_ADMIN" || actor.status !== "ACTIVE") {
    await appendAuditLog({
      userId: actor.uid,
      staffId: actor.employeeId,
      userName: actor.fullName,
      userRole: actor.role,
      officeId: actor.officeId,
      officeName: actor.officeName,
      action: "UNAUTHORIZED_ACCESS_ATTEMPT",
      recordReference: `systemSettings/${input.settingId}`,
      summary: `Blocked unauthorized attempt by ${actor.fullName} (${actor.role}) to ${input.operation} system setting '${input.settingId}'.`,
    });
    return {
      ok: false,
      status: 403,
      message:
        "Forbidden: Only the System Administrator can manage system configuration records.",
    };
  }

  if (input.operation === "DELETE") {
    await appendAuditLog({
      userId: actor.uid,
      staffId: actor.employeeId,
      userName: actor.fullName,
      userRole: actor.role,
      officeId: actor.officeId,
      officeName: actor.officeName,
      action: "UNAUTHORIZED_ACCESS_ATTEMPT",
      recordReference: `systemSettings/${input.settingId}`,
      summary: `Blocked attempt by ${actor.fullName} (SYSTEM_ADMIN) to permanently delete essential system setting '${input.settingId}'.`,
    });
    return {
      ok: false,
      status: 409,
      message: `Conflict: Permanent deletion of essential system configuration record '${input.settingId}' is strictly prohibited. Use 'RECOVER_DEFAULTS' with an audited justification if configuration recovery is required.`,
    };
  }

  if (!input.justification || input.justification.trim().length < 5) {
    return {
      ok: false,
      status: 400,
      message:
        "A justification of at least 5 characters is required for audited configuration recovery.",
    };
  }

  const db = loadDatabaseState();
  const initialSeed = buildInitialDemoDatabase();
  const now = new Date().toISOString();

  if (input.settingId === "GLOBAL_CONFIG") {
    const defaultGlobal: SystemSettingsRecord = {
      ...initialSeed.systemSettings[0]!,
      updatedAt: now,
      updatedBy: actor.uid,
    };
    const beforeGlobal =
      db.systemSettings.find((s) => s.id === "GLOBAL_CONFIG") || null;
    db.systemSettings = [defaultGlobal];
    saveDatabaseState(db);

    await appendAuditLog({
      userId: actor.uid,
      staffId: actor.employeeId,
      userName: actor.fullName,
      userRole: actor.role,
      officeId: actor.officeId,
      officeName: actor.officeName,
      action: "SYSTEM_CONFIG_RECOVERED",
      recordReference: "systemSettings/GLOBAL_CONFIG",
      summary: `Restored GLOBAL_CONFIG to baseline defaults: ${input.justification.trim()}`,
      before: beforeGlobal ? { ...beforeGlobal } : null,
      after: { ...defaultGlobal },
    });

    return { ok: true, recoveredSetting: defaultGlobal };
  }

  if (input.settingId === "STORAGE_VAULT_CONFIG") {
    const defaultStorage: StorageVaultConfigRecord = {
      ...initialSeed.storageVaultConfig!,
      updatedAt: now,
      updatedBy: actor.uid,
    };
    const beforeStorage = db.storageVaultConfig
      ? { ...db.storageVaultConfig }
      : null;
    db.storageVaultConfig = defaultStorage;
    saveDatabaseState(db);

    await appendAuditLog({
      userId: actor.uid,
      staffId: actor.employeeId,
      userName: actor.fullName,
      userRole: actor.role,
      officeId: actor.officeId,
      officeName: actor.officeName,
      action: "SYSTEM_CONFIG_RECOVERED",
      recordReference: "systemSettings/STORAGE_VAULT_CONFIG",
      summary: `Restored STORAGE_VAULT_CONFIG to baseline defaults: ${input.justification.trim()}`,
      before: beforeStorage,
      after: { ...defaultStorage },
    });

    return { ok: true, recoveredSetting: defaultStorage };
  }

  return {
    ok: false,
    status: 404,
    message: `Unknown system setting '${input.settingId}'.`,
  };
}

/**
 * Places or releases a legal, audit, dispute, or investigation hold on a document
 * (SYSTEM_ADMIN or Regional Authorizer).
 */
export async function manageDocumentRetentionHold(
  actor: SessionUser,
  input: {
    documentId: string;
    operation: "PLACE_HOLD" | "RELEASE_HOLD";
    holdType?: RetentionHoldType;
    holdId?: string;
    reason: string;
    referenceNumber?: string | null;
  }
): Promise<
  | { ok: true; document: DocumentRecord }
  | { ok: false; status: number; message: string }
> {
  if (actor.status !== "ACTIVE" || !hasCrossOfficeAccess(actor)) {
    await appendAuditLog({
      userId: actor.uid,
      staffId: actor.employeeId,
      userName: actor.fullName,
      userRole: actor.role,
      officeId: actor.officeId,
      officeName: actor.officeName,
      action: "UNAUTHORIZED_ACCESS_ATTEMPT",
      recordReference: `documents/${input.documentId}/holds`,
      summary: `Blocked unauthorized attempt by ${actor.fullName} (${actor.role}) to ${input.operation} on document ${input.documentId}.`,
    });
    return {
      ok: false,
      status: 403,
      message:
        "Forbidden: Only Regional Authorizers or the System Administrator can place or release retention holds.",
    };
  }

  const db = loadDatabaseState();
  const doc = db.documents.find((d) => d.id === input.documentId);
  if (!doc) {
    return { ok: false, status: 404, message: "Target document not found." };
  }

  const now = new Date().toISOString();
  if (!doc.retentionHolds) {
    doc.retentionHolds = [];
  }

  if (input.operation === "PLACE_HOLD") {
    const holdType: RetentionHoldType = input.holdType || "LEGAL_HOLD";
    const newHold: DocumentRetentionHold = {
      holdId: `hold-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      holdType,
      isActive: true,
      reason: input.reason.trim(),
      referenceNumber: input.referenceNumber || null,
      placedByUserId: actor.uid,
      placedByStaffId: actor.employeeId,
      placedByName: actor.fullName,
      placedAt: now,
      releasedByUserId: null,
      releasedByName: null,
      releasedAt: null,
      releaseJustification: null,
    };
    doc.retentionHolds.unshift(newHold);
    doc.hasActiveHold = true;
    doc.updatedAt = now;
    saveDatabaseState(db);

    await appendAuditLog({
      userId: actor.uid,
      staffId: actor.employeeId,
      userName: actor.fullName,
      userRole: actor.role,
      officeId: actor.officeId,
      officeName: actor.officeName,
      action: "RETENTION_HOLD_PLACED",
      recordReference: `documents/${doc.id}`,
      summary: `Placed ${holdType} (${newHold.holdId}) on ${doc.documentCode}: ${newHold.reason}`,
      after: { holdId: newHold.holdId, holdType, hasActiveHold: true },
    });
    return { ok: true, document: doc };
  }

  // RELEASE_HOLD
  const targetHold = doc.retentionHolds.find(
    (h) => h.isActive && (!input.holdId || h.holdId === input.holdId)
  );
  if (!targetHold) {
    return {
      ok: false,
      status: 404,
      message: "No matching active retention hold found on this document.",
    };
  }

  targetHold.isActive = false;
  targetHold.releasedByUserId = actor.uid;
  targetHold.releasedByName = actor.fullName;
  targetHold.releasedAt = now;
  targetHold.releaseJustification = input.reason.trim();
  doc.hasActiveHold = doc.retentionHolds.some((h) => h.isActive);
  doc.updatedAt = now;
  saveDatabaseState(db);

  await appendAuditLog({
    userId: actor.uid,
    staffId: actor.employeeId,
    userName: actor.fullName,
    userRole: actor.role,
    officeId: actor.officeId,
    officeName: actor.officeName,
    action: "RETENTION_HOLD_RELEASED",
    recordReference: `documents/${doc.id}`,
    summary: `Released ${targetHold.holdType} (${targetHold.holdId}) on ${doc.documentCode}: ${targetHold.releaseJustification}`,
    after: {
      holdId: targetHold.holdId,
      hasActiveHold: doc.hasActiveHold,
    },
  });

  return { ok: true, document: doc };
}

/**
 * Returns office-scoped and role-filtered operational data for the authenticated user.
 * Enforces strict District Office isolation on the backend:
 * - Regional Authorizers (3 designated slots) & System Admin receive cross-office records.
 * - District staff ONLY receive records where `record.officeId === actor.officeId`.
 */
export function getScopedOperationalSnapshot(
  actor: SessionUser,
  requestedOfficeFilter?: string | null
) {
  const db = loadDatabaseState();
  const crossOffice = hasCrossOfficeAccess(actor);

  // If a district employee attempts to request another office's records via query param, reject!
  if (
    requestedOfficeFilter &&
    requestedOfficeFilter !== "ALL" &&
    !canAccessOfficeRecord(actor, requestedOfficeFilter)
  ) {
    throw new Error(
      `FORBIDDEN_OFFICE_ACCESS: Staff assigned to ${actor.officeId} cannot access records belonging to ${requestedOfficeFilter}.`
    );
  }

  const matchesScope = (recordOfficeId: string): boolean => {
    if (!crossOffice) {
      return recordOfficeId === actor.officeId;
    }
    if (requestedOfficeFilter && requestedOfficeFilter !== "ALL") {
      return recordOfficeId === requestedOfficeFilter;
    }
    return true;
  };

  // Incomplete or failed upload intents never appear as valid operational documents
  const isCompletedUpload = (doc: DocumentRecord): boolean => {
    return !doc.uploadStatus || doc.uploadStatus === "COMPLETED";
  };

  const offices = [...db.offices].sort((a, b) => (a.officeType === "REGIONAL" ? -1 : 0) - (b.officeType === "REGIONAL" ? -1 : 0) || (a.displayOrder ?? 999) - (b.displayOrder ?? 999) || a.id.localeCompare(b.id));
  const districtOffices = offices.filter((o) => o.officeType === "DISTRICT");

  const visibleClients = db.clients.filter((c) => matchesScope(c.officeId));
  const visibleGroups = db.groups.filter((g) => matchesScope(g.officeId));
  const visibleLoans = db.loans.filter((l) => matchesScope(l.officeId));
  const visibleDocuments = db.documents.filter(
    (d) =>
      matchesScope(d.officeId) &&
      isCompletedUpload(d) &&
      d.status !== "SOFT_DELETED"
  );
  const allScopedDocumentsIncludingSoftDeleted = db.documents.filter(
    (d) => matchesScope(d.officeId) && isCompletedUpload(d)
  );
  const visibleAuthorizations = db.authorizations.filter((a) =>
    matchesScope(a.officeId)
  );
  const visibleCollections = db.collections.filter((c) => matchesScope(c.officeId));
  const visibleReceipts = db.receipts.filter((r) => matchesScope(r.officeId));
  const visibleFieldVisits = db.fieldVisits.filter((f) => matchesScope(f.officeId));
  const visibleRepaymentSchedules = db.repaymentSchedules.filter((r) =>
    matchesScope(r.officeId)
  );

  const scopedStaffCount = crossOffice
    ? db.users.filter((u) =>
        requestedOfficeFilter && requestedOfficeFilter !== "ALL"
          ? u.officeId === requestedOfficeFilter
          : true
      ).length
    : db.users.filter((u) => u.officeId === actor.officeId).length;

  const visibleStaff = crossOffice
    ? db.users.filter((u) =>
        requestedOfficeFilter && requestedOfficeFilter !== "ALL"
          ? u.officeId === requestedOfficeFilter
          : true
      )
    : canViewStaffRoster(actor)
    ? db.users.filter((u) => u.officeId === actor.officeId)
    : db.users.filter((u) => u.uid === actor.uid);

  const regionalAuthorizers = db.users
    .filter((u) => u.role === "REGIONAL_AUTHORIZER" && u.isRegionalAuthorizer)
    .sort((a, b) => (a.authorizerSlot || 99) - (b.authorizerSlot || 99));

  const visibleAuditLogs = crossOffice
    ? db.auditLogs.filter((log) =>
        requestedOfficeFilter && requestedOfficeFilter !== "ALL"
          ? log.officeId === requestedOfficeFilter
          : true
      )
    : db.auditLogs.filter(
        (log) => log.officeId === actor.officeId || log.userId === actor.uid
      );
  // Keep the dashboard payload light: newest 2,000 events (full ledger stays on disk).
  const cappedAuditLogs = [...visibleAuditLogs]
    .sort((a, b) => String(b.timestamp).localeCompare(String(a.timestamp)))
    .slice(0, 2000);

  const visibleNotifications = db.notifications.filter((n) => {
    if (crossOffice) return true;
    return (
      n.recipientUserId === actor.uid ||
      n.recipientUserId === "ALL_OFFICE" ||
      n.officeId === actor.officeId
    );
  });

  const visibleAnnouncements = db.announcements.filter(
    (a) =>
      a.targetOfficeId === "ALL" ||
      a.targetOfficeId === actor.officeId ||
      a.officeId === actor.officeId ||
      crossOffice
  );

  const activeLoans = visibleLoans.filter((l) => l.status === "ACTIVE");
  const outstandingPortfolioGhs = activeLoans.reduce(
    (sum, l) => sum + l.outstandingBalanceGhs,
    0
  );
  const totalCollectionsGhs = visibleCollections.reduce(
    (sum, c) => sum + c.amountGhs,
    0
  );

  const globalConfig =
    db.systemSettings.find((s) => s.id === "GLOBAL_CONFIG") ||
    db.systemSettings[0]!;

  return {
    scopeMode: crossOffice
      ? ("REGIONAL_WIDE" as const)
      : ("DISTRICT_ISOLATED" as const),
    effectiveOfficeFilter: crossOffice
      ? requestedOfficeFilter || "ALL"
      : actor.officeId,
    metrics: {
      totalRegisteredClients: visibleClients.length,
      numberOfDistrictOffices: districtOffices.length,
      totalRegisteredStaff: scopedStaffCount,
      totalUploadedDocuments: visibleDocuments.length,
      pendingDocumentAuthorizations: visibleDocuments.filter(
        (d) => isPendingReviewStatus(d.status) || d.status === "CORRECTION_REQUESTED"
      ).length,
      approvedDocuments: visibleDocuments.filter((d) => d.status === "APPROVED")
        .length,
      activeLoansCount: activeLoans.length,
      outstandingLoanPortfolioGhs: outstandingPortfolioGhs,
      collectionsRecordedGhs: totalCollectionsGhs,
      collectionsCount: visibleCollections.length,
    },
    offices,
    regionalAuthorizers,
    users: visibleStaff,
    roles: db.roles,
    clients: visibleClients,
    groups: visibleGroups,
    loans: visibleLoans,
    loanProducts: db.loanProducts,
    documents: allScopedDocumentsIncludingSoftDeleted,
    authorizations: visibleAuthorizations,
    repaymentSchedules: visibleRepaymentSchedules,
    collections: visibleCollections,
    receipts: visibleReceipts,
    fieldVisits: visibleFieldVisits,
    announcements: visibleAnnouncements,
    notifications: visibleNotifications,
    auditLogs: cappedAuditLogs,
    systemSettings: globalConfig,
  };
}


/** System Administrator: set the display order of district offices in the organisational structure. */
export async function reorderOfficesByAdmin(actor: SessionUser, orderedIds: string[]) {
  if (actor.role !== "SYSTEM_ADMIN") {
    return { ok: false as const, status: 403, message: "Only the System Administrator can rearrange offices." };
  }
  const db = loadDatabaseState();
  const ids = orderedIds.filter((id) => db.offices.some((o) => o.id === id));
  const before = db.offices.filter((o) => o.officeType === "DISTRICT").sort((a, b) => (a.displayOrder ?? 999) - (b.displayOrder ?? 999) || a.id.localeCompare(b.id)).map((o) => o.officeName);
  ids.forEach((id, i) => {
    const o = db.offices.find((x) => x.id === id)!;
    o.displayOrder = i + 1;
  });
  saveDatabaseState(db);
  const after = ids.map((id) => db.offices.find((o) => o.id === id)!.officeName);
  await appendAuditLog({
    userId: actor.uid, staffId: actor.employeeId, userName: actor.fullName, userRole: actor.role,
    officeId: actor.officeId, officeName: actor.officeName, action: "OFFICE_UPDATED",
    recordReference: "offices/order",
    summary: `${actor.fullName} rearranged the district offices: ${after.join(" → ")}.`,
    before: { order: before }, after: { order: after },
  });
  return { ok: true as const };
}


/**
 * One-time clean-up run when the server starts:
 *  - Early test uploads kept the whole file inside the database (fileContentBase64), which made
 *    grims-store.json about 60 MB. Those files are moved into the document vault (Google Drive)
 *    and removed from the database.
 *  - Real uploads were wrongly marked as demo data; they are marked as real.
 */
export async function migrateStoreOnStartup() {
  const { writeToLocalVault } = await import("./storage/local-vault");
  const db = loadDatabaseState();
  let moved = 0, relabelled = 0;
  for (const raw of db.documents as unknown as Array<Record<string, unknown>>) {
    const b64 = raw.fileContentBase64;
    if (typeof b64 === "string" && b64.length > 0) {
      try {
        const buf = Buffer.from(b64, "base64");
        const name = String(raw.fileName || raw.id || "file");
        const ext = (name.match(/\.[A-Za-z0-9]{1,6}$/) || [""])[0].toLowerCase();
        const stored = writeToLocalVault(`GRIMS_RECOVERED_UPLOADS/${String(raw.id)}${ext}`, buf);
        raw.storageProvider = "LOCAL_VAULT";
        raw.storageFileId = stored.storageFileId;
        raw.storageFolderId = stored.storageFolderId;
        raw.storagePath = stored.storagePath;
        raw.checksumSha256 = stored.checksumSha256;
        raw.fileSizeBytes = buf.length;
        raw.uploadStatus = "COMPLETED";
        delete raw.fileContentBase64;
        moved++;
      } catch (e) {
        console.warn(`[GRIMS] Could not move ${String(raw.id)} into the vault:`, e);
      }
    }
    if (raw.isDemoData === true && raw.storageProvider === "LOCAL_VAULT" && raw.storageFileId) {
      raw.isDemoData = false;
      relabelled++;
    }
  }
  // --- Remove the Stage One sample data (demo clients, loans, collections, test accounts, seed documents)
  const dbAny = db as unknown as Record<string, Array<Record<string, unknown>>>;
  const removed: Record<string, number> = {};
  for (const key of ["clients", "groups", "loans", "repaymentSchedules", "collections", "receipts", "fieldVisits", "announcements", "notifications"]) {
    const list = dbAny[key];
    if (!Array.isArray(list)) continue;
    const keep = list.filter((r) => r.isDemoData !== true);
    if (keep.length !== list.length) { removed[key] = list.length - keep.length; dbAny[key] = keep; }
  }
  const seedDocIds = new Set(db.documents.filter((d) => (d as unknown as Record<string, unknown>).storageProvider === "LEGACY_SEED").map((d) => d.id));
  if (seedDocIds.size) {
    db.documents = db.documents.filter((d) => !seedDocIds.has(d.id));
    removed.sampleDocuments = seedDocIds.size;
  }
  const auths = dbAny.authorizations || [];
  const keptAuths = auths.filter((a) => !seedDocIds.has(String(a.documentId)));
  if (keptAuths.length !== auths.length) removed.sampleAuthorizations = auths.length - keptAuths.length;
  for (const a of keptAuths) a.isDemoData = false;
  dbAny.authorizations = keptAuths;
  // test accounts from the demo build (all suspended); real staff are never flagged as demo
  const demoUsers = db.users.filter((u) => u.isDemoData === true && u.status !== "ACTIVE");
  if (demoUsers.length) {
    const ids = new Set(demoUsers.map((u) => u.uid));
    db.users = db.users.filter((u) => !ids.has(u.uid));
    for (const o of db.offices) {
      o.staffMembers = (o.staffMembers || []).filter((id) => !ids.has(id));
      o.staffCount = db.users.filter((u) => u.officeId === o.id).length;
      if (o.officeAdministratorId && ids.has(o.officeAdministratorId)) { o.officeAdministratorId = null; o.officeAdministratorName = "To be assigned"; }
    }
    const vault = loadAuthVault();
    for (const id of ids) delete vault.passwordHashesByUid[id];
    saveAuthVault(vault);
    removed.testAccounts = demoUsers.length;
  }
  for (const o of db.offices) if (o.isDemoData) { o.isDemoData = false; relabelled++; }
  const anyRemoved = Object.keys(removed).length > 0;
  if (moved || relabelled || anyRemoved) {
    saveDatabaseState(db);
    console.log(`[GRIMS] Clean-up: moved ${moved} embedded file(s) into the vault; relabelled ${relabelled} record(s) as real; removed sample data ${JSON.stringify(removed)}.`);
  }
  if (anyRemoved) {
    await appendAuditLog({
      userId: "system", staffId: "SYSTEM", userName: "GRIMS (system clean-up)", userRole: "SYSTEM_ADMIN",
      officeId: "REG-HQ", officeName: "Head Office", action: "OFFICE_UPDATED",
      recordReference: "system/sample-data",
      summary: `Removed Stage One sample data: ${Object.entries(removed).map(([k, n]) => `${n} ${k}`).join(", ")}.`,
    });
  }
}
