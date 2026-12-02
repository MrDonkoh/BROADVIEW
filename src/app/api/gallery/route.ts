export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { withTenantContext } from "@/lib/tenant/resolve";
import { getTenantDb } from "@/lib/tenant/db";
import { listDocumentsForTenant } from "@/lib/tenant/documents";
import { requireUser } from "../ledger/_shared";

/**
 * GET /api/gallery — a thin read-only veneer over the documents list,
 * filtered to image files. There's no gallery-specific data of its own;
 * it's the same documents table, same office-scoping, same auth.
 */
export const GET = withTenantContext(async (req: Request) => {
  const { user, res } = await requireUser(req as NextRequest);
  if (!user) return res!;
  const sp = new URL(req.url).searchParams;
  const db = getTenantDb();
  const result = await listDocumentsForTenant(db, user, {
    officeId: sp.get("officeId"),
    relatedClientId: sp.get("clientId"),
    relatedLoanId: sp.get("loanId"),
    status: sp.get("status"),
    mimeTypePrefix: "image/",
  });
  return NextResponse.json({ ok: true, ...result });
});
