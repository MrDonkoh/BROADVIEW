/**
 * BROADVIEW tenant staff management — a slimmed port of GRIMS's role
 * matrix (src/lib/firebase/identity-mapping.ts's ROLE_DEFINITIONS) and
 * staff lifecycle (src/lib/server/db.ts's createStaffAccountByAdmin /
 * updateStaffAccountByAdmin / resetStaffPasswordByAdmin /
 * deleteStaffAccountByAdmin). GRIMS's separate JSON-backed custom-roles
 * system and Firebase Auth mirroring are deliberately NOT ported — this
 * tenant stores passwordHash directly in Postgres already.
 */
import { randomBytes } from "crypto";
import { asc, eq } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type { AuthorizerSlot, RoleId, SessionUser } from "@/types/database";
import { canAccessOfficeRecord } from "@/lib/server/rbac";
import { generateTemporaryPassword, hashPasswordScrypt, verifyPasswordScrypt } from "@/lib/server/crypto-auth";
import * as tenantSchema from "../../../db/tenant-schema/schema";
import { auditLogs, offices, users } from "../../../db/tenant-schema/schema";

type TenantDb = NodePgDatabase<typeof tenantSchema>;
export type StaffRow = typeof users.$inferSelect;
export type SafeStaffRow = Omit<StaffRow, "passwordHash">;

/** Strips the scrypt hash before a staff row crosses the API boundary — never send this to a client. */
export function toSafeStaff(row: StaffRow): SafeStaffRow {
  const { passwordHash, ...safe } = row;
  return safe;
}

function genId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${randomBytes(3).toString("hex")}`;
}

/**
 * Direct port of GRIMS's ROLE_DEFINITIONS permission flags. Custom roles
 * (per-module UI visibility) and KPI/scorecard role-gating are explicitly
 * out of scope — this is the built-in 8-role matrix only.
 */
export interface RolePermissions {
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
  // Phase 4 loan-origination approval chain (see src/lib/tenant/ledger.ts's
  // VALID_TRANSITIONS): office-level review of a freshly-applied loan, and
  // final Regional Authorizer sign-off before disbursement.
  canReviewLoanOrigination: boolean;
  canAuthorizeLoanOrigination: boolean;
  // Phase 4 GL export (separate workstream) — reserved for the accounting
  // reports module, not used elsewhere in this file yet.
  canViewAccountingReports: boolean;
}

export const ROLE_PERMISSIONS: Record<RoleId, RolePermissions> = {
  SYSTEM_ADMIN: {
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
    canReviewLoanOrigination: true,
    canAuthorizeLoanOrigination: true,
    canViewAccountingReports: true,
  },
  REGIONAL_AUTHORIZER: {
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
    canReviewLoanOrigination: true,
    canAuthorizeLoanOrigination: true,
    canViewAccountingReports: true,
  },
  DISTRICT_ADMIN: {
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
    canReviewLoanOrigination: true,
    canAuthorizeLoanOrigination: false,
    canViewAccountingReports: false,
  },
  REGIONAL_MONITORING_OFFICER: {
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
    canReviewLoanOrigination: false,
    canAuthorizeLoanOrigination: false,
    canViewAccountingReports: false,
  },
  ACCOUNTS_OFFICER: {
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
    canReviewLoanOrigination: false,
    canAuthorizeLoanOrigination: false,
    canViewAccountingReports: false,
  },
  DISTRICT_OFFICER: {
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
    canReviewLoanOrigination: false,
    canAuthorizeLoanOrigination: false,
    canViewAccountingReports: false,
  },
  FIELD_OFFICER: {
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
    canReviewLoanOrigination: false,
    canAuthorizeLoanOrigination: false,
    canViewAccountingReports: false,
  },
  READ_ONLY_STAFF: {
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
    canReviewLoanOrigination: false,
    canAuthorizeLoanOrigination: false,
    canViewAccountingReports: false,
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

function isValidRoleId(role: unknown): role is RoleId {
  return typeof role === "string" && (VALID_ROLE_IDS as string[]).includes(role);
}

export const canManageStaff = (user: SessionUser) =>
  user.status === "ACTIVE" && ROLE_PERMISSIONS[user.role].canManageStaff;
export const canManageOffices = (user: SessionUser) =>
  user.status === "ACTIVE" && ROLE_PERMISSIONS[user.role].canManageOffices;
export const canAuthorizeDocuments = (user: SessionUser) =>
  user.status === "ACTIVE" && ROLE_PERMISSIONS[user.role].canAuthorizeDocuments;

export interface ListStaffFilters {
  q?: string | null;
  officeId?: string | null;
  status?: string | null; // ACTIVE | SUSPENDED | LOCKED | ALL
}

export async function listStaffForTenant(db: TenantDb, user: SessionUser, filters: ListStaffFilters) {
  const rows = await db
    .select({ staff: users, office: offices })
    .from(users)
    .innerJoin(offices, eq(users.officeId, offices.id))
    .orderBy(asc(users.fullName));

  const q = (filters.q || "").trim().toLowerCase();
  const out: Array<{ staff: StaffRow; office: typeof offices.$inferSelect }> = [];
  for (const row of rows) {
    if (!canAccessOfficeRecord(user, row.staff.officeId ?? "")) continue;
    if (filters.officeId && filters.officeId !== "ALL" && row.staff.officeId !== filters.officeId) continue;
    if (filters.status && filters.status !== "ALL" && row.staff.status !== filters.status) continue;
    if (q) {
      const hay = `${row.staff.fullName} ${row.staff.username} ${row.staff.employeeId} ${row.staff.position || ""}`.toLowerCase();
      if (!hay.includes(q)) continue;
    }
    out.push(row);
  }
  return { total: out.length, items: out.map((row) => ({ ...row, staff: toSafeStaff(row.staff) })) };
}

export interface CreateStaffInput {
  username: string;
  fullName: string;
  employeeId: string;
  officeId: string;
  position: string;
  role: RoleId;
  authorizerSlot?: AuthorizerSlot | null;
}

export type CreateStaffResult =
  | { ok: true; staff: StaffRow; temporaryPassword: string }
  | { ok: false; status: number; message: string };

export async function createStaffAccount(db: TenantDb, actor: SessionUser, input: CreateStaffInput): Promise<CreateStaffResult> {
  if (!canManageStaff(actor)) {
    return { ok: false, status: 403, message: "Your role cannot create staff accounts." };
  }

  const username = (input.username || "").trim().toLowerCase();
  if (!/^[a-z0-9._-]{3,40}$/.test(username)) {
    return { ok: false, status: 400, message: "Username must be 3–40 characters using lowercase letters, numbers, dots, hyphens or underscores." };
  }
  const fullName = (input.fullName || "").trim();
  const employeeId = (input.employeeId || "").trim().toUpperCase();
  const position = (input.position || "").trim();
  if (!fullName || !employeeId || !position || !input.officeId) {
    return { ok: false, status: 400, message: "Full name, Employee ID, office and position are required." };
  }
  if (!isValidRoleId(input.role)) {
    return { ok: false, status: 400, message: `Invalid role '${String(input.role)}'.` };
  }

  const [existingUsername] = await db.select().from(users).where(eq(users.username, username)).limit(1);
  if (existingUsername) return { ok: false, status: 409, message: `Username '${username}' is already assigned.` };

  const [office] = await db.select().from(offices).where(eq(offices.id, input.officeId)).limit(1);
  if (!office) return { ok: false, status: 404, message: `Office '${input.officeId}' does not exist.` };
  if (!canAccessOfficeRecord(actor, office.id)) {
    return { ok: false, status: 403, message: "You cannot assign staff to an office outside your scope." };
  }

  let authorizerSlot: AuthorizerSlot | null = null;
  if (input.role === "REGIONAL_AUTHORIZER") {
    const requestedSlot = (input.authorizerSlot ?? 1) as AuthorizerSlot;
    if (![1, 2, 3].includes(requestedSlot)) {
      return { ok: false, status: 400, message: "Regional authorizer slot must be 1, 2 or 3." };
    }
    const existingSlotHolders = await db.select().from(users).where(eq(users.role, "REGIONAL_AUTHORIZER"));
    const taken = existingSlotHolders.some((u) => u.authorizerSlot === requestedSlot && u.status === "ACTIVE");
    if (taken) {
      return { ok: false, status: 409, message: `Regional authorizer slot ${requestedSlot} is already held by an active staff member.` };
    }
    authorizerSlot = requestedSlot;
  }

  const temporaryPassword = generateTemporaryPassword();
  const [staff] = await db
    .insert(users)
    .values({
      id: genId("usr"),
      username,
      passwordHash: hashPasswordScrypt(temporaryPassword),
      fullName,
      employeeId,
      officeId: office.id,
      officeName: office.officeName,
      position,
      role: input.role,
      status: "ACTIVE",
      isRegionalAuthorizer: input.role === "REGIONAL_AUTHORIZER",
      authorizerSlot,
      authorizerTitle: authorizerSlot ? `Regional Authorizer ${authorizerSlot} — ${position}` : null,
      mustChangePassword: true,
      createdBy: actor.uid,
    })
    .returning();

  await db.insert(auditLogs).values({
    id: genId("audit"),
    actorId: actor.uid,
    actionType: "STAFF_ACCOUNT_CREATED",
    targetType: "staff",
    targetId: staff.id,
    detail: { username, employeeId, officeId: office.id, role: input.role },
    createdAt: new Date(),
  });

  return { ok: true, staff, temporaryPassword };
}

export interface UpdateStaffInput {
  role?: RoleId;
  officeId?: string;
  position?: string;
  status?: "ACTIVE" | "SUSPENDED" | "LOCKED";
  authorizerSlot?: AuthorizerSlot | null;
}

export type UpdateStaffResult = { ok: true; staff: StaffRow } | { ok: false; status: number; message: string };

export async function updateStaffAccount(
  db: TenantDb,
  actor: SessionUser,
  staffId: string,
  input: UpdateStaffInput
): Promise<UpdateStaffResult> {
  if (!canManageStaff(actor)) return { ok: false, status: 403, message: "Your role cannot edit staff accounts." };
  if (actor.uid === staffId && (input.role || input.officeId || input.status)) {
    return { ok: false, status: 400, message: "You cannot change your own role, office or status." };
  }

  const [existing] = await db.select().from(users).where(eq(users.id, staffId)).limit(1);
  if (!existing) return { ok: false, status: 404, message: "Staff account not found." };
  if (!canAccessOfficeRecord(actor, existing.officeId ?? "")) {
    return { ok: false, status: 404, message: "Staff account not found in your office scope." };
  }

  if (existing.role === "SYSTEM_ADMIN" && existing.status === "ACTIVE" && input.status && input.status !== "ACTIVE") {
    const otherActiveAdmins = await db.select().from(users).where(eq(users.role, "SYSTEM_ADMIN"));
    const remaining = otherActiveAdmins.filter((u) => u.id !== staffId && u.status === "ACTIVE").length;
    if (remaining === 0) {
      return { ok: false, status: 409, message: "This is the last active System Administrator and cannot be suspended." };
    }
  }

  const patch: Record<string, unknown> = {};
  if (input.position !== undefined) patch.position = input.position.trim() || existing.position;
  if (input.status !== undefined) patch.status = input.status;

  if (input.role !== undefined) {
    if (!isValidRoleId(input.role)) return { ok: false, status: 400, message: `Invalid role '${String(input.role)}'.` };
    patch.role = input.role;
    if (input.role === "REGIONAL_AUTHORIZER") {
      const requestedSlot = (input.authorizerSlot ?? existing.authorizerSlot ?? 1) as AuthorizerSlot;
      if (![1, 2, 3].includes(requestedSlot)) {
        return { ok: false, status: 400, message: "Regional authorizer slot must be 1, 2 or 3." };
      }
      const holders = await db.select().from(users).where(eq(users.role, "REGIONAL_AUTHORIZER"));
      const taken = holders.some((u) => u.id !== staffId && u.authorizerSlot === requestedSlot && u.status === "ACTIVE");
      if (taken) return { ok: false, status: 409, message: `Regional authorizer slot ${requestedSlot} is already held.` };
      patch.isRegionalAuthorizer = true;
      patch.authorizerSlot = requestedSlot;
      patch.authorizerTitle = `Regional Authorizer ${requestedSlot} — ${input.position || existing.position}`;
    } else {
      patch.isRegionalAuthorizer = false;
      patch.authorizerSlot = null;
      patch.authorizerTitle = null;
    }
  }

  if (input.officeId !== undefined) {
    const [office] = await db.select().from(offices).where(eq(offices.id, input.officeId)).limit(1);
    if (!office) return { ok: false, status: 404, message: `Office '${input.officeId}' does not exist.` };
    if (!canAccessOfficeRecord(actor, office.id)) {
      return { ok: false, status: 403, message: "You cannot reassign staff to an office outside your scope." };
    }
    patch.officeId = office.id;
    patch.officeName = office.officeName;
  }

  if (Object.keys(patch).length === 0) return { ok: true, staff: existing };
  const [staff] = await db.update(users).set(patch).where(eq(users.id, staffId)).returning();

  await db.insert(auditLogs).values({
    id: genId("audit"),
    actorId: actor.uid,
    actionType: "STAFF_ACCOUNT_UPDATED",
    targetType: "staff",
    targetId: staff.id,
    detail: { fields: Object.keys(patch) },
    createdAt: new Date(),
  });

  return { ok: true, staff };
}

export type ResetPasswordResult =
  | { ok: true; staff: StaffRow; temporaryPassword: string }
  | { ok: false; status: number; message: string };

export async function resetStaffPassword(db: TenantDb, actor: SessionUser, staffId: string): Promise<ResetPasswordResult> {
  if (!canManageStaff(actor)) return { ok: false, status: 403, message: "Your role cannot reset staff passwords." };
  const [existing] = await db.select().from(users).where(eq(users.id, staffId)).limit(1);
  if (!existing) return { ok: false, status: 404, message: "Staff account not found." };
  if (!canAccessOfficeRecord(actor, existing.officeId ?? "")) {
    return { ok: false, status: 404, message: "Staff account not found in your office scope." };
  }

  const temporaryPassword = generateTemporaryPassword();
  const [staff] = await db
    .update(users)
    .set({ passwordHash: hashPasswordScrypt(temporaryPassword), mustChangePassword: true, passwordChangedAt: null })
    .where(eq(users.id, staffId))
    .returning();

  await db.insert(auditLogs).values({
    id: genId("audit"),
    actorId: actor.uid,
    actionType: "STAFF_PASSWORD_RESET",
    targetType: "staff",
    targetId: staff.id,
    detail: {},
    createdAt: new Date(),
  });

  return { ok: true, staff, temporaryPassword };
}

export type ChangeOwnPasswordResult = { ok: true; staff: StaffRow } | { ok: false; status: number; message: string };

/**
 * Self-service password change — the tenant-Postgres equivalent of the
 * legacy JSON-store's changeUserPassword(), used both for a voluntary
 * change and to clear a temporary password's mustChangePassword flag
 * (hence no canManageStaff gate: any active user may change their own
 * password, that's the whole point).
 */
export async function changeOwnPassword(
  db: TenantDb,
  uid: string,
  currentPassword: string,
  newPassword: string
): Promise<ChangeOwnPasswordResult> {
  const [existing] = await db.select().from(users).where(eq(users.id, uid)).limit(1);
  if (!existing || existing.status !== "ACTIVE") {
    return { ok: false, status: 400, message: "Active staff account not found." };
  }
  if (!verifyPasswordScrypt(currentPassword, existing.passwordHash)) {
    return { ok: false, status: 400, message: "Current password verification failed." };
  }
  if (newPassword.length < 8) {
    return { ok: false, status: 400, message: "New password must be at least 8 characters long." };
  }
  if (newPassword === currentPassword) {
    return { ok: false, status: 400, message: "New password must differ from your temporary or current password." };
  }
  if (!/[A-Z]/.test(newPassword) || !/[a-z]/.test(newPassword) || !/[0-9]/.test(newPassword)) {
    return { ok: false, status: 400, message: "New password must include uppercase, lowercase, and numeric characters." };
  }

  const now = new Date();
  const [staff] = await db
    .update(users)
    .set({ passwordHash: hashPasswordScrypt(newPassword), mustChangePassword: false, passwordChangedAt: now, updatedAt: now })
    .where(eq(users.id, uid))
    .returning();

  await db.insert(auditLogs).values({
    id: genId("audit"),
    actorId: uid,
    actionType: "PASSWORD_CHANGED",
    targetType: "staff",
    targetId: uid,
    detail: { mustChangePasswordCleared: true },
    createdAt: now,
  });

  return { ok: true, staff };
}

export type DeactivateStaffResult = { ok: true; staff: StaffRow } | { ok: false; status: number; message: string };

/** "Deactivate" sets status to SUSPENDED (AccountStatus has no INACTIVE) rather than a hard delete — history stays attributable. */
export async function deactivateStaffAccount(db: TenantDb, actor: SessionUser, staffId: string): Promise<DeactivateStaffResult> {
  if (!canManageStaff(actor)) return { ok: false, status: 403, message: "Your role cannot deactivate staff accounts." };
  if (actor.uid === staffId) return { ok: false, status: 400, message: "You cannot deactivate your own account." };

  const [existing] = await db.select().from(users).where(eq(users.id, staffId)).limit(1);
  if (!existing) return { ok: false, status: 404, message: "Staff account not found." };
  if (!canAccessOfficeRecord(actor, existing.officeId ?? "")) {
    return { ok: false, status: 404, message: "Staff account not found in your office scope." };
  }

  if (existing.role === "SYSTEM_ADMIN" && existing.status === "ACTIVE") {
    const admins = await db.select().from(users).where(eq(users.role, "SYSTEM_ADMIN"));
    const remaining = admins.filter((u) => u.id !== staffId && u.status === "ACTIVE").length;
    if (remaining === 0) {
      return { ok: false, status: 409, message: "This is the last active System Administrator and cannot be deactivated." };
    }
  }

  const [staff] = await db.update(users).set({ status: "SUSPENDED" }).where(eq(users.id, staffId)).returning();

  await db.insert(auditLogs).values({
    id: genId("audit"),
    actorId: actor.uid,
    actionType: "STAFF_ACCOUNT_DEACTIVATED",
    targetType: "staff",
    targetId: staff.id,
    detail: {},
    createdAt: new Date(),
  });

  return { ok: true, staff };
}
