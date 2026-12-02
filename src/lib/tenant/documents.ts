/**
 * BROADVIEW tenant document vault — business logic over the Postgres
 * `documents` table + the tenant-scoped local-disk vault (storage.ts) +
 * the ported security pipeline (document-security/). Direct port of
 * GRIMS's documents API (src/app/api/documents/route.ts and
 * [id]/{file,quarantine,audit}/route.ts) onto per-tenant Postgres, minus
 * the async Gemini case-summary extraction step (optional, out of scope).
 */
import { randomBytes } from "crypto";
import { and, asc, desc, eq } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type { SessionUser } from "@/types/database";
import { canAccessOfficeRecord, hasCrossOfficeAccess } from "@/lib/server/rbac";
import { ROLE_PERMISSIONS } from "@/lib/tenant/staff";
import { getCurrentTenant } from "@/lib/tenant/context";
import { deleteFromTenantVault, readFromTenantVault, writeToTenantVault } from "@/lib/tenant/storage";
import { evaluateDocumentSecurityAndQuarantine } from "@/lib/tenant/document-security/security-pipeline";
import * as tenantSchema from "../../../db/tenant-schema/schema";
import { auditLogs, clients, documents, loans, offices, users } from "../../../db/tenant-schema/schema";

type TenantDb = NodePgDatabase<typeof tenantSchema>;
export type DocumentRow = typeof documents.$inferSelect;
export type SafeDocumentRow = Omit<DocumentRow, "storagePath">;

/** Strips the on-disk vault path before a document row crosses the API boundary. */
export function toSafeDocument(row: DocumentRow): SafeDocumentRow {
  const { storagePath, ...safe } = row;
  return safe;
}

function genId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${randomBytes(3).toString("hex")}`;
}

export const canUploadDocuments = (user: SessionUser) =>
  user.status === "ACTIVE" && ROLE_PERMISSIONS[user.role].canUploadDocuments;
export const canAuthorizeDocuments = (user: SessionUser) =>
  user.status === "ACTIVE" && ROLE_PERMISSIONS[user.role].canAuthorizeDocuments;
export const canDeleteDocuments = (user: SessionUser) =>
  user.status === "ACTIVE" && ROLE_PERMISSIONS[user.role].canDeleteDocuments;

/** DEV never silently treats an unreachable scanner as clean; PROD always quarantines on it. */
function environmentPolicy(): "DEV_ALLOW_STRUCTURAL_PASS" | "PROD_QUARANTINE_UNTIL_CLEAN" {
  return process.env.NODE_ENV === "production" ? "PROD_QUARANTINE_UNTIL_CLEAN" : "DEV_ALLOW_STRUCTURAL_PASS";
}

export interface UploadDocumentInput {
  fileName: string;
  mimeType: string;
  base64Content: string;
  category: string;
  relatedClientId?: string | null;
  relatedLoanId?: string | null;
}

export type UploadDocumentResult = { ok: true; document: DocumentRow } | { ok: false; status: number; message: string };

export async function uploadDocument(db: TenantDb, user: SessionUser, input: UploadDocumentInput): Promise<UploadDocumentResult> {
  if (!canUploadDocuments(user)) return { ok: false, status: 403, message: "Your role cannot upload documents." };
  if (!user.officeId) return { ok: false, status: 400, message: "No office to attach this document to." };
  if (!input.fileName || !input.base64Content) {
    return { ok: false, status: 400, message: "A file name and file content are required." };
  }

  let buffer: Buffer;
  try {
    buffer = Buffer.from(input.base64Content, "base64");
  } catch {
    return { ok: false, status: 400, message: "Could not decode the uploaded file." };
  }
  if (buffer.length === 0) return { ok: false, status: 400, message: "The uploaded file is empty." };

  const decision = await evaluateDocumentSecurityAndQuarantine({
    fileName: input.fileName,
    declaredMimeType: input.mimeType || "application/octet-stream",
    buffer,
    environmentPolicy: environmentPolicy(),
  });

  const documentId = genId("doc");
  const tenantId = getCurrentTenant().tenantId;
  const { storagePath, checksumSha256 } = writeToTenantVault(tenantId, documentId, buffer);
  if (checksumSha256 !== decision.validationOutcome.checksumSha256) {
    // Should never happen (same buffer, same hash function) — but a mismatch means the disk
    // write is not provably what was scanned, so refuse rather than record an unverifiable file.
    deleteFromTenantVault(tenantId, storagePath);
    return { ok: false, status: 500, message: "Could not verify the stored file's integrity. Upload rejected." };
  }

  const status = decision.isQuarantined ? "QUARANTINED" : "PENDING_REVIEW";

  const [document] = await db
    .insert(documents)
    .values({
      id: documentId,
      category: input.category || "OTHER",
      relatedClientId: input.relatedClientId || null,
      relatedLoanId: input.relatedLoanId || null,
      officeId: user.officeId,
      fileName: decision.validationOutcome.sanitizedFileName,
      mimeType: decision.validationOutcome.detectedMimeType || input.mimeType || "application/octet-stream",
      sizeBytes: decision.validationOutcome.fileSizeBytes,
      storagePath,
      checksumSha256,
      status,
      uploadedById: user.uid,
    })
    .returning();

  await db.insert(auditLogs).values({
    id: genId("audit"),
    actorId: user.uid,
    actionType: decision.isQuarantined ? "DOCUMENT_UPLOADED_QUARANTINED" : "DOCUMENT_UPLOADED",
    targetType: "document",
    targetId: document.id,
    detail: { fileName: document.fileName, category: document.category, securityScanStatus: decision.securityScanStatus },
    createdAt: new Date(),
  });

  return { ok: true, document };
}

export interface ListDocumentsFilters {
  officeId?: string | null;
  relatedClientId?: string | null;
  relatedLoanId?: string | null;
  category?: string | null;
  status?: string | null;
  mimeTypePrefix?: string | null; // e.g. "image/" for the gallery veneer
}

export async function listDocumentsForTenant(db: TenantDb, user: SessionUser, filters: ListDocumentsFilters) {
  const rows = await db
    .select({ document: documents, office: offices })
    .from(documents)
    .innerJoin(offices, eq(documents.officeId, offices.id))
    .orderBy(desc(documents.createdAt));

  const out: Array<{ document: DocumentRow; office: typeof offices.$inferSelect }> = [];
  for (const row of rows) {
    if (!canAccessOfficeRecord(user, row.document.officeId)) continue;
    if (filters.officeId && filters.officeId !== "ALL" && row.document.officeId !== filters.officeId) continue;
    if (filters.relatedClientId && row.document.relatedClientId !== filters.relatedClientId) continue;
    if (filters.relatedLoanId && row.document.relatedLoanId !== filters.relatedLoanId) continue;
    if (filters.category && filters.category !== "ALL" && row.document.category !== filters.category) continue;
    if (filters.status && filters.status !== "ALL" && row.document.status !== filters.status) continue;
    if (filters.mimeTypePrefix && !row.document.mimeType.startsWith(filters.mimeTypePrefix)) continue;
    out.push(row);
  }
  return { total: out.length, items: out.map((row) => ({ ...row, document: toSafeDocument(row.document) })) };
}

export async function getDocumentRecord(db: TenantDb, user: SessionUser, documentId: string): Promise<DocumentRow | null> {
  const [document] = await db.select().from(documents).where(eq(documents.id, documentId)).limit(1);
  if (!document) return null;
  if (!canAccessOfficeRecord(user, document.officeId)) return null;
  return document;
}

export type AuthorizeDocumentResult = { ok: true; document: DocumentRow } | { ok: false; status: number; message: string };

export async function authorizeDocument(db: TenantDb, user: SessionUser, documentId: string): Promise<AuthorizeDocumentResult> {
  if (!canAuthorizeDocuments(user)) return { ok: false, status: 403, message: "Your role cannot authorize documents." };
  const existing = await getDocumentRecord(db, user, documentId);
  if (!existing) return { ok: false, status: 404, message: "Document not found in your office scope." };
  if (existing.status === "QUARANTINED") {
    return { ok: false, status: 400, message: "A quarantined document cannot be approved — it must be purged." };
  }

  const [document] = await db
    .update(documents)
    .set({ status: "APPROVED", authorizedById: user.uid, authorizedAt: new Date() })
    .where(eq(documents.id, documentId))
    .returning();

  await db.insert(auditLogs).values({
    id: genId("audit"),
    actorId: user.uid,
    actionType: "DOCUMENT_APPROVED",
    targetType: "document",
    targetId: document.id,
    detail: {},
    createdAt: new Date(),
  });

  return { ok: true, document };
}

export async function rejectDocument(db: TenantDb, user: SessionUser, documentId: string, reason: string): Promise<AuthorizeDocumentResult> {
  if (!canAuthorizeDocuments(user)) return { ok: false, status: 403, message: "Your role cannot authorize documents." };
  const existing = await getDocumentRecord(db, user, documentId);
  if (!existing) return { ok: false, status: 404, message: "Document not found in your office scope." };

  const [document] = await db
    .update(documents)
    .set({ status: "REJECTED", authorizedById: user.uid, authorizedAt: new Date() })
    .where(eq(documents.id, documentId))
    .returning();

  await db.insert(auditLogs).values({
    id: genId("audit"),
    actorId: user.uid,
    actionType: "DOCUMENT_REJECTED",
    targetType: "document",
    targetId: document.id,
    detail: { reason: reason || null },
    createdAt: new Date(),
  });

  return { ok: true, document };
}

export type GetDocumentFileResult =
  | { ok: true; buffer: Buffer; mimeType: string; fileName: string }
  | { ok: false; status: number; message: string };

export async function getDocumentForDownload(db: TenantDb, user: SessionUser, documentId: string): Promise<GetDocumentFileResult> {
  const document = await getDocumentRecord(db, user, documentId);
  if (!document) return { ok: false, status: 404, message: "Document not found in your office scope." };
  if (document.status === "QUARANTINED" && !canAuthorizeDocuments(user)) {
    return { ok: false, status: 403, message: "This document is quarantined pending security review." };
  }

  const tenantId = getCurrentTenant().tenantId;
  const buffer = readFromTenantVault(tenantId, document.storagePath);
  return { ok: true, buffer, mimeType: document.mimeType, fileName: document.fileName };
}

export async function getDocumentAuditTrail(db: TenantDb, user: SessionUser, documentId: string) {
  const document = await getDocumentRecord(db, user, documentId);
  if (!document) return null;
  return db
    .select()
    .from(auditLogs)
    .where(and(eq(auditLogs.targetType, "document"), eq(auditLogs.targetId, documentId)))
    .orderBy(asc(auditLogs.createdAt));
}

/** Small reference lookups the upload/filter UI needs — avoids a route per table. */
export async function listDocumentReferenceData(db: TenantDb, user: SessionUser, filters: { clientId?: string | null }) {
  const [clientRows, loanRows] = await Promise.all([
    filters.clientId ? db.select().from(clients).where(eq(clients.id, filters.clientId)).limit(1) : Promise.resolve([]),
    filters.clientId ? db.select().from(loans).where(eq(loans.clientId, filters.clientId)) : Promise.resolve([]),
  ]);
  return { client: clientRows[0] ?? null, loans: loanRows.filter((l) => canAccessOfficeRecord(user, l.officeId)) };
}

export { hasCrossOfficeAccess };
export const uploaderName = async (db: TenantDb, uploadedById: string) => {
  const [row] = await db.select({ fullName: users.fullName }).from(users).where(eq(users.id, uploadedById)).limit(1);
  return row?.fullName ?? null;
};
