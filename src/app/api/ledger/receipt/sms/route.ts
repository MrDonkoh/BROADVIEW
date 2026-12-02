export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { getReceipt, loadLedger, saveLedger, canRecordPayments } from "@/lib/server/ledger-store";
import { normalizeGhanaPhone, receiptSmsText, sendSms, smsConfigured } from "@/lib/server/sms";
import { publicReceiptUrl } from "@/lib/server/receipt-pdf";
import { appendAuditLog } from "@/lib/server/db";
import { requireUser } from "../../_shared";

import { legacyJsonStoreDisabled, shouldDisableLegacyJsonStore } from "../../../../../lib/server/legacy-store-guard";

/** GET → SMS text + whether a gateway is configured.  POST {receiptNumber, phone} → send. */
export async function GET(req: NextRequest) {
  if (shouldDisableLegacyJsonStore()) return legacyJsonStoreDisabled();
  const { user, res } = await requireUser(req);
  if (!user) return res!;
  const r = getReceipt(user, req.nextUrl.searchParams.get("receiptNumber") || "");
  if (!r) return NextResponse.json({ ok: false, message: "Receipt not found." }, { status: 404 });
  return NextResponse.json({
    ok: true,
    configured: smsConfigured(),
    text: receiptSmsText(r.payment, r.loan, publicReceiptUrl(r.payment.receiptNumber)),
    phone: r.loan.phone || "",
    history: (r.payment as { smsLog?: unknown[] }).smsLog || [],
  });
}

export async function POST(req: NextRequest) {
  if (shouldDisableLegacyJsonStore()) return legacyJsonStoreDisabled();
  const { user, res } = await requireUser(req);
  if (!user) return res!;
  if (!canRecordPayments(user)) return NextResponse.json({ ok: false, message: "Your role cannot send receipts." }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  const r = getReceipt(user, String(body.receiptNumber || ""));
  if (!r) return NextResponse.json({ ok: false, message: "Receipt not found." }, { status: 404 });
  const phone = normalizeGhanaPhone(String(body.phone || r.loan.phone || ""));
  if (!phone) return NextResponse.json({ ok: false, message: "Enter a valid Ghana phone number (e.g. 0244123456)." }, { status: 400 });
  const text = receiptSmsText(r.payment, r.loan, publicReceiptUrl(r.payment.receiptNumber));
  const result = await sendSms(phone, text);
  if (!result.ok) {
    return NextResponse.json({ ok: false, message: result.message, notConfigured: !!result.notConfigured, text, phone: `0${phone.slice(3)}` }, { status: result.notConfigured ? 409 : 502 });
  }
  const s = loadLedger();
  const p = s.payments.find((x) => x.receiptNumber === r.payment.receiptNumber) as (typeof r.payment & { smsLog?: unknown[] }) | undefined;
  if (p) {
    p.smsLog = [...(p.smsLog || []), { to: phone, at: new Date().toISOString(), by: user.fullName, provider: result.provider, ref: result.providerRef ?? null }];
    saveLedger(s);
  }
  await appendAuditLog({
    userId: user.uid, staffId: user.employeeId, userName: user.fullName, userRole: user.role,
    officeId: user.officeId, officeName: user.officeName, action: "RECEIPT_SMS_SENT",
    recordReference: `ledger/${r.loan.loanNumber}/receipts/${r.payment.receiptNumber}`,
    summary: `${user.fullName} sent receipt ${r.payment.receiptNumber} by SMS to 0${phone.slice(3)} (${r.loan.clientName}).`,
  });
  return NextResponse.json({ ok: true, sentTo: `0${phone.slice(3)}`, provider: result.provider });
}
