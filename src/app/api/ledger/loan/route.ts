export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { deleteLedgerLoan, getLoanDetail, upsertLedgerLoan } from "@/lib/server/ledger-store";
import { requireUser } from "../_shared";

import { legacyJsonStoreDisabled, shouldDisableLegacyJsonStore } from "../../../../lib/server/legacy-store-guard";

/** GET /api/ledger/loan?loanNumber=… */
export async function GET(req: NextRequest) {
  if (shouldDisableLegacyJsonStore()) return legacyJsonStoreDisabled();
  const { user, res } = await requireUser(req);
  if (!user) return res!;
  const ln = req.nextUrl.searchParams.get("loanNumber") || "";
  const detail = getLoanDetail(user, ln);
  if (!detail) return NextResponse.json({ ok: false, message: "Loan not found in your office scope." }, { status: 404 });
  return NextResponse.json({ ok: true, ...detail });
}

/** PATCH /api/ledger/loan — update loan fields (e.g. GPS captured on a field visit) */
export async function PATCH(req: NextRequest) {
  if (shouldDisableLegacyJsonStore()) return legacyJsonStoreDisabled();
  const { user, res } = await requireUser(req);
  if (!user) return res!;
  const body = await req.json().catch(() => ({}));
  const r = await upsertLedgerLoan(user, body, "update");
  if (!r.ok) return NextResponse.json({ ok: false, message: r.message }, { status: r.status });
  return NextResponse.json({ ok: true, loan: r.loan });
}

/** DELETE /api/ledger/loan { loanNumber, reason, confirm } — permanently delete a client's loan (System Administrator) */
export async function DELETE(req: NextRequest) {
  if (shouldDisableLegacyJsonStore()) return legacyJsonStoreDisabled();
  const { user, res } = await requireUser(req);
  if (!user) return res!;
  const body = await req.json().catch(() => ({}));
  const r = await deleteLedgerLoan(user, String(body.loanNumber || ""), String(body.reason || ""), String(body.confirm || ""));
  return NextResponse.json(r, { status: r.ok ? 200 : r.status });
}
