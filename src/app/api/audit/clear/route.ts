export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { canClearAuditLogs, clearAuditLogs } from "@/lib/server/db";
import { requireUser } from "../../ledger/_shared";

import { legacyJsonStoreDisabled, shouldDisableLegacyJsonStore } from "../../../../lib/server/legacy-store-guard";

/** GET — tells the client whether this signed-in user may clear the audit logs. */
export async function GET(req: NextRequest) {
  if (shouldDisableLegacyJsonStore()) return legacyJsonStoreDisabled();
  const { user, res } = await requireUser(req);
  if (!user) return res!;
  return NextResponse.json({ ok: true, canClear: canClearAuditLogs(user) });
}

/**
 * POST /api/audit/clear — clears audit logs. Allowed only for the authorised log
 * custodian; every other account, System Administrators included, is refused and the
 * attempt is itself recorded.
 */
export async function POST(req: NextRequest) {
  if (shouldDisableLegacyJsonStore()) return legacyJsonStoreDisabled();
  const { user, res } = await requireUser(req);
  if (!user) return res!;
  const body = (await req.json().catch(() => ({}))) as { before?: string | null; reason?: string; confirm?: string };
  if ((body.confirm || "").trim().toUpperCase() !== "CLEAR") {
    return NextResponse.json({ ok: false, message: 'Type CLEAR to confirm.' }, { status: 400 });
  }
  const r = await clearAuditLogs(user, { before: body.before ?? null, reason: body.reason });
  if (!r.ok) return NextResponse.json({ ok: false, message: r.message }, { status: r.status });
  return NextResponse.json({ ok: true, removed: r.removed, kept: r.kept });
}
