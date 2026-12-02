export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { buildOfflineBundle } from "@/lib/server/ledger-store";
import { requireUser } from "../../ledger/_shared";

import { legacyJsonStoreDisabled, shouldDisableLegacyJsonStore } from "../../../../lib/server/legacy-store-guard";

/** GET /api/offline/bundle — clients & balances for this user's offices, for working offline */
export async function GET(req: NextRequest) {
  if (shouldDisableLegacyJsonStore()) return legacyJsonStoreDisabled();
  const { user, res } = await requireUser(req);
  if (!user) return res!;
  return NextResponse.json({ ok: true, ...buildOfflineBundle(user) }, { headers: { "Cache-Control": "private, no-store" } });
}
