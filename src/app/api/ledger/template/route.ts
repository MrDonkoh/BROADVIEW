export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { loadLedger, updateLedgerTemplate } from "@/lib/server/ledger-store";
import { requireUser } from "../_shared";

import { legacyJsonStoreDisabled, shouldDisableLegacyJsonStore } from "../../../../lib/server/legacy-store-guard";

export async function GET(req: NextRequest) {
  if (shouldDisableLegacyJsonStore()) return legacyJsonStoreDisabled();
  const { user, res } = await requireUser(req);
  if (!user) return res!;
  const s = loadLedger();
  return NextResponse.json({ ok: true, template: s.template, history: s.templateHistory, canEdit: user.role === "SYSTEM_ADMIN" });
}

export async function PUT(req: NextRequest) {
  if (shouldDisableLegacyJsonStore()) return legacyJsonStoreDisabled();
  const { user, res } = await requireUser(req);
  if (!user) return res!;
  const body = await req.json().catch(() => ({}));
  const r = await updateLedgerTemplate(user, Array.isArray(body.columns) ? body.columns : [], String(body.summary || ""));
  if (!r.ok) return NextResponse.json({ ok: false, message: r.message }, { status: r.status });
  return NextResponse.json({ ok: true, template: r.template });
}
