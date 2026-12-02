export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { withTenantContext } from "@/lib/tenant/resolve";
import { getTenantDb } from "@/lib/tenant/db";
import { getDocumentAuditTrail } from "@/lib/tenant/documents";
import { requireUser } from "../../../ledger/_shared";

/** GET /api/documents/:id/audit — the document's own audit trail */
export const GET = withTenantContext(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { user, res } = await requireUser(req as NextRequest);
  if (!user) return res!;
  const { id } = await params;
  const db = getTenantDb();
  const entries = await getDocumentAuditTrail(db, user, id);
  if (entries === null) return NextResponse.json({ ok: false, message: "Document not found in your office scope." }, { status: 404 });
  return NextResponse.json({ ok: true, entries });
});
