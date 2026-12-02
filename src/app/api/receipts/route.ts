export const dynamic = "force-dynamic";
export const maxDuration = 300;
import { NextRequest, NextResponse } from "next/server";
import { listReceipts, submitReceipts, updateReceipt } from "@/lib/server/receipt-register";
import { requireUser } from "../ledger/_shared";

import { legacyJsonStoreDisabled, shouldDisableLegacyJsonStore } from "../../../lib/server/legacy-store-guard";

/** GET /api/receipts — physical receipts register (your office, or all offices for regional staff) */
export async function GET(req: NextRequest) {
  if (shouldDisableLegacyJsonStore()) return legacyJsonStoreDisabled();
  const { user, res } = await requireUser(req);
  if (!user) return res!;
  return NextResponse.json({ ok: true, ...listReceipts(user) }, { headers: { "Cache-Control": "private, no-store" } });
}

/** POST /api/receipts { files: [{fileName, mimeType, base64}], officeId? } — submit photos/scans; GRIMS reads them */
export async function POST(req: NextRequest) {
  if (shouldDisableLegacyJsonStore()) return legacyJsonStoreDisabled();
  const { user, res } = await requireUser(req);
  if (!user) return res!;
  const b = await req.json().catch(() => ({}));
  const files = Array.isArray(b.files) ? b.files.map((f: Record<string, unknown>) => ({ fileName: String(f.fileName || "receipt.jpg"), mimeType: String(f.mimeType || ""), base64: String(f.base64 || "") })) : [];
  const r = await submitReceipts(user, files, b.officeId || null);
  return NextResponse.json(r, { status: r.ok ? 200 : r.status });
}

/** PATCH /api/receipts { id, ...fields } — correct a value in the register */
export async function PATCH(req: NextRequest) {
  if (shouldDisableLegacyJsonStore()) return legacyJsonStoreDisabled();
  const { user, res } = await requireUser(req);
  if (!user) return res!;
  const b = await req.json().catch(() => ({}));
  const r = await updateReceipt(user, String(b.id || ""), b);
  return NextResponse.json(r, { status: r.ok ? 200 : r.status });
}
