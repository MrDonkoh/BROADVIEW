export const dynamic = "force-dynamic";
export const maxDuration = 120;
import { NextRequest, NextResponse } from "next/server";
import { buildLedgerWorkbookJson, applySheetEdits } from "@/lib/server/ledger-workbook";
import { canEditLedgerLoans } from "@/lib/server/ledger-store";
import { requireUser } from "../_shared";

import { legacyJsonStoreDisabled, shouldDisableLegacyJsonStore } from "../../../../lib/server/legacy-store-guard";

/** GET /api/ledger/workbook — the ledger as a live spreadsheet (Loan Management). */
export async function GET(req: NextRequest) {
  if (shouldDisableLegacyJsonStore()) return legacyJsonStoreDisabled();
  const { user, res } = await requireUser(req);
  if (!user) return res!;
  const data = buildLedgerWorkbookJson(user);
  return NextResponse.json({ ok: true, canEdit: canEditLedgerLoans(user), ...data }, { headers: { "Cache-Control": "private, no-store" } });
}

/** POST /api/ledger/workbook — save loan-detail edits from the spreadsheet back to the ledger (audited). */
export async function POST(req: NextRequest) {
  if (shouldDisableLegacyJsonStore()) return legacyJsonStoreDisabled();
  const { user, res } = await requireUser(req);
  if (!user) return res!;
  if (!canEditLedgerLoans(user)) return NextResponse.json({ ok: false, message: "Your role cannot edit loan records." }, { status: 403 });
  const body = await req.json().catch(() => null);
  const rows = Array.isArray(body?.rows) ? body.rows : null;
  if (!rows) return NextResponse.json({ ok: false, message: "No rows sent." }, { status: 400 });
  const result = await applySheetEdits(user, rows);
  return NextResponse.json({ ok: true, ...result });
}
