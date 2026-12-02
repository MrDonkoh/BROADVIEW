/**
 * BROADVIEW Phase 4 accounting reports — a General Ledger view computed
 * entirely on read, matching src/lib/tenant/ledger.ts's computeLoan()
 * philosophy: no journal is stored anywhere. Every debit/credit entry
 * below is derived, each time the report is requested, from a loan's
 * principal/rate/tenure/disbursedAt fields plus its collections and (if
 * any) loanWriteoffs row — never from a persisted ledger table.
 *
 * Simplification note: this is an internal management report, not a
 * GAAP-certified financial statement. It uses a flat 5-account chart and
 * a simple net (debit - credit) "balance" on the trial balance rather than
 * normal debit/credit sign conventions per account type.
 */
import { inArray, lte } from "drizzle-orm";
import type { SessionUser } from "@/types/database";
import { canAccessOfficeRecord } from "@/lib/server/rbac";
import { ROLE_PERMISSIONS } from "@/lib/tenant/staff";
import { computeTotalInterest, num, round2, type CollectionRow, type LoanRow, type TenantDb } from "@/lib/tenant/ledger";
import { collections, loanWriteoffs, loans } from "../../../db/tenant-schema/schema";

export type GlAccount = "CASH" | "LOANS_RECEIVABLE" | "INTEREST_RECEIVABLE" | "INTEREST_INCOME" | "BAD_DEBT_EXPENSE";

const ALL_ACCOUNTS: GlAccount[] = ["CASH", "LOANS_RECEIVABLE", "INTEREST_RECEIVABLE", "INTEREST_INCOME", "BAD_DEBT_EXPENSE"];

export interface JournalEntry {
  date: Date;
  loanId: string;
  loanNumber: string;
  description: string;
  debitAccount: GlAccount;
  creditAccount: GlAccount;
  amountGhs: number;
}

export interface GeneralLedgerReport {
  entries: JournalEntry[];
  trialBalance: Array<{ account: GlAccount; debitGhs: number; creditGhs: number; balanceGhs: number }>;
  incomeStatement: { interestIncomeGhs: number; badDebtExpenseGhs: number };
}

export const canViewAccountingReports = (user: SessionUser) =>
  user.status === "ACTIVE" && ROLE_PERMISSIONS[user.role].canViewAccountingReports;

type WriteoffRow = typeof loanWriteoffs.$inferSelect;

/**
 * Cumulative interest accrued on a loan as at `date`, using a straight-line,
 * 30-day-month approximation (an explicit, documented simplification — same
 * spirit as computeLoan()'s "no stored running balance" comment: there's no
 * attempt here to model actual calendar-month accrual or compounding).
 * Clamped so a loan can never accrue more than its total agreed/computed
 * interest, even when `date` is long after the loan's nominal tenure ends.
 */
function accruedAsOf(loan: LoanRow, date: Date): number {
  if (!loan.disbursedAt) return 0;
  const disbursedAt = new Date(loan.disbursedAt);
  if (date <= disbursedAt) return 0;
  const tenureDays = (loan.tenureMonths || 0) * 30;
  if (tenureDays <= 0) return 0;
  const totalInterestGhs = computeTotalInterest(loan);
  const dailyRate = totalInterestGhs / tenureDays;
  const daysSinceDisbursement = Math.min((date.getTime() - disbursedAt.getTime()) / 86_400_000, tenureDays);
  return round2(dailyRate * daysSinceDisbursement);
}

/**
 * Walks one loan's full timeline once — disbursement, then interest
 * accrual interleaved with collections in chronological order, then (if
 * applicable) a write-off — appending every journal entry it generates to
 * `entries`.
 *
 * Allocation rule (documented here for audit purposes): at each point in
 * time interest is accrued (debit INTEREST_RECEIVABLE / credit
 * INTEREST_INCOME) before any collection on or before that date is
 * allocated. Each collection is then applied first against the loan's
 * running (uncollected) interest-receivable balance, and only the
 * remainder reduces the principal receivable. A write-off — stamped at
 * most once per loan, using the earliest `loanWriteoffs` row if more than
 * one exists — expenses whatever principal and interest-receivable
 * balance remains outstanding as at the write-off date, and no further
 * accrual or collection entries are generated for the loan after that
 * date.
 *
 * Because every entry below debits one account and credits another for
 * the *same* amountGhs, total debits == total credits holds trivially
 * across the whole report, loan by loan, regardless of how the per-loan
 * timeline is walked.
 */
function processLoan(loan: LoanRow, loanCollections: CollectionRow[], writeoff: WriteoffRow | null, asAt: Date, entries: JournalEntry[]): void {
  if (!loan.disbursedAt) return;
  const disbursedAt = new Date(loan.disbursedAt);
  if (disbursedAt > asAt) return;

  const principal = round2(num(loan.principalAmountGhs));
  entries.push({
    date: disbursedAt,
    loanId: loan.id,
    loanNumber: loan.loanNumber,
    description: `Disbursement — Loan ${loan.loanNumber}`,
    debitAccount: "LOANS_RECEIVABLE",
    creditAccount: "CASH",
    amountGhs: principal,
  });

  const writeoffApplies = writeoff != null && new Date(writeoff.approvedAt) <= asAt;
  const cutoff = writeoffApplies ? new Date(writeoff!.approvedAt) : asAt;

  const relevantCollections = loanCollections
    .filter((c) => c.collectedAt != null && new Date(c.collectedAt) <= cutoff)
    .sort((a, b) => new Date(a.collectedAt!).getTime() - new Date(b.collectedAt!).getTime());

  let prevCumulativeAccrual = 0;
  let interestReceivableBal = 0;
  let principalPaid = 0;

  for (const c of relevantCollections) {
    const collectedAt = new Date(c.collectedAt!);
    const cumulativeAccrual = accruedAsOf(loan, collectedAt);
    const incrementalAccrual = round2(cumulativeAccrual - prevCumulativeAccrual);
    if (incrementalAccrual > 0) {
      entries.push({
        date: collectedAt,
        loanId: loan.id,
        loanNumber: loan.loanNumber,
        description: `Accrued interest — Loan ${loan.loanNumber}`,
        debitAccount: "INTEREST_RECEIVABLE",
        creditAccount: "INTEREST_INCOME",
        amountGhs: incrementalAccrual,
      });
      interestReceivableBal = round2(interestReceivableBal + incrementalAccrual);
    }
    prevCumulativeAccrual = cumulativeAccrual;

    const amount = round2(num(c.amountGhs));
    const interestPortion = round2(Math.max(0, Math.min(amount, interestReceivableBal)));
    const principalPortion = round2(amount - interestPortion);
    interestReceivableBal = round2(Math.max(0, interestReceivableBal - interestPortion));
    principalPaid = round2(principalPaid + principalPortion);

    if (interestPortion > 0) {
      entries.push({
        date: collectedAt,
        loanId: loan.id,
        loanNumber: loan.loanNumber,
        description: `Collection — Loan ${loan.loanNumber} (interest)`,
        debitAccount: "CASH",
        creditAccount: "INTEREST_RECEIVABLE",
        amountGhs: interestPortion,
      });
    }
    if (principalPortion > 0) {
      entries.push({
        date: collectedAt,
        loanId: loan.id,
        loanNumber: loan.loanNumber,
        description: `Collection — Loan ${loan.loanNumber} (principal)`,
        debitAccount: "CASH",
        creditAccount: "LOANS_RECEIVABLE",
        amountGhs: principalPortion,
      });
    }
  }

  // Remaining accrual from the last collection (or disbursement) up to the
  // cutoff (asAt, or the write-off date) — this is the "still outstanding,
  // not yet collected" interest recognized as income as at the report date.
  const finalCumulativeAccrual = accruedAsOf(loan, cutoff);
  const finalIncrementalAccrual = round2(finalCumulativeAccrual - prevCumulativeAccrual);
  if (finalIncrementalAccrual > 0) {
    entries.push({
      date: cutoff,
      loanId: loan.id,
      loanNumber: loan.loanNumber,
      description: `Accrued interest — Loan ${loan.loanNumber}`,
      debitAccount: "INTEREST_RECEIVABLE",
      creditAccount: "INTEREST_INCOME",
      amountGhs: finalIncrementalAccrual,
    });
    interestReceivableBal = round2(interestReceivableBal + finalIncrementalAccrual);
  }

  if (writeoffApplies) {
    const outstandingPrincipal = round2(Math.max(0, principal - principalPaid));
    if (outstandingPrincipal > 0) {
      entries.push({
        date: cutoff,
        loanId: loan.id,
        loanNumber: loan.loanNumber,
        description: `Write-off — Loan ${loan.loanNumber}`,
        debitAccount: "BAD_DEBT_EXPENSE",
        creditAccount: "LOANS_RECEIVABLE",
        amountGhs: outstandingPrincipal,
      });
    }
    if (interestReceivableBal > 0) {
      entries.push({
        date: cutoff,
        loanId: loan.id,
        loanNumber: loan.loanNumber,
        description: `Write-off — Loan ${loan.loanNumber}`,
        debitAccount: "BAD_DEBT_EXPENSE",
        creditAccount: "INTEREST_RECEIVABLE",
        amountGhs: interestReceivableBal,
      });
    }
  }
}

export interface BuildGeneralLedgerOpts {
  asAt: Date;
  periodFrom?: Date;
  periodTo?: Date;
}

/**
 * Builds the tenant's General Ledger report entirely on read: no journal
 * table exists anywhere, so every call re-derives the full entries list
 * from `loans`/`collections`/`loanWriteoffs`. Loans are office-scoped via
 * canAccessOfficeRecord(), exactly like listLoansForTenant() in ledger.ts.
 */
export async function buildGeneralLedger(db: TenantDb, user: SessionUser, opts: BuildGeneralLedgerOpts): Promise<GeneralLedgerReport> {
  const asAt = opts.asAt;

  const allLoans = await db.select().from(loans).where(lte(loans.disbursedAt, asAt));
  const accessibleLoans = allLoans.filter((l) => l.disbursedAt != null && canAccessOfficeRecord(user, l.officeId));

  const loanIds = accessibleLoans.map((l) => l.id);
  const allCollections = loanIds.length ? await db.select().from(collections).where(inArray(collections.loanId, loanIds)) : [];
  const collectionsByLoan = new Map<string, CollectionRow[]>();
  for (const c of allCollections) {
    const arr = collectionsByLoan.get(c.loanId) ?? [];
    arr.push(c);
    collectionsByLoan.set(c.loanId, arr);
  }

  const allWriteoffs = loanIds.length ? await db.select().from(loanWriteoffs).where(inArray(loanWriteoffs.loanId, loanIds)) : [];
  const writeoffByLoan = new Map<string, WriteoffRow>();
  for (const w of allWriteoffs) {
    const existing = writeoffByLoan.get(w.loanId);
    // At most one per loan in the current schema, but use the earliest if more than one is found.
    if (!existing || new Date(w.approvedAt) < new Date(existing.approvedAt)) {
      writeoffByLoan.set(w.loanId, w);
    }
  }

  const entries: JournalEntry[] = [];
  for (const loan of accessibleLoans) {
    processLoan(loan, collectionsByLoan.get(loan.id) ?? [], writeoffByLoan.get(loan.id) ?? null, asAt, entries);
  }
  entries.sort((a, b) => a.date.getTime() - b.date.getTime());

  const trialBalance = ALL_ACCOUNTS.map((account) => {
    let debitGhs = 0;
    let creditGhs = 0;
    for (const e of entries) {
      if (e.debitAccount === account) debitGhs = round2(debitGhs + e.amountGhs);
      if (e.creditAccount === account) creditGhs = round2(creditGhs + e.amountGhs);
    }
    return { account, debitGhs, creditGhs, balanceGhs: round2(debitGhs - creditGhs) };
  });

  const periodFrom = opts.periodFrom ?? null;
  const periodTo = opts.periodTo ?? null;
  const hasPeriod = periodFrom != null || periodTo != null;
  const inPeriod = (d: Date) => (periodFrom == null || d >= periodFrom) && (periodTo == null || d <= periodTo);

  let interestIncomeGhs = 0;
  let badDebtExpenseGhs = 0;
  for (const e of entries) {
    if (hasPeriod && !inPeriod(e.date)) continue;
    if (e.creditAccount === "INTEREST_INCOME") interestIncomeGhs = round2(interestIncomeGhs + e.amountGhs);
    if (e.debitAccount === "BAD_DEBT_EXPENSE") badDebtExpenseGhs = round2(badDebtExpenseGhs + e.amountGhs);
  }

  return {
    entries,
    trialBalance,
    incomeStatement: { interestIncomeGhs, badDebtExpenseGhs },
  };
}
