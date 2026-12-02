export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { buildLedgerAnalytics } from "@/lib/server/ledger-analytics";
import { requireUser } from "../_shared";

import { legacyJsonStoreDisabled, shouldDisableLegacyJsonStore } from "../../../../lib/server/legacy-store-guard";

/** GET /api/ledger/analytics?officeId= — live regional portfolio analytics */
export async function GET(req: NextRequest) {
  if (shouldDisableLegacyJsonStore()) return legacyJsonStoreDisabled();
  const { user, res } = await requireUser(req);
  if (!user) return res!;
  const officeId = req.nextUrl.searchParams.get("officeId");
  const month = req.nextUrl.searchParams.get("month");
  return NextResponse.json({ ok: true, ...buildLedgerAnalytics(user, officeId, month) }, { headers: { "Cache-Control": "private, no-store" } });
}
