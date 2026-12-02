export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { withTenantContext } from "@/lib/tenant/resolve";
import { getTenantDb } from "@/lib/tenant/db";
import { createLoan, listLoansForTenant } from "@/lib/tenant/ledger";
import { hasCrossOfficeAccess } from "@/lib/server/rbac";
import { requireUser } from "../_shared";

/** GET /api/ledger/loans?q=&officeId=&status=&year=&product=&limit= */
export const GET = withTenantContext(async (req: Request) => {
  const { user, res } = await requireUser(req as NextRequest);
  if (!user) return res!;
  const sp = new URL(req.url).searchParams;
  const db = getTenantDb();
  const result = await listLoansForTenant(db, user, {
    q: sp.get("q") || "",
    officeId: sp.get("officeId"),
    status: sp.get("status"),
    year: sp.get("year"),
    product: sp.get("product"),
    limit: Math.min(Number(sp.get("limit") || 200), 3000),
  });
  return NextResponse.json({ ok: true, ...result, crossOffice: hasCrossOfficeAccess(user) });
});

/** POST /api/ledger/loans — create a new loan application */
export const POST = withTenantContext(async (req: Request) => {
  const { user, res } = await requireUser(req as NextRequest);
  if (!user) return res!;
  const body = await req.json().catch(() => ({}));
  const db = getTenantDb();
  const r = await createLoan(db, user, {
    clientId: String(body.clientId || ""),
    productId: String(body.productId || ""),
    officeId: body.officeId ?? null,
    assignedOfficerId: body.assignedOfficerId ?? null,
    principalAmountGhs: Number(body.principalAmountGhs),
    ratePerMonthPct: body.ratePerMonthPct != null ? Number(body.ratePerMonthPct) : null,
    agreedInterestGhs: body.agreedInterestGhs != null ? Number(body.agreedInterestGhs) : null,
    tenureMonths: Number(body.tenureMonths),
  });
  if (!r.ok) return NextResponse.json({ ok: false, message: r.message }, { status: r.status });
  return NextResponse.json({ ok: true, loan: r.loan });
});
