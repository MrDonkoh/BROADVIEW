export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { withTenantContext } from "@/lib/tenant/resolve";
import { getTenantDb } from "@/lib/tenant/db";
import { authorizeDocument, listDocumentsForTenant, rejectDocument, toSafeDocument, uploadDocument } from "@/lib/tenant/documents";
import { requireUser } from "../ledger/_shared";

/** GET /api/documents?officeId=&clientId=&loanId=&category=&status= */
export const GET = withTenantContext(async (req: Request) => {
  const { user, res } = await requireUser(req as NextRequest);
  if (!user) return res!;
  const sp = new URL(req.url).searchParams;
  const db = getTenantDb();
  const result = await listDocumentsForTenant(db, user, {
    officeId: sp.get("officeId"),
    relatedClientId: sp.get("clientId"),
    relatedLoanId: sp.get("loanId"),
    category: sp.get("category"),
    status: sp.get("status"),
  });
  return NextResponse.json({ ok: true, ...result });
});

/** POST /api/documents — upload a document (base64 JSON body) */
export const POST = withTenantContext(async (req: Request) => {
  const { user, res } = await requireUser(req as NextRequest);
  if (!user) return res!;
  const body = await req.json().catch(() => ({}));
  const db = getTenantDb();
  const r = await uploadDocument(db, user, {
    fileName: String(body.fileName || ""),
    mimeType: String(body.mimeType || ""),
    base64Content: String(body.base64Content || ""),
    category: String(body.category || "OTHER"),
    relatedClientId: body.clientId ?? null,
    relatedLoanId: body.loanId ?? null,
  });
  if (!r.ok) return NextResponse.json({ ok: false, message: r.message }, { status: r.status });
  return NextResponse.json({ ok: true, document: toSafeDocument(r.document) });
});

/**
 * PATCH /api/documents { documentId, decision: "APPROVE" | "REJECT", remarks? }
 * Collection-level alias of /api/documents/:id/quarantine, kept for the
 * same documentId-in-body calling convention GRIMS's original route used.
 */
export const PATCH = withTenantContext(async (req: Request) => {
  const { user, res } = await requireUser(req as NextRequest);
  if (!user) return res!;
  const body = await req.json().catch(() => ({}));
  const documentId = String(body.documentId || "");
  if (!documentId || !body.decision) {
    return NextResponse.json({ ok: false, message: "documentId and decision are required." }, { status: 400 });
  }
  const db = getTenantDb();
  const r =
    body.decision === "APPROVE"
      ? await authorizeDocument(db, user, documentId)
      : await rejectDocument(db, user, documentId, String(body.remarks || ""));
  if (!r.ok) return NextResponse.json({ ok: false, message: r.message }, { status: r.status });
  return NextResponse.json({ ok: true, document: toSafeDocument(r.document) });
});
