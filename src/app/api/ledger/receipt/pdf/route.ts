export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { getReceipt } from "@/lib/server/ledger-store";
import { buildReceiptPdf } from "@/lib/server/receipt-pdf";
import { requireUser } from "../../_shared";

import { legacyJsonStoreDisabled, shouldDisableLegacyJsonStore } from "../../../../../lib/server/legacy-store-guard";

/** GET /api/ledger/receipt/pdf?receiptNumber=… — download the receipt as a PDF */
export async function GET(req: NextRequest) {
  if (shouldDisableLegacyJsonStore()) return legacyJsonStoreDisabled();
  const { user, res } = await requireUser(req);
  if (!user) return res!;
  const rn = req.nextUrl.searchParams.get("receiptNumber") || "";
  const r = getReceipt(user, rn);
  if (!r) return NextResponse.json({ ok: false, message: "Receipt not found." }, { status: 404 });
  const bytes = await buildReceiptPdf(r.payment, r.loan);
  return new NextResponse(new Uint8Array(bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="Receipt_${rn.replace(/[^\w-]/g, "_")}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
