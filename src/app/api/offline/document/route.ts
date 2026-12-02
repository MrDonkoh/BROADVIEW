export const maxDuration = 60;
export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { randomBytes } from "crypto";
import { withTenantContext } from "@/lib/tenant/resolve";
import { getTenantDb } from "@/lib/tenant/db";
import { uploadDocument } from "@/lib/tenant/documents";
import { requireUser } from "../../ledger/_shared";
import { auditLogs } from "../../../../../db/tenant-schema/schema";

function genId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${randomBytes(3).toString("hex")}`;
}

/**
 * POST /api/offline/document — sync ONE document captured offline. Goes
 * through exactly the same security pipeline as a normal upload
 * (src/lib/tenant/documents.ts's uploadDocument) and then waits for
 * authorization online, same as any other upload.
 *
 * Dedupe: rather than a separate upload-log file (GRIMS's JSON-era
 * approach) or a new column on `documents`, the client-generated
 * uploadId is recorded as the targetId of a DOCUMENT_OFFLINE_SYNCED
 * audit-log row, which is checked before processing a retry.
 */
export const POST = withTenantContext(async (req: Request) => {
  const { user, res } = await requireUser(req as NextRequest);
  if (!user) return res!;
  const db = getTenantDb();
  const body = await req.json().catch(() => ({}));

  const uploadId = String(body.uploadId || "");
  if (!/^offdoc-[A-Za-z0-9-]{6,80}$/.test(uploadId)) {
    return NextResponse.json({ ok: false, message: "Invalid upload id." }, { status: 400 });
  }

  const [prior] = await db
    .select()
    .from(auditLogs)
    .where(and(eq(auditLogs.actionType, "DOCUMENT_OFFLINE_SYNCED"), eq(auditLogs.targetId, uploadId)))
    .limit(1);
  if (prior) {
    const documentId = (prior.detail as { documentId?: string } | null)?.documentId;
    return NextResponse.json({ ok: true, duplicate: true, documentId: documentId || null });
  }

  if (!body.fileName || !body.category || typeof body.base64Content !== "string") {
    return NextResponse.json({ ok: false, message: "File name, category and file content are required." }, { status: 400 });
  }

  const result = await uploadDocument(db, user, {
    fileName: String(body.fileName),
    mimeType: String(body.mimeType || "application/octet-stream"),
    base64Content: body.base64Content,
    category: String(body.category),
    relatedClientId: body.relatedClientId ?? null,
    relatedLoanId: body.relatedLoanId ?? null,
  });
  if (!result.ok) {
    return NextResponse.json({ ok: false, message: result.message }, { status: result.status });
  }

  await db.insert(auditLogs).values({
    id: genId("audit"),
    actorId: user.uid,
    actionType: "DOCUMENT_OFFLINE_SYNCED",
    targetType: "upload",
    targetId: uploadId,
    detail: { documentId: result.document.id },
    createdAt: new Date(),
  });

  return NextResponse.json({ ok: true, documentId: result.document.id, status: result.document.status });
});
