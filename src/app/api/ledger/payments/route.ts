export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { withTenantContext } from "@/lib/tenant/resolve";
import { getTenantDb } from "@/lib/tenant/db";
import { recordPayment, sendReceiptSms, type CollectionMethod } from "@/lib/tenant/ledger";
import { requireUser } from "../_shared";

/** POST /api/ledger/payments — record a field/office collection and issue a receipt */
export const POST = withTenantContext(async (req: Request) => {
  const { user, res } = await requireUser(req as NextRequest);
  if (!user) return res!;
  const body = await req.json().catch(() => ({}));
  const db = getTenantDb();
  const r = await recordPayment(db, user, {
    loanId: String(body.loanId || ""),
    amountGhs: Number(body.amountGhs),
    method: body.method as CollectionMethod,
    momoProvider: body.momoProvider ?? null,
    momoReference: body.momoReference ?? null,
    paystackReference: body.paystackReference ?? null,
    officerSignatureRef: body.officerSignatureRef ?? null,
    gpsLat: typeof body.gpsLat === "number" ? body.gpsLat : null,
    gpsLng: typeof body.gpsLng === "number" ? body.gpsLng : null,
  });
  if (!r.ok) return NextResponse.json({ ok: false, message: r.message }, { status: r.status });
  const sms = await sendReceiptSms(db, { collection: r.collection, receipt: r.receipt, computed: r.computed, officerName: user.fullName });
  return NextResponse.json({ ok: true, collection: r.collection, receipt: r.receipt, computed: r.computed, sms });
});
