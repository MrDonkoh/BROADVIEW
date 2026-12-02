export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { receiptImage } from "@/lib/server/receipt-register";
import { requireUser } from "../../ledger/_shared";

import { legacyJsonStoreDisabled, shouldDisableLegacyJsonStore } from "../../../../lib/server/legacy-store-guard";

/** GET /api/receipts/image?id= — the photo/scan of a physical receipt */
export async function GET(req: NextRequest) {
  if (shouldDisableLegacyJsonStore()) return legacyJsonStoreDisabled();
  const { user, res } = await requireUser(req);
  if (!user) return res!;
  const r = receiptImage(user, req.nextUrl.searchParams.get("id") || "");
  if (!r) return NextResponse.json({ ok: false, message: "Not found." }, { status: 404 });
  return new NextResponse(new Uint8Array(r.bytes), {
    headers: { "Content-Type": r.mime, "Content-Disposition": `inline; filename="${r.fileName.replace(/[^\w.\- ]/g, "_")}"`, "Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff" },
  });
}
