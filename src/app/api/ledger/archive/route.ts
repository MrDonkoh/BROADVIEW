export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { archiveLedgerLoan, listArchivedLoans, restoreLedgerLoan } from "@/lib/server/ledger-store";
import { requireUser } from "../_shared";

import { legacyJsonStoreDisabled, shouldDisableLegacyJsonStore } from "../../../../lib/server/legacy-store-guard";

/** GET /api/ledger/archive — archived clients (System Administrators) */
export async function GET(req: NextRequest) {
  if (shouldDisableLegacyJsonStore()) return legacyJsonStoreDisabled();
  const { user, res } = await requireUser(req);
  if (!user) return res!;
  if (user.role !== "SYSTEM_ADMIN") return NextResponse.json({ ok: false, message: "Only System Administrators can see archived clients." }, { status: 403 });
  return NextResponse.json({ ok: true, items: listArchivedLoans(user) });
}

/** POST /api/ledger/archive { action: "archive" | "restore", loanNumber, reason?, confirm? } */
export async function POST(req: NextRequest) {
  if (shouldDisableLegacyJsonStore()) return legacyJsonStoreDisabled();
  const { user, res } = await requireUser(req);
  if (!user) return res!;
  const body = await req.json().catch(() => ({}));
  const ln = String(body.loanNumber || "");
  const r = body.action === "restore"
    ? await restoreLedgerLoan(user, ln)
    : await archiveLedgerLoan(user, ln, String(body.reason || ""), String(body.confirm || ""));
  return NextResponse.json(r, { status: r.ok ? 200 : r.status });
}
