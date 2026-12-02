export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { withTenantContext } from "@/lib/tenant/resolve";
import { getTenantDb } from "@/lib/tenant/db";
import { authorizeDocument, rejectDocument, toSafeDocument } from "@/lib/tenant/documents";
import { requireUser } from "../../../ledger/_shared";

/** PATCH /api/documents/:id/quarantine { decision: "APPROVE" | "REJECT", reason? } */
export const PATCH = withTenantContext(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { user, res } = await requireUser(req as NextRequest);
  if (!user) return res!;
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const db = getTenantDb();
  const r =
    body.decision === "APPROVE"
      ? await authorizeDocument(db, user, id)
      : await rejectDocument(db, user, id, String(body.reason || ""));
  if (!r.ok) return NextResponse.json({ ok: false, message: r.message }, { status: r.status });
  return NextResponse.json({ ok: true, document: toSafeDocument(r.document) });
});
