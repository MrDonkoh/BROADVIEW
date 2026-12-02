export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { withTenantContext } from "@/lib/tenant/resolve";
import { getTenantDb } from "@/lib/tenant/db";
import { buildGeneralLedger, canViewAccountingReports } from "@/lib/tenant/accounting";
import { requireUser } from "../_shared";

const BARE_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * A bare "YYYY-MM-DD" (what a `<input type="date">` sends) means the whole
 * day in local terms, not its first instant. Parsed as plain ISO it lands
 * at 00:00:00 UTC — before every transaction recorded later that same day
 * — so "as at today"/"period to today" would silently exclude today's
 * activity. `endOfDay` pins it to 23:59:59.999 UTC instead; a full
 * timestamp (already unambiguous) is passed through untouched.
 */
function parseDate(value: string | null, endOfDay: boolean): Date | undefined {
  if (!value) return undefined;
  const d = new Date(BARE_DATE.test(value) && endOfDay ? `${value}T23:59:59.999Z` : value);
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
  const asAt = parseDate(sp.get("asAt"), true) ?? new Date();
  const periodFrom = parseDate(sp.get("periodFrom"), false);
  const periodTo = parseDate(sp.get("periodTo"), true);

  const db = getTenantDb();
  const report = await buildGeneralLedger(db, user, { asAt, periodFrom, periodTo });
  return NextResponse.json({ ok: true, ...report }, { headers: { "Cache-Control": "private, no-store" } });
});
