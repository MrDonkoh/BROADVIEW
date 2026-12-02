export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { withTenantContext, resolveTenantFromHeaders } from "@/lib/tenant/resolve";
import { getTenantDb } from "@/lib/tenant/db";
import { getLoanDetail, canRecordPayments } from "@/lib/tenant/ledger";
import { chargeMobileMoney, type GhanaMobileMoneyProvider } from "@/lib/billing/paystack";
import { requireUser } from "../../_shared";

const VALID_PROVIDERS: GhanaMobileMoneyProvider[] = ["mtn", "vod", "atl"];

/**
 * POST /api/ledger/mobile-money/charge — kicks off a Paystack mobile-money
 * charge for a loan collection. This does NOT post the collection itself;
 * Paystack mobile-money charges are asynchronous (the customer approves on
 * their phone), so the collection is only recorded once the
 * `charge.success` webhook confirms it (see
 * src/app/api/billing/webhook/paystack/route.ts's ledger_collection branch).
 */
export const POST = withTenantContext(async (req: Request) => {
  const { user, res } = await requireUser(req as NextRequest);
  if (!user) return res!;
  if (!canRecordPayments(user)) {
    return NextResponse.json({ ok: false, message: "Your role does not permit recording payments." }, { status: 403 });
  }

  const body = await req.json().catch(() => ({}));
  const loanId = String(body.loanId || "");
  const phone = String(body.phone || "").trim();
  const provider = String(body.provider || "").toLowerCase() as GhanaMobileMoneyProvider;
  const amountGhs = Number(body.amountGhs);

  if (!loanId) return NextResponse.json({ ok: false, message: "A loan is required." }, { status: 400 });
  if (!/^0\d{9}$/.test(phone)) {
    return NextResponse.json({ ok: false, message: "Enter a valid 10-digit Ghana phone number." }, { status: 400 });
  }
  if (!VALID_PROVIDERS.includes(provider)) {
    return NextResponse.json({ ok: false, message: "Choose MTN, Telecel, or AirtelTigo." }, { status: 400 });
  }
  if (!Number.isFinite(amountGhs) || amountGhs <= 0) {
    return NextResponse.json({ ok: false, message: "Enter a payment amount greater than zero." }, { status: 400 });
  }

  const db = getTenantDb();
  const detail = await getLoanDetail(db, user, loanId);
  if (!detail) {
    return NextResponse.json({ ok: false, message: "Loan not found in your office scope." }, { status: 404 });
  }
  if (detail.loan.status !== "DISBURSED") {
    return NextResponse.json({ ok: false, message: "Payments can only be recorded against a disbursed loan." }, { status: 400 });
  }

  const tenant = await resolveTenantFromHeaders((req as NextRequest).headers);
  const reference = `momo-${tenant.slug}-${Date.now().toString(36)}`;

  try {
    const result = await chargeMobileMoney({
      phone,
      provider,
      amountMinorUnits: Math.round(amountGhs * 100),
      reference,
      metadata: {
        kind: "ledger_collection",
        tenantSlug: tenant.slug,
        loanId,
        collectedById: user.uid,
        momoProvider: provider,
        momoPhone: phone,
      },
    });
    return NextResponse.json({ ok: true, reference, paystack: result.data });
  } catch (err) {
    return NextResponse.json(
      { ok: false, message: err instanceof Error ? err.message : "Could not start the mobile money charge." },
      { status: 502 }
    );
  }
});
