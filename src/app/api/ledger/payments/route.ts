export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { recordLedgerPayment, listPaymentsForUser } from "@/lib/server/ledger-store";
import { requireUser } from "../_shared";

import { legacyJsonStoreDisabled, shouldDisableLegacyJsonStore } from "../../../../lib/server/legacy-store-guard";

/** POST /api/ledger/payments — record a field / office payment and issue a temporary receipt */
export async function POST(req: NextRequest) {
  if (shouldDisableLegacyJsonStore()) return legacyJsonStoreDisabled();
  const { user, res } = await requireUser(req);
  if (!user) return res!;
  const body = await req.json().catch(() => ({}));
  const r = await recordLedgerPayment(user, {
    loanNumber: String(body.loanNumber || ""),
    amount: Number(body.amount),
    method: body.method,
    reference: body.reference,
    collectedAt: body.collectedAt,
    notes: body.notes,
    gpsLat: typeof body.gpsLat === "number" ? body.gpsLat : null,
    gpsLng: typeof body.gpsLng === "number" ? body.gpsLng : null,
    officerSignature: typeof body.officerSignature === "string" ? body.officerSignature : null,
    payeeSignature: typeof body.payeeSignature === "string" ? body.payeeSignature : null,
    saveOfficerSignature: body.saveOfficerSignature === true,
  });
  if (!r.ok) return NextResponse.json({ ok: false, message: r.message }, { status: r.status });
  return NextResponse.json({ ok: true, payment: r.payment, loan: r.loan });
}

/** GET /api/ledger/payments?q=&officeId=&from=&to=&method= — collections & receipts list */
export async function GET(req: NextRequest) {
  if (shouldDisableLegacyJsonStore()) return legacyJsonStoreDisabled();
  const { user, res } = await requireUser(req);
  if (!user) return res!;
  const sp = req.nextUrl.searchParams;
  const r = listPaymentsForUser(user, {
    q: sp.get("q") || "",
    officeId: sp.get("officeId"),
    from: sp.get("from"),
    to: sp.get("to"),
    method: sp.get("method"),
    limit: Math.min(Number(sp.get("limit") || 300), 1000),
  });
  return NextResponse.json({ ok: true, ...r });
}
