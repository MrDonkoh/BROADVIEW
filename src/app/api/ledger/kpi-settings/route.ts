export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { setKpiSettings } from "@/lib/server/kpi-settings";
import type { KpiMeasureId } from "@/lib/shared/kpi-scorecard";
import { requireUser } from "../_shared";

import { legacyJsonStoreDisabled, shouldDisableLegacyJsonStore } from "../../../../lib/server/legacy-store-guard";

/**
 * POST /api/ledger/kpi-settings — retune the scorecard. Body may carry a measure change
 * ({ id, weight?, target? }) and/or { visitTarget }. A field null resets it to the
 * recommended default. Management roles only.
 */
export async function POST(req: NextRequest) {
  if (shouldDisableLegacyJsonStore()) return legacyJsonStoreDisabled();
  const { user, res } = await requireUser(req);
  if (!user) return res!;
  const b = (await req.json().catch(() => ({}))) as { id?: KpiMeasureId; weight?: number | null; target?: string | null; visitTarget?: number | null };
  const patch: { id?: KpiMeasureId; weight?: number | null; target?: string | null; visitTarget?: number | null } = {};
  if (b.id) patch.id = b.id;
  if ("weight" in b) patch.weight = b.weight === null || b.weight === undefined ? null : Number(b.weight);
  if ("target" in b) patch.target = b.target ?? null;
  if ("visitTarget" in b) patch.visitTarget = b.visitTarget === null || b.visitTarget === undefined ? null : Number(b.visitTarget);
  const r = await setKpiSettings(user, patch);
  if (!r.ok) return NextResponse.json({ ok: false, message: r.message }, { status: r.status });
  return NextResponse.json({ ok: true, message: r.message });
}
