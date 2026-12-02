export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { getReceipt } from "@/lib/server/ledger-store";
import { requireUser } from "../_shared";

import { legacyJsonStoreDisabled, shouldDisableLegacyJsonStore } from "../../../../lib/server/legacy-store-guard";

/** GET /api/ledger/receipt?receiptNumber=… */
export async function GET(req: NextRequest) {
  if (shouldDisableLegacyJsonStore()) return legacyJsonStoreDisabled();
  const { user, res } = await requireUser(req);
  if (!user) return res!;
  const r = getReceipt(user, req.nextUrl.searchParams.get("receiptNumber") || "");
  if (!r) return NextResponse.json({ ok: false, message: "Receipt not found." }, { status: 404 });
  return NextResponse.json({ ok: true, ...r });
}
