export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { getSavedSignature, saveSignature } from "@/lib/server/ledger-store";
import { requireUser } from "../_shared";

import { legacyJsonStoreDisabled, shouldDisableLegacyJsonStore } from "../../../../lib/server/legacy-store-guard";

/** GET /api/ledger/signature — the signed-in officer's saved receipt signature */
export async function GET(req: NextRequest) {
  if (shouldDisableLegacyJsonStore()) return legacyJsonStoreDisabled();
  const { user, res } = await requireUser(req);
  if (!user) return res!;
  return NextResponse.json({ ok: true, signature: getSavedSignature(user) });
}

/** PUT /api/ledger/signature { dataUrl } — save (or with null, remove) my signature */
export async function PUT(req: NextRequest) {
  if (shouldDisableLegacyJsonStore()) return legacyJsonStoreDisabled();
  const { user, res } = await requireUser(req);
  if (!user) return res!;
  const body = await req.json().catch(() => ({}));
  const r = await saveSignature(user, typeof body.dataUrl === "string" ? body.dataUrl : null);
  return NextResponse.json(r, { status: r.ok ? 200 : 400 });
}
