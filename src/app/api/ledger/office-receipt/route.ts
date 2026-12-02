export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { recordOfficeReceipt } from "@/lib/server/ledger-store";
import { requireUser } from "../_shared";

import { legacyJsonStoreDisabled, shouldDisableLegacyJsonStore } from "../../../../lib/server/legacy-store-guard";

/** POST /api/ledger/office-receipt — enter a repayment received at the office against a physical receipt. */
export async function POST(req: NextRequest) {
  if (shouldDisableLegacyJsonStore()) return legacyJsonStoreDisabled();
  const { user, res } = await requireUser(req);
  if (!user) return res!;
  const b = await req.json().catch(() => ({}));
  const r = await recordOfficeReceipt(user, {
    loanNumber: String(b.loanNumber || ""), receiptNumber: String(b.receiptNumber || ""), receiptDate: String(b.receiptDate || ""),
    amount: Number(b.amount), method: b.method, reference: b.reference, receivedBy: b.receivedBy, notes: b.notes,
  });
  if (!r.ok) return NextResponse.json({ ok: false, message: r.message }, { status: r.status });
  return NextResponse.json({ ok: true, payment: r.payment, loan: r.loan });
}
