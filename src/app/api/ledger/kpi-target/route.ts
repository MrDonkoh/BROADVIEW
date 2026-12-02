export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { setOfficerKpi } from "@/lib/server/kpi-targets";
import { requireUser } from "../_shared";

import { legacyJsonStoreDisabled, shouldDisableLegacyJsonStore } from "../../../../lib/server/legacy-store-guard";

/**
 * POST /api/ledger/kpi-target — set or clear an officer's per-officer scorecard inputs.
 * Body: { name, amount?, recordKeepingPct? }. A field as a number sets it; null clears it
 * (monthly target returns to the automatic figure; record keeping returns to blank).
 * Management roles only.
 */
export async function POST(req: NextRequest) {
  if (shouldDisableLegacyJsonStore()) return legacyJsonStoreDisabled();
  const { user, res } = await requireUser(req);
  if (!user) return res!;
  const b = (await req.json().catch(() => ({}))) as { name?: string; amount?: number | null; recordKeepingPct?: number | null };
  const patch: { amount?: number | null; recordKeepingPct?: number | null } = {};
  if ("amount" in b) patch.amount = b.amount === null || b.amount === undefined ? null : Number(b.amount);
  if ("recordKeepingPct" in b) patch.recordKeepingPct = b.recordKeepingPct === null || b.recordKeepingPct === undefined ? null : Number(b.recordKeepingPct);
  const r = await setOfficerKpi(user, String(b.name || ""), patch);
  if (!r.ok) return NextResponse.json({ ok: false, message: r.message }, { status: r.status });
  return NextResponse.json({ ok: true, message: r.message });
}
