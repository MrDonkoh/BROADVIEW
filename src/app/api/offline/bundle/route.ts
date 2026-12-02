export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { withTenantContext } from "@/lib/tenant/resolve";
import { getTenantDb } from "@/lib/tenant/db";
import { listLoansForTenant } from "@/lib/tenant/ledger";
import { listClientsForTenant } from "@/lib/tenant/clients";
import { requireUser } from "../../ledger/_shared";

/**
 * GET /api/offline/bundle — clients, disbursed loans and their computed
 * balances for this user's office scope, sized for a field officer's
 * device to cache before going offline. Reuses the same listing logic
 * the online ledger/clients pages use, just without pagination limits.
 */
export const GET = withTenantContext(async (req: Request) => {
  const { user, res } = await requireUser(req as NextRequest);
  if (!user) return res!;
  const db = getTenantDb();

  const [loanResult, clientResult] = await Promise.all([
    // computeLoan() replaces a DISBURSED loan's raw status with the computed
    // ACTIVE/IN_ARREARS/CLOSED value, so "disbursed and still open" is
    // filtered here rather than passed as filters.status (which compares
    // against the *computed* status and would exclude every live loan).
    listLoansForTenant(db, user, { limit: 5000 }),
    listClientsForTenant(db, user, { limit: 5000 }),
  ]);
  const openLoans = loanResult.items.filter((row) => row.loan.status === "DISBURSED" && row.computed.status !== "CLOSED");

  return NextResponse.json(
    {
      ok: true,
      bundledAt: new Date().toISOString(),
      clients: clientResult.items,
      loans: openLoans,
    },
    { headers: { "Cache-Control": "private, no-store" } }
  );
});
