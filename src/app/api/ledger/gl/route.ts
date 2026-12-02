export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { withTenantContext } from "@/lib/tenant/resolve";
import { getTenantDb } from "@/lib/tenant/db";
import { buildGeneralLedger, canViewAccountingReports } from "@/lib/tenant/accounting";
import { requireUser } from "../_shared";

function parseDate(value: string | null): Date | undefined {
  if (!value) return undefined;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? undefined : d;
}

/** GET /api/ledger/gl?asAt=&periodFrom=&periodTo= — computed-on-read General Ledger report */
export const GET = withTenantContext(async (req: Request) => {
  const { user, res } = await requireUser(req as NextRequest);
  if (!user) return res!;
  if (!canViewAccountingReports(user)) {
    return NextResponse.json({ ok: false, message: "Your role cannot view accounting reports." }, { status: 403 });
  }

  const sp = new URL(req.url).searchParams;
  const asAt = parseDate(sp.get("asAt")) ?? new Date();
  const periodFrom = parseDate(sp.get("periodFrom"));
  const periodTo = parseDate(sp.get("periodTo"));

  const db = getTenantDb();
  const report = await buildGeneralLedger(db, user, { asAt, periodFrom, periodTo });
  return NextResponse.json({ ok: true, ...report }, { headers: { "Cache-Control": "private, no-store" } });
});
