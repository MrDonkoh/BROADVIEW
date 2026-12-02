export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { listLoansForUser, upsertLedgerLoan, canRecordPayments, loadLedger } from "@/lib/server/ledger-store";
import { hasCrossOfficeAccess } from "@/lib/server/rbac";
import { requireUser } from "../_shared";

import { legacyJsonStoreDisabled, shouldDisableLegacyJsonStore } from "../../../../lib/server/legacy-store-guard";

/** GET /api/ledger/loans?q=&officeId=&status=&limit= */
export async function GET(req: NextRequest) {
  if (shouldDisableLegacyJsonStore()) return legacyJsonStoreDisabled();
  const { user, res } = await requireUser(req);
  if (!user) return res!;
  const sp = req.nextUrl.searchParams;
  const result = listLoansForUser(user, {
    q: sp.get("q") || "",
    officeId: sp.get("officeId"),
    status: sp.get("status"),
    year: sp.get("year"),
    product: sp.get("product"),
    limit: Math.min(Number(sp.get("limit") || 100), 3000),
  });
  const s = loadLedger();
  return NextResponse.json({
    ok: true,
    ...result,
    asAt: s.asAt,
    templateVersion: s.template.version,
    canRecordPayments: canRecordPayments(user),
    crossOffice: hasCrossOfficeAccess(user),
  });
}

/** POST /api/ledger/loans — add a new loan to the register */
export async function POST(req: NextRequest) {
  if (shouldDisableLegacyJsonStore()) return legacyJsonStoreDisabled();
  const { user, res } = await requireUser(req);
  if (!user) return res!;
  const body = await req.json().catch(() => ({}));
  const r = await upsertLedgerLoan(user, body, "create");
  if (!r.ok) return NextResponse.json({ ok: false, message: r.message }, { status: r.status });
  return NextResponse.json({ ok: true, loan: r.loan });
}
