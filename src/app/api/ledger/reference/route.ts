export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { withTenantContext } from "@/lib/tenant/resolve";
import { getTenantDb } from "@/lib/tenant/db";
import { listGroupsForTenant, listLoanProductsForTenant } from "@/lib/tenant/clients";
import { requireUser } from "../_shared";

/**
 * GET /api/ledger/reference — small read-only lookups (loan products,
 * groups) the client/loan intake forms need for their dropdowns. Not
 * worth a route per table at this scale.
 */
export const GET = withTenantContext(async (req: Request) => {
  const { user, res } = await requireUser(req as NextRequest);
  if (!user) return res!;
  const db = getTenantDb();
  const [products, groups] = await Promise.all([listLoanProductsForTenant(db), listGroupsForTenant(db, user)]);
  return NextResponse.json({ ok: true, products, groups });
});
