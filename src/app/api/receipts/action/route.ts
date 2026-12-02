export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { receiptAction } from "@/lib/server/receipt-register";
import { requireUser } from "../../ledger/_shared";

import { legacyJsonStoreDisabled, shouldDisableLegacyJsonStore } from "../../../../lib/server/legacy-store-guard";

/** POST /api/receipts/action { ids, action: CONFIRM | REJECT | REOPEN | POST | DELETE, note? }  (DELETE = System Administrator only; note is the reason) */
export async function POST(req: NextRequest) {
  if (shouldDisableLegacyJsonStore()) return legacyJsonStoreDisabled();
  const { user, res } = await requireUser(req);
  if (!user) return res!;
  const b = await req.json().catch(() => ({}));
  const action = ["CONFIRM", "REJECT", "REOPEN", "POST", "DELETE"].includes(b.action) ? b.action : null;
  if (!action || !Array.isArray(b.ids)) return NextResponse.json({ ok: false, message: "Choose receipts and an action." }, { status: 400 });
  const r = await receiptAction(user, b.ids.map(String), action, typeof b.note === "string" ? b.note : undefined);
  return NextResponse.json(r, { status: r.ok ? 200 : r.status });
}
