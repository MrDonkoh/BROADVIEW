export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { withTenantContext } from "@/lib/tenant/resolve";
import { getTenantDb } from "@/lib/tenant/db";
import { getLoanDetail, updateLoanStatus, type LoanStatus } from "@/lib/tenant/ledger";
import { requireUser } from "../_shared";

/** GET /api/ledger/loan?id=… */
export const GET = withTenantContext(async (req: Request) => {
  const { user, res } = await requireUser(req as NextRequest);
  if (!user) return res!;
  const id = new URL(req.url).searchParams.get("id") || "";
  const db = getTenantDb();
  const detail = await getLoanDetail(db, user, id);
  if (!detail) return NextResponse.json({ ok: false, message: "Loan not found in your office scope." }, { status: 404 });
  return NextResponse.json({ ok: true, ...detail });
});

/** PATCH /api/ledger/loan { id, status, reason? } — move a loan through its lifecycle */
export const PATCH = withTenantContext(async (req: Request) => {
  const { user, res } = await requireUser(req as NextRequest);
  if (!user) return res!;
  const body = await req.json().catch(() => ({}));
  const db = getTenantDb();
  const r = await updateLoanStatus(db, user, String(body.id || ""), body.status as LoanStatus, { reason: body.reason });
  if (!r.ok) return NextResponse.json({ ok: false, message: r.message }, { status: r.status });
  return NextResponse.json({ ok: true, loan: r.loan });
});
