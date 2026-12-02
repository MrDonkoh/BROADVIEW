/**
 * BROADVIEW tenant office management — a port of GRIMS's office CRUD
 * (src/lib/server/db.ts's createOrUpdateOfficeByAdmin), keeping the same
 * flat hierarchy actually in use: one REGIONAL head office, any number of
 * DISTRICT offices under it. Staff counts are derived via COUNT rather
 * than porting GRIMS's denormalized staffMembers[] array.
 */
import { randomBytes } from "crypto";
import { asc, count, eq } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type { SessionUser } from "@/types/database";
import { canAccessOfficeRecord } from "@/lib/server/rbac";
import { canManageOffices } from "@/lib/tenant/staff";
import * as tenantSchema from "../../../db/tenant-schema/schema";
import { auditLogs, offices, users } from "../../../db/tenant-schema/schema";

type TenantDb = NodePgDatabase<typeof tenantSchema>;
export type OfficeRow = typeof offices.$inferSelect;

function genId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${randomBytes(3).toString("hex")}`;
}

export async function listOfficesForTenant(db: TenantDb, user: SessionUser) {
  const rows = await db.select().from(offices).orderBy(asc(offices.displayOrder), asc(offices.officeName));
  const counts = await db.select({ officeId: users.officeId, n: count() }).from(users).groupBy(users.officeId);
  const countByOffice = new Map(counts.map((c) => [c.officeId, Number(c.n)]));

  const visible = rows.filter((o) => canAccessOfficeRecord(user, o.id));
  return {
    total: visible.length,
    items: visible.map((office) => ({ office, staffCount: countByOffice.get(office.id) ?? 0 })),
  };
}

export interface CreateOfficeInput {
  officeName: string;
  officeCode: string;
  location: string;
  contactPhone?: string | null;
  officeAdministratorId?: string | null;
}

export type CreateOfficeResult = { ok: true; office: OfficeRow } | { ok: false; status: number; message: string };

export async function createOffice(db: TenantDb, user: SessionUser, input: CreateOfficeInput): Promise<CreateOfficeResult> {
  if (!canManageOffices(user)) return { ok: false, status: 403, message: "Your role cannot create offices." };

  const officeName = (input.officeName || "").trim();
  const officeCode = (input.officeCode || "").trim().toUpperCase();
  const location = (input.location || "").trim();
  if (!officeName || !officeCode || !location) {
    return { ok: false, status: 400, message: "Office name, code and location are required." };
  }

  const [existingCode] = await db.select().from(offices).where(eq(offices.officeCode, officeCode)).limit(1);
  if (existingCode) return { ok: false, status: 409, message: `Office code '${officeCode}' is already in use.` };

  const [hq] = await db.select().from(offices).where(eq(offices.officeType, "HEAD_OFFICE")).limit(1);

  let adminName: string | null = null;
  if (input.officeAdministratorId) {
    const [admin] = await db.select().from(users).where(eq(users.id, input.officeAdministratorId)).limit(1);
    adminName = admin?.fullName ?? null;
  }

  const [office] = await db
    .insert(offices)
    .values({
      id: genId("off"),
      officeName,
      officeType: "DISTRICT",
      officeCode,
      location,
      parentOfficeId: hq?.id ?? null,
      officeAdministratorId: input.officeAdministratorId || null,
      officeAdministratorName: adminName,
      officeStatus: "ACTIVE",
      contactPhone: input.contactPhone || null,
      createdBy: user.uid,
    })
    .returning();

  await db.insert(auditLogs).values({
    id: genId("audit"),
    actorId: user.uid,
    actionType: "OFFICE_CREATED",
    targetType: "office",
    targetId: office.id,
    detail: { officeName, officeCode },
    createdAt: new Date(),
  });

  return { ok: true, office };
}

export interface UpdateOfficeInput {
  officeName?: string;
  location?: string;
  contactPhone?: string | null;
  officeStatus?: "ACTIVE" | "INACTIVE" | "MAINTENANCE";
  officeAdministratorId?: string | null;
}

export type UpdateOfficeResult = { ok: true; office: OfficeRow } | { ok: false; status: number; message: string };

export async function updateOffice(
  db: TenantDb,
  user: SessionUser,
  officeId: string,
  input: UpdateOfficeInput
): Promise<UpdateOfficeResult> {
  if (!canManageOffices(user)) return { ok: false, status: 403, message: "Your role cannot edit offices." };
  const [existing] = await db.select().from(offices).where(eq(offices.id, officeId)).limit(1);
  if (!existing) return { ok: false, status: 404, message: "Office not found." };

  const patch: Record<string, unknown> = { updatedAt: new Date() };
  if (input.officeName !== undefined && input.officeName.trim()) patch.officeName = input.officeName.trim();
  if (input.location !== undefined && input.location.trim()) patch.location = input.location.trim();
  if (input.contactPhone !== undefined) patch.contactPhone = input.contactPhone;
  if (input.officeStatus !== undefined) patch.officeStatus = input.officeStatus;
  if (input.officeAdministratorId !== undefined) {
    if (input.officeAdministratorId) {
      const [admin] = await db.select().from(users).where(eq(users.id, input.officeAdministratorId)).limit(1);
      if (!admin) return { ok: false, status: 404, message: "Administrator not found." };
      patch.officeAdministratorId = admin.id;
      patch.officeAdministratorName = admin.fullName;
    } else {
      patch.officeAdministratorId = null;
      patch.officeAdministratorName = null;
    }
  }

  const [office] = await db.update(offices).set(patch).where(eq(offices.id, officeId)).returning();

  // Keep users.officeName in sync — same denormalized-name convention clients.ts/ledger.ts already rely on.
  if (patch.officeName) {
    await db.update(users).set({ officeName: office.officeName }).where(eq(users.officeId, officeId));
  }

  await db.insert(auditLogs).values({
    id: genId("audit"),
    actorId: user.uid,
    actionType: "OFFICE_UPDATED",
    targetType: "office",
    targetId: office.id,
    detail: { fields: Object.keys(patch) },
    createdAt: new Date(),
  });

  return { ok: true, office };
}
