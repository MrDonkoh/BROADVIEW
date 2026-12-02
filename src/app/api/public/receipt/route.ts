export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { loadLedger } from "@/lib/server/ledger-store";
import { buildReceiptPdf, verifyReceiptToken } from "@/lib/server/receipt-pdf";

import { legacyJsonStoreDisabled, shouldDisableLegacyJsonStore } from "../../../../lib/server/legacy-store-guard";

/** GET /api/public/receipt?r=<receipt no>&t=<signed token> — client opens their receipt from the SMS link (no login). */
export async function GET(req: NextRequest) {
  if (shouldDisableLegacyJsonStore()) return legacyJsonStoreDisabled();
  const rn = req.nextUrl.searchParams.get("r") || "";
  const token = req.nextUrl.searchParams.get("t") || "";
  if (!rn || !token || !verifyReceiptToken(rn, token)) {
    return NextResponse.json({ ok: false, message: "This receipt link is not valid." }, { status: 404 });
  }
  const s = loadLedger();
  const payment = s.payments.find((p) => p.receiptNumber === rn);
  const loan = payment && s.loans.find((l) => l.loanNumber === payment.loanNumber);
  if (!payment || !loan) return NextResponse.json({ ok: false, message: "Receipt not found." }, { status: 404 });
  const bytes = await buildReceiptPdf(payment, loan);
  return new NextResponse(new Uint8Array(bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="Receipt_${rn.replace(/[^\w-]/g, "_")}.pdf"`,
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}
