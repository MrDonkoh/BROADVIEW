/**
 * Port of GRIMS's buildLedgerAnalytics() (src/lib/server/ledger-analytics.ts)
 * onto the new Postgres tenant schema: PAR/aging buckets, per-office and
 * per-product rollups, "worst offenders" and basic data-quality counts.
 *
 * Simplifications vs. the legacy original: no KPI scorecard / staff
 * attainment scoring (that module leans on GRIMS-specific KPI-target and
 * frozen-month state not carried into this schema), no per-officer
 * breakdown (the new `loans.assignedOfficerId` is sparse so far), and no
 * month-over-month collections trend (would need a broader collections
 * query across all office scopes across time, deferred). What's kept
 * mirrors the legacy report that actually closes the PAR-reporting gap
 * item from the Phase 2 plan.
 */
import { eq, inArray } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type { SessionUser } from "@/types/database";
import { canAccessOfficeRecord, hasCrossOfficeAccess } from "@/lib/server/rbac";
import * as tenantSchema from "../../../db/tenant-schema/schema";
import { clients, collections, loanProducts, loans, offices } from "../../../db/tenant-schema/schema";
import { computeLoan } from "./ledger";

type TenantDb = NodePgDatabase<typeof tenantSchema>;

const r2 = (n: number) => Math.round(n * 100) / 100;

type Agg = {
  loans: number;
  active: number;
  inArrears: number;
  closed: number;
  principal: number;
  repayable: number;
  paid: number;
  outstanding: number;
  grossOutstanding: number;
  arrears: number;
  parOutstanding: number;
};
const emptyAgg = (): Agg => ({
  loans: 0,
  active: 0,
  inArrears: 0,
  closed: 0,
  principal: 0,
  repayable: 0,
  paid: 0,
  outstanding: 0,
  grossOutstanding: 0,
  arrears: 0,
  parOutstanding: 0,
});
const finish = (a: Agg) => ({
  ...(Object.fromEntries(Object.entries(a).map(([k, v]) => [k, r2(v)])) as Agg),
  // PAR measured against gross outstanding (positive balances only) so overpaid loans
  // can't shrink the denominator and push PAR above 100% — same rule as the legacy report.
  par: a.grossOutstanding > 0 ? Math.min(1, a.parOutstanding / a.grossOutstanding) : null,
});

export async function buildLedgerAnalytics(db: TenantDb, user: SessionUser, officeFilter?: string | null) {
  const crossOffice = hasCrossOfficeAccess(user);

  const rows = await db
    .select({ loan: loans, client: clients, product: loanProducts, office: offices })
    .from(loans)
    .innerJoin(clients, eq(loans.clientId, clients.id))
    .innerJoin(loanProducts, eq(loans.productId, loanProducts.id))
    .innerJoin(offices, eq(loans.officeId, offices.id));

  const visible = rows.filter(
    (r) => canAccessOfficeRecord(user, r.loan.officeId) && (!officeFilter || officeFilter === "ALL" || r.loan.officeId === officeFilter)
  );
  const loanIds = visible.map((r) => r.loan.id);
  const allCollections = loanIds.length
    ? await db.select().from(collections).where(inArray(collections.loanId, loanIds))
    : [];
  const collectionsByLoan = new Map<string, typeof allCollections>();
  for (const c of allCollections) {
    const arr = collectionsByLoan.get(c.loanId) ?? [];
    arr.push(c);
    collectionsByLoan.set(c.loanId, arr);
  }

  const asAt = new Date();
  const total = emptyAgg();
  const byOffice = new Map<string, Agg>();
  const byProduct = new Map<string, Agg>();
  const add = (m: Map<string, Agg>, k: string) => {
    if (!m.has(k)) m.set(k, emptyAgg());
    return m.get(k)!;
  };

  const aging = [
    { label: "0–1 months overdue", min: 0, max: 1, loans: 0, amount: 0 },
    { label: "1–3 months overdue", min: 1, max: 3, loans: 0, amount: 0 },
    { label: "3–6 months overdue", min: 3, max: 6, loans: 0, amount: 0 },
    { label: "6–12 months overdue", min: 6, max: 12, loans: 0, amount: 0 },
    { label: "Over 12 months overdue", min: 12, max: Infinity, loans: 0, amount: 0 },
  ];

  let noOfficer = 0;
  let unassigned = 0;
  const worst: Array<{
    loanNumber: string;
    clientName: string;
    office: string;
    product: string;
    arrearsGhs: number;
    outstandingGhs: number;
    lastPaymentDate: string | null;
  }> = [];
  const statusCounts: Record<string, number> = {};

  for (const row of visible) {
    const computed = computeLoan(row.loan, collectionsByLoan.get(row.loan.id) ?? [], asAt);
    statusCounts[computed.status] = (statusCounts[computed.status] || 0) + 1;
    const owing = computed.outstandingGhs > 0.5;
    const inArr = computed.status === "IN_ARREARS";

    const targets = [total, add(byOffice, row.office.officeName), add(byProduct, row.product.productName)];
    for (const a of targets) {
      a.loans++;
      if (owing) a.active++;
      if (inArr) {
        a.inArrears++;
        a.parOutstanding += Math.max(0, computed.outstandingGhs);
      }
      if (computed.status === "CLOSED") a.closed++;
      a.principal += Number(row.loan.principalAmountGhs) || 0;
      a.repayable += computed.totalRepayableGhs;
      a.paid += computed.totalPaidGhs;
      a.outstanding += computed.outstandingGhs;
      a.grossOutstanding += Math.max(0, computed.outstandingGhs);
      a.arrears += computed.arrearsGhs;
    }

    if (inArr) {
      const tenure = row.loan.tenureMonths || 0;
      const principal = Number(row.loan.principalAmountGhs) || 0;
      const instalment = tenure > 0 ? computed.totalRepayableGhs / tenure : null;
      const monthsOverdue = instalment && instalment > 0 ? computed.arrearsGhs / instalment : null;
      const bucket = monthsOverdue != null ? aging.find((b) => monthsOverdue >= b.min && monthsOverdue < b.max) : null;
      if (bucket) {
        bucket.loans++;
        bucket.amount += computed.arrearsGhs;
      }
      worst.push({
        loanNumber: row.loan.loanNumber,
        clientName: row.client.fullName,
        office: row.office.officeName,
        product: row.product.productName,
        arrearsGhs: r2(computed.arrearsGhs),
        outstandingGhs: r2(computed.outstandingGhs),
        lastPaymentDate: computed.lastPaymentDate,
      });
      void principal; // kept for readability of the instalment derivation above
    }
    if (!row.loan.assignedOfficerId) noOfficer++;
    if (!row.loan.officeId) unassigned++;
  }

  const mapOut = (m: Map<string, Agg>) =>
    [...m.entries()].map(([name, a]) => ({ name, ...finish(a) })).sort((a, b) => (b.outstanding as number) - (a.outstanding as number));

  return {
    asAt: asAt.toISOString(),
    officeFilter: officeFilter || null,
    canAccessAllOffices: crossOffice,
    totals: finish(total),
    status: statusCounts,
    aging: aging.map((a) => ({ label: a.label, loans: a.loans, amountGhs: r2(a.amount) })),
    byOffice: mapOut(byOffice),
    byProduct: mapOut(byProduct),
    dataQuality: { noOfficer, unassigned, total: visible.length },
    topArrears: worst.sort((a, b) => b.arrearsGhs - a.arrearsGhs).slice(0, 10),
  };
}
