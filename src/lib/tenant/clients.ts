/**
 * BROADVIEW tenant client management — the normalized `clients` table this
 * schema introduces (an improvement over GRIMS's legacy model, which embeds
 * client fields on every loan row instead of having a client entity at
 * all). Nothing here is a port of legacy code; it didn't exist to port.
 */
import { randomBytes } from "crypto";
import { asc, eq } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type { SessionUser } from "@/types/database";
import { canAccessOfficeRecord, hasCrossOfficeAccess } from "@/lib/server/rbac";
import * as tenantSchema from "../../../db/tenant-schema/schema";
import { auditLogs, clients, groups, loanProducts, offices } from "../../../db/tenant-schema/schema";

type TenantDb = NodePgDatabase<typeof tenantSchema>;
export type ClientRow = typeof clients.$inferSelect;

function genId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${randomBytes(3).toString("hex")}`;
}

function genClientCode(): string {
  return `CLI-${Date.now().toString(36).toUpperCase()}`;
}

export interface ListClientsFilters {
  q?: string | null;
  officeId?: string | null;
  groupId?: string | null;
  status?: string | null; // ACTIVE | INACTIVE | PENDING_VERIFICATION | ALL
  limit?: number;
}

export async function listClientsForTenant(db: TenantDb, user: SessionUser, filters: ListClientsFilters) {
  const rows = await db
    .select({ client: clients, office: offices, group: groups })
    .from(clients)
    .innerJoin(offices, eq(clients.officeId, offices.id))
    .leftJoin(groups, eq(clients.groupId, groups.id))
    .orderBy(asc(clients.fullName));

  const q = (filters.q || "").trim().toLowerCase();
  const out: Array<{ client: ClientRow; office: typeof offices.$inferSelect; group: typeof groups.$inferSelect | null }> = [];

  for (const row of rows) {
    if (!canAccessOfficeRecord(user, row.client.officeId)) continue;
    if (filters.officeId && filters.officeId !== "ALL" && row.client.officeId !== filters.officeId) continue;
    if (filters.groupId && row.client.groupId !== filters.groupId) continue;
    if (filters.status && filters.status !== "ALL" && row.client.status !== filters.status) continue;
    if (q) {
      const hay = `${row.client.clientCode} ${row.client.fullName} ${row.client.phone} ${row.client.location || ""}`.toLowerCase();
      if (!hay.includes(q)) continue;
    }
    out.push(row);
  }

  return { total: out.length, items: out.slice(0, filters.limit ?? 200) };
}

export async function getClientDetail(db: TenantDb, user: SessionUser, clientId: string) {
  const [row] = await db
    .select({ client: clients, office: offices, group: groups })
    .from(clients)
    .innerJoin(offices, eq(clients.officeId, offices.id))
    .leftJoin(groups, eq(clients.groupId, groups.id))
    .where(eq(clients.id, clientId))
    .limit(1);
  if (!row) return null;
  if (!canAccessOfficeRecord(user, row.client.officeId)) return null;
  return row;
}

export interface CreateClientInput {
  fullName: string;
  phone: string;
  officeId?: string | null; // only honored for cross-office users
  contactPerson?: string | null;
  gender?: string | null;
  ghanaCardNumberMasked?: string | null;
  tradeSector?: string | null;
  guarantorName?: string | null;
  guarantorPhone?: string | null;
  groupId?: string | null;
  municipalDistrict?: string | null;
  constituency?: string | null;
  location?: string | null;
  kycStatus?: string | null;
}

export type CreateClientResult = { ok: true; client: ClientRow } | { ok: false; status: number; message: string };

const EDITABLE_ROLES = new Set([
  "SYSTEM_ADMIN",
  "REGIONAL_AUTHORIZER",
  "DISTRICT_ADMIN",
  "ACCOUNTS_OFFICER",
  "DISTRICT_OFFICER",
  "FIELD_OFFICER",
]);
export const canManageClients = (user: SessionUser) => user.status === "ACTIVE" && EDITABLE_ROLES.has(user.role);

export async function createClient(db: TenantDb, user: SessionUser, input: CreateClientInput): Promise<CreateClientResult> {
  if (!canManageClients(user)) return { ok: false, status: 403, message: "Your role cannot register clients." };
  const fullName = (input.fullName || "").trim();
  if (!fullName) return { ok: false, status: 400, message: "Enter the client's full name." };
  const phone = (input.phone || "").trim();
  if (!phone) return { ok: false, status: 400, message: "Enter the client's phone number." };

  const cross = hasCrossOfficeAccess(user);
  const officeId = cross && input.officeId ? input.officeId : user.officeId;
  if (!officeId) return { ok: false, status: 400, message: "No office to register this client under." };

  const [client] = await db
    .insert(clients)
    .values({
      id: genId("cli"),
      clientCode: genClientCode(),
      fullName,
      phone,
      officeId,
      contactPerson: input.contactPerson || null,
      gender: input.gender || null,
      ghanaCardNumberMasked: input.ghanaCardNumberMasked || null,
      tradeSector: input.tradeSector || null,
      guarantorName: input.guarantorName || null,
      guarantorPhone: input.guarantorPhone || null,
      groupId: input.groupId || null,
      municipalDistrict: input.municipalDistrict || null,
      constituency: input.constituency || null,
      location: input.location || null,
      kycStatus: input.kycStatus || "PENDING",
      status: "ACTIVE",
    })
    .returning();

  await db.insert(auditLogs).values({
    id: genId("audit"),
    actorId: user.uid,
    actionType: "CLIENT_REGISTERED",
    targetType: "client",
    targetId: client.id,
    detail: { clientCode: client.clientCode, fullName },
    createdAt: new Date(),
  });

  return { ok: true, client };
}

export interface UpdateClientInput {
  fullName?: string;
  phone?: string;
  contactPerson?: string | null;
  gender?: string | null;
  ghanaCardNumberMasked?: string | null;
  tradeSector?: string | null;
  guarantorName?: string | null;
  guarantorPhone?: string | null;
  groupId?: string | null;
  municipalDistrict?: string | null;
  constituency?: string | null;
  location?: string | null;
  kycStatus?: string | null;
  status?: string | null;
}

export type UpdateClientResult = { ok: true; client: ClientRow } | { ok: false; status: number; message: string };

const EDITABLE_FIELDS = [
  "fullName",
  "phone",
  "contactPerson",
  "gender",
  "ghanaCardNumberMasked",
  "tradeSector",
  "guarantorName",
  "guarantorPhone",
  "groupId",
  "municipalDistrict",
  "constituency",
  "location",
  "kycStatus",
  "status",
] as const satisfies readonly (keyof UpdateClientInput)[];

export async function updateClient(
  db: TenantDb,
  user: SessionUser,
  clientId: string,
  input: UpdateClientInput
): Promise<UpdateClientResult> {
  if (!canManageClients(user)) return { ok: false, status: 403, message: "Your role cannot edit clients." };
  const [existing] = await db.select().from(clients).where(eq(clients.id, clientId)).limit(1);
  if (!existing) return { ok: false, status: 404, message: "Client not found." };
  if (!canAccessOfficeRecord(user, existing.officeId)) {
    return { ok: false, status: 404, message: "Client not found in your office scope." };
  }

  const patch: Record<string, unknown> = {};
  for (const field of EDITABLE_FIELDS) {
    if (input[field] !== undefined) patch[field] = input[field];
  }
  if (patch.fullName === "") return { ok: false, status: 400, message: "Full name cannot be empty." };
  if (patch.phone === "") return { ok: false, status: 400, message: "Phone cannot be empty." };
  if (Object.keys(patch).length === 0) return { ok: true, client: existing };

  const [client] = await db.update(clients).set(patch).where(eq(clients.id, clientId)).returning();

  await db.insert(auditLogs).values({
    id: genId("audit"),
    actorId: user.uid,
    actionType: "CLIENT_UPDATED",
    targetType: "client",
    targetId: client.id,
    detail: { fields: Object.keys(patch) },
    createdAt: new Date(),
  });

  return { ok: true, client };
}

export async function listLoanProductsForTenant(db: TenantDb) {
  return db.select().from(loanProducts).orderBy(asc(loanProducts.productName));
}

export async function listGroupsForTenant(db: TenantDb, user: SessionUser) {
  const rows = await db.select().from(groups).orderBy(asc(groups.groupName));
  return rows.filter((g) => canAccessOfficeRecord(user, g.officeId));
}
