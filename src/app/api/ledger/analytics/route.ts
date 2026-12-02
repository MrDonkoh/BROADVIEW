export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { withTenantContext } from "@/lib/tenant/resolve";
import { getTenantDb } from "@/lib/tenant/db";
import { buildLedgerAnalytics } from "@/lib/tenant/ledger-analytics";
import { requireUser } from "../_shared";

/** GET /api/ledger/analytics?officeId= — live portfolio analytics (PAR, aging, office/product rollups) */
export const GET = withTenantContext(async (req: Request) => {
  const { user, res } = await requireUser(req as NextRequest);
  if (!user) return res!;
  const officeId = new URL(req.url).searchParams.get("officeId");
  const db = getTenantDb();
  const analytics = await buildLedgerAnalytics(db, user, officeId);
  return NextResponse.json({ ok: true, ...analytics }, { headers: { "Cache-Control": "private, no-store" } });
});
