export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { assignUnidentified, listUnidentified, noteUnidentified } from "@/lib/server/ledger-store";
import { requireUser } from "../_shared";

import { legacyJsonStoreDisabled, shouldDisableLegacyJsonStore } from "../../../../lib/server/legacy-store-guard";

/** GET /api/ledger/unidentified — payments from the credit report that match no loan, with suggested loans */
export async function GET(req: NextRequest) {
  if (shouldDisableLegacyJsonStore()) return legacyJsonStoreDisabled();
  const { user, res } = await requireUser(req);
  if (!user) return res!;
  const r = listUnidentified(user);
  if (!r) return NextResponse.json({ ok: true, allowed: false, total: 0, items: [] });
  return NextResponse.json({ ok: true, allowed: true, ...r });
}

/** POST /api/ledger/unidentified { id, loanNumber } assign · { id, note } save a note */
export async function POST(req: NextRequest) {
  if (shouldDisableLegacyJsonStore()) return legacyJsonStoreDisabled();
  const { user, res } = await requireUser(req);
  if (!user) return res!;
  const body = await req.json().catch(() => ({}));
  const id = String(body.id || "");
  const r = typeof body.loanNumber === "string" && body.loanNumber.trim()
    ? await assignUnidentified(user, id, body.loanNumber)
    : await noteUnidentified(user, id, String(body.note || ""));
  return NextResponse.json(r, { status: r.ok ? 200 : r.status });
}
